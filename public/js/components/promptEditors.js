// Editores do gerador de prompts: modelo (texto + campos gerados a partir das
// variáveis + prévia) e bloco reutilizável.
import { api } from '../api.js';
import { esc, h, debounce } from '../util.js';
import { domain } from '../state.js';
import { options } from './status.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';
import { lintTemplate } from '../lib/template.js';
import { fixedFields, customVariables, humanize, buildPrompt, sampleValues, unknownBlocks, slug } from './promptLib.js';

function insertAtCursor(ta, token) {
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? start;
  ta.value = ta.value.slice(0, start) + token + ta.value.slice(end);
  ta.focus();
  ta.setSelectionRange(start + token.length, start + token.length);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

const fixedChips = () => fixedFields().map((f) =>
  `<button type="button" class="chip chip-sm" data-token="{${f.key}}" title="${esc(f.label)}">{${f.key}}</button>`).join('');

const SYNTAX_HINT = `Variável: <span class="mono">{nome}</span> · trecho condicional: <span class="mono">{?nome}só se preenchido{/nome}</span>
  ou <span class="mono">{!nome}só se vazio{/nome}</span> · bloco: <span class="mono">{{chave}}</span>.
  Qualquer variável que não seja campo fixo vira um campo do formulário.`;

// ---------- Modelo ----------
// copy: abre preenchido com tpl, mas salva como modelo novo (Duplicar)
export function promptTemplateDialog(tpl, { blocks, siteTypes = [], projectsDir, copy = false }) {
  const isEdit = !!tpl && !copy;
  const fields = structuredClone(tpl?.fields || {});
  const body = h(`
    <div class="tpl-editor">
      <div class="stack">
        <div class="form-grid">
          <div class="field">
            <label class="req">Nome do modelo</label>
            <input class="input" name="name" maxlength="120" value="${esc(copy ? `${tpl.name} (cópia)` : tpl?.name)}" placeholder="Ex.: Landing page de vendas">
          </div>
          <div class="field">
            <label>Tipo de site</label>
            <input class="input" name="site_type" maxlength="120" list="pt-site-types" value="${esc(tpl?.site_type)}" placeholder="Igual ao nome, se vazio">
            <datalist id="pt-site-types">${siteTypes.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
          </div>
          <div class="field span-2">
            <label>Descrição</label>
            <input class="input" name="description" maxlength="500" value="${esc(tpl?.description)}" placeholder="Quando usar este modelo">
          </div>
        </div>
        <div class="field">
          <label class="req">Texto do prompt</label>
          <div class="small faint">Campos fixos</div>
          <div class="var-chips">${fixedChips()}</div>
          ${blocks.length ? `<div class="small faint">Blocos</div>
          <div class="var-chips">${blocks.map((b) => `<button type="button" class="chip chip-sm" data-token="{{${b.key}}}" title="${esc(b.name)}">{{${b.key}}}</button>`).join('')}</div>` : ''}
          <textarea class="textarea mono-ish" name="body" rows="16">${esc(tpl?.body)}</textarea>
          <span class="hint">${SYNTAX_HINT}</span>
          <div class="field-error" data-lint></div>
        </div>
        <div>
          <h4 class="section-title" style="margin:6px 0 8px">Campos do formulário (gerados a partir do texto)</h4>
          <div class="stack" data-fields></div>
        </div>
        <label class="checkbox"><input type="checkbox" name="active" ${tpl?.active === 0 ? '' : 'checked'}> Ativo (aparece na hora de gerar)</label>
      </div>
      <div class="tpl-preview">
        <div class="label">Prévia com dados de exemplo</div>
        <pre class="prompt-preview" data-preview></pre>
      </div>
    </div>`);

  const ta = body.querySelector('[name=body]');
  const fieldsEl = body.querySelector('[data-fields]');
  let vars = [];

  // Lê o que está na tela para "fields" antes de redesenhar
  function readFields() {
    fieldsEl.querySelectorAll('[data-var]').forEach((row) => {
      const name = row.dataset.var;
      const type = row.querySelector('[name=ftype]').value;
      fields[name] = {
        label: row.querySelector('[name=flabel]').value.trim() || humanize(name),
        type,
        required: row.querySelector('[name=frequired]')?.checked ?? false,
        default: row.querySelector('[name=fdefault]').value,
        ...(type === 'options' ? { options: row.querySelector('[name=foptions]').value.split('\n').map((s) => s.trim()).filter(Boolean) } : {}),
      };
    });
  }

  function fieldRow(name) {
    const f = fields[name] || (fields[name] = { label: humanize(name), type: 'short', required: false, default: '' });
    const defaultInput = f.type === 'bool'
      ? `<select class="select" name="fdefault"><option value="sim" ${f.default === 'sim' ? 'selected' : ''}>Sim</option><option value="" ${f.default === 'sim' ? '' : 'selected'}>Não</option></select>`
      : f.type === 'long'
        ? `<textarea class="textarea" name="fdefault" rows="2" placeholder="Valor padrão (opcional)">${esc(f.default)}</textarea>`
        : `<input class="input" name="fdefault" value="${esc(f.default)}" placeholder="Valor padrão (opcional)">`;
    return `
      <div class="field-cfg" data-var="${esc(name)}">
        <div class="row between"><span class="mono">{${esc(name)}}</span>
          ${f.type === 'bool' ? '' : `<label class="checkbox"><input type="checkbox" name="frequired" ${f.required ? 'checked' : ''}> Obrigatório</label>`}</div>
        <div class="form-grid">
          <div class="field"><label>Rótulo</label><input class="input" name="flabel" value="${esc(f.label)}"></div>
          <div class="field"><label>Tipo</label><select class="select" name="ftype">${options(domain().promptFieldTypes, f.type)}</select></div>
          ${f.type === 'options' ? `<div class="field"><label>Opções (uma por linha)</label><textarea class="textarea" name="foptions" rows="3">${esc((f.options || []).join('\n'))}</textarea></div>` : ''}
          <div class="field ${f.type === 'options' ? '' : 'span-2'}"><label>Valor padrão</label>${defaultInput}</div>
        </div>
      </div>`;
  }

  function renderFields() {
    readFields();
    fieldsEl.innerHTML = vars.length
      ? vars.map(fieldRow).join('')
      : '<div class="small faint">Nenhum campo próprio. Escreva uma variável nova no texto (ex.: <span class="mono">{publico_alvo}</span>) para criar um campo.</div>';
  }

  function currentTpl() {
    readFields();
    const kept = Object.fromEntries(vars.map((v) => [v, fields[v]]));
    return { name: body.querySelector('[name=name]').value, site_type: body.querySelector('[name=site_type]').value, body: ta.value, fields: kept };
  }

  function update() {
    const newVars = customVariables(ta.value, blocks);
    if (newVars.join() !== vars.join()) { readFields(); vars = newVars; renderFields(); }
    const t = currentTpl();
    body.querySelector('[data-preview]').textContent = buildPrompt(t, blocks, sampleValues(t, projectsDir)).text || '…';
    const unknown = unknownBlocks(ta.value, blocks);
    body.querySelector('[data-lint]').textContent = [
      ...lintTemplate(ta.value.replace(/\{\{[a-z0-9_]+\}\}/g, '')),
      ...(unknown.length ? [`Blocos inexistentes: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`] : []),
    ].join(' ');
  }

  const debounced = debounce(update, 250);
  ta.addEventListener('input', debounced);
  fieldsEl.addEventListener('change', (e) => {
    if (e.target.name === 'ftype') {
      readFields();
      const name = e.target.closest('[data-var]').dataset.var;
      if (fields[name].type === 'bool') fields[name].default = 'sim';
      renderFields();
    }
    update();
  });
  fieldsEl.addEventListener('input', debounced);
  body.querySelectorAll('[data-token]').forEach((b) => b.addEventListener('click', () => insertAtCursor(ta, b.dataset.token)));
  vars = customVariables(ta.value, blocks);
  fieldsEl.innerHTML = '';
  renderFields();
  update();

  return openModal({
    title: isEdit ? 'Editar modelo de prompt' : copy ? `Novo modelo (cópia de "${tpl.name}")` : 'Novo modelo de prompt',
    description: 'Escreva o texto do prompt; cada variável nova vira um campo do formulário de geração.',
    body,
    size: 'xl',
    onSubmit: async (form) => {
      const t = currentTpl();
      const payload = {
        name: t.name.trim(),
        site_type: t.site_type.trim() || t.name.trim(),
        description: form.elements.description.value.trim(),
        body: t.body,
        fields: t.fields,
        active: form.elements.active.checked,
      };
      if (!payload.name) throw new Error('Informe o nome do modelo');
      if (!payload.body.trim()) throw new Error('Escreva o texto do prompt');
      for (const [k, f] of Object.entries(payload.fields)) {
        if (f.type === 'options' && !f.options?.length) throw new Error(`Informe as opções do campo {${k}}`);
      }
      const saved = isEdit ? await api.patch(`/prompt-templates/${tpl.id}`, payload) : await api.post('/prompt-templates', payload);
      toast(isEdit ? 'Modelo salvo' : 'Modelo criado');
      return saved;
    },
  }).done;
}

// ---------- Bloco ----------
export function promptBlockDialog(block, { blocks }) {
  const others = blocks.filter((b) => b.id !== block?.id);
  const body = h(`
    <div class="stack">
      <div class="form-grid">
        <div class="field">
          <label class="req">Nome</label>
          <input class="input" name="name" maxlength="120" value="${esc(block?.name)}" placeholder="Ex.: Requisitos de qualidade">
        </div>
        <div class="field">
          <label class="req">Chave</label>
          <input class="input mono" name="key" maxlength="60" value="${esc(block?.key)}" placeholder="requisitos_de_qualidade">
          <span class="hint">Use no modelo como <span class="mono" data-token-preview>{{${esc(block?.key || 'chave')}}}</span></span>
        </div>
      </div>
      ${block?.used_by?.length ? `<div class="banner info"><div class="grow">Usado em: <b>${block.used_by.map((u) => esc(u.name)).join(', ')}</b>. Ao salvar, todos passam a usar o texto novo.</div></div>` : ''}
      <div class="field">
        <label class="req">Texto</label>
        <div class="var-chips">${fixedChips()}${others.map((b) => `<button type="button" class="chip chip-sm" data-token="{{${b.key}}}" title="${esc(b.name)}">{{${b.key}}}</button>`).join('')}</div>
        <textarea class="textarea mono-ish" name="body" rows="14">${esc(block?.body)}</textarea>
        <span class="hint">${SYNTAX_HINT}</span>
      </div>
    </div>`);
  const nameEl = body.querySelector('[name=name]');
  const keyEl = body.querySelector('[name=key]');
  let keyTouched = !!block;
  const syncPreview = () => { body.querySelector('[data-token-preview]').textContent = `{{${keyEl.value || 'chave'}}}`; };
  keyEl.addEventListener('input', () => { keyTouched = true; syncPreview(); });
  nameEl.addEventListener('input', () => { if (!keyTouched) { keyEl.value = slug(nameEl.value).replace(/-/g, '_'); syncPreview(); } });
  const ta = body.querySelector('[name=body]');
  body.querySelectorAll('[data-token]').forEach((b) => b.addEventListener('click', () => insertAtCursor(ta, b.dataset.token)));

  return openModal({
    title: block ? 'Editar bloco' : 'Novo bloco reutilizável',
    description: 'Um bloco é um trecho compartilhado entre modelos: editar aqui atualiza todos os modelos que o usam.',
    body,
    size: 'lg',
    onSubmit: async (form) => {
      const payload = { name: form.elements.name.value.trim(), key: form.elements.key.value.trim(), body: form.elements.body.value };
      if (!payload.name) throw new Error('Informe o nome do bloco');
      if (!payload.body.trim()) throw new Error('Escreva o texto do bloco');
      const saved = block ? await api.patch(`/prompt-blocks/${block.id}`, payload) : await api.post('/prompt-blocks', payload);
      toast(block && block.key !== payload.key ? 'Bloco salvo (modelos atualizados com a chave nova)' : 'Bloco salvo');
      return saved;
    },
  }).done;
}
