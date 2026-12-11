// Gerador de prompts: gerar (formulário + prévia ao vivo), modelos por tipo de site
// e blocos reutilizáveis.
// Logo e fotos: campos de imagem (colar, arrastar, escolher). As imagens ficam no
// navegador e são gravadas em [pasta do projeto]/fotos ao "Copiar e salvar no lead"
// (POST /leads/:id/folder/images); {logo} e {fotos} recebem os caminhos relativos.
// Endereço: vem do lead; se for editado aqui, pergunta se deve atualizar o lead.
import { api } from '../api.js';
import { esc, h, fmtDateTime, copyText } from '../util.js';
import { icon } from '../components/icons.js';
import { state } from '../state.js';
import { confirmDialog } from '../components/modal.js';
import { imageField } from '../components/imageField.js';
import { toast, toastError } from '../components/toast.js';
import { setTopbarActions } from '../shell.js';
import { promptTemplateDialog, promptBlockDialog } from '../components/promptEditors.js';
import {
  leadDefaults, CARRY_OVER, customVariables, buildPrompt, projectFolder, labelFor, imageValues, imageExt as imageExtOf,
} from '../components/promptLib.js';

const TABS = [
  { key: 'gerar', label: 'Gerar prompt' },
  { key: 'modelos', label: 'Modelos' },
  { key: 'blocos', label: 'Blocos reutilizáveis' },
];

export async function render(view, { query }) {
  view.classList.add('view-wide');
  let tab = TABS.some((t) => t.key === query.tab) ? query.tab : 'gerar';
  // Escolhas da aba "Gerar" preservadas ao trocar de aba
  const sel = { lead: query.lead ? Number(query.lead) : null, modelo: query.modelo ? Number(query.modelo) : null };

  view.innerHTML = `
    <div class="page-header">
      <div><h1>Prompts</h1><div class="subtitle">Gere o prompt do site a partir de modelos por tipo de site</div></div>
    </div>
    <div class="tabs">${TABS.map((t) => `<button class="tab" data-tab="${t.key}">${esc(t.label)}</button>`).join('')}</div>
    <div data-body></div>`;
  const body = view.querySelector('[data-body]');
  view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; show(); }));

  async function show() {
    view.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    setTopbarActions('');
    const [templates, blocks, settings] = await Promise.all([api.get('/prompt-templates'), api.get('/prompt-blocks'), api.get('/settings')]);
    const data = { templates, blocks, settings };
    api.get('/site-types').then((s) => { state.siteTypes = s; }).catch(() => {});
    if (tab === 'gerar') await renderGenerator(body, data, sel);
    else if (tab === 'modelos') renderTemplates(body, data, show);
    else renderBlocks(body, data, show);
    if (tab !== 'gerar') history.replaceState(null, '', `#/prompts?tab=${tab}`);
  }
  await show();
}

// ======================= Gerar =======================
const tplOptions = (list) => list.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
async function renderGenerator(body, { templates, blocks, settings }, sel) {
  const active = templates.filter((t) => t.active);
  if (!active.length) {
    body.innerHTML = '<div class="empty"><h3>Nenhum modelo de prompt ativo</h3><p><a href="#/prompts?tab=modelos">Crie um modelo na aba Modelos</a>.</p></div>';
    return;
  }
  const { items: leads } = await api.get('/leads');
  leads.sort((a, b) => a.business_name.localeCompare(b.business_name, 'pt-BR'));
  if (sel.lead && !leads.some((l) => l.id === sel.lead)) {
    try { leads.unshift(await api.get(`/leads/${sel.lead}`)); } catch { sel.lead = null; }
  }

  body.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div class="card-body form-grid">
        <div class="field">
          <label>Lead</label>
          <select class="select" name="lead">
            <option value="">Sem lead (só gerar e copiar)</option>
            ${leads.map((l) => `<option value="${l.id}" ${l.id === sel.lead ? 'selected' : ''}>${esc(l.business_name)}${l.city ? ` · ${esc(l.city)}` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Modelo</label>
          <div class="row">
            <select class="select grow" name="tpl">${tplOptions(active)}</select>
            <button type="button" class="btn" data-edit-tpl title="Editar o texto e os campos deste modelo">${icon('edit')} Editar modelo</button>
            <button type="button" class="btn" data-new-tpl title="Criar um modelo de prompt">${icon('plus')} Novo modelo</button>
          </div>
          <span class="hint" data-tpl-desc></span>
        </div>
      </div>
    </div>
    <div class="gen-layout">
      <form class="stack" data-form novalidate></form>
      <div class="card gen-preview">
        <div class="card-header">
          <h3>Prompt final</h3>
          <div class="row">
            <button class="btn btn-sm" data-copy>Copiar prompt</button>
            <button class="btn btn-sm btn-primary hidden" data-save>Copiar e salvar no lead</button>
          </div>
        </div>
        <div class="card-body stack" style="min-height:0">
          <div class="banner warn hidden" data-missing></div>
          <div class="small muted hidden" data-saved></div>
          <pre class="prompt-preview" data-preview></pre>
        </div>
      </div>
    </div>`;

  const leadSel = body.querySelector('[name=lead]');
  const tplSel = body.querySelector('[name=tpl]');
  const formEl = body.querySelector('[data-form]');
  if (sel.modelo && active.some((t) => t.id === sel.modelo)) tplSel.value = String(sel.modelo);

  let lead = null;
  let pastPrompts = [];
  let form = {};
  let folderTouched = false;
  // Imagens (ficam no navegador até salvar no lead) e situação da pasta fotos/ do lead
  const logoFiles = [];
  const fotoFiles = [];
  let existingImages = null;
  let imageWidgets = [];
  let addressAsked = null; // último endereço já perguntado (não pergunta de novo o mesmo)

  const tplNow = () => active.find((t) => t.id === Number(tplSel.value));

  async function loadLead() {
    sel.lead = leadSel.value ? Number(leadSel.value) : null;
    lead = null; pastPrompts = []; existingImages = null; addressAsked = null;
    logoFiles.length = 0; fotoFiles.length = 0;
    if (sel.lead) {
      [lead, pastPrompts, existingImages] = await Promise.all([
        api.get(`/leads/${sel.lead}`), api.get(`/leads/${sel.lead}/prompts`),
        api.get(`/leads/${sel.lead}/folder/images`).catch(() => null),
      ]);
    }
    const last = pastPrompts[0]?.values || {};
    // Sem modelo escolhido: usa o do tipo de site do lead (ou o do último prompt)
    if (!sel.modelo && lead) {
      const match = active.find((t) => t.id === pastPrompts[0]?.template_id) || active.find((t) => t.site_type && t.site_type === lead.site_type);
      if (match) tplSel.value = String(match.id);
    }
    form = { ...leadDefaults(lead) };
    for (const k of CARRY_OVER) if (last[k] !== undefined) form[k] = last[k];
    folderTouched = false;
    form.pasta_projeto = lead?.folder_path || '';
    applyTemplateDefaults(true);
  }

  // Campos próprios do modelo: mantém o que já foi digitado; senão último prompt do lead; senão padrão
  function applyTemplateDefaults(reset = false) {
    const tpl = tplNow();
    const lastSame = pastPrompts.find((p) => p.template_id === tpl.id)?.values || {};
    const last = pastPrompts[0]?.values || {};
    for (const name of customVariables(tpl.body, blocks)) {
      if (!reset && form[name] !== undefined) continue;
      form[name] = lastSame[name] ?? last[name] ?? tpl.fields?.[name]?.default ?? '';
    }
  }

  const syncUrl = () => window.history.replaceState(null, '', `#/prompts?${new URLSearchParams({ ...(sel.lead ? { lead: sel.lead } : {}), modelo: tplSel.value })}`);

  function autoFolder() {
    return projectFolder(settings.projects_dir, { nicho: form.nicho, nome: form.nome_negocio, cidade: form.cidade });
  }

  // ----- formulário -----
  const input = (name, label, { req = false, type = 'input', rows = 3, placeholder = '', hint = '', span = false } = {}) => `
    <div class="field ${span ? 'span-2' : ''}" data-field="${name}">
      <label class="${req ? 'req' : ''}">${esc(label)}</label>
      ${type === 'textarea'
        ? `<textarea class="textarea" name="${name}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(form[name])}</textarea>`
        : `<input class="input" name="${name}" value="${esc(form[name])}" placeholder="${esc(placeholder)}">`}
      ${hint ? `<span class="hint">${hint}</span>` : ''}
    </div>`;
  const yesNo = (name, label) => `
    <div class="field" data-field="${name}">
      <label>${esc(label)}</label>
      <select class="select" name="${name}"><option value="nao" ${form[name] === 'sim' ? '' : 'selected'}>Não</option><option value="sim" ${form[name] === 'sim' ? 'selected' : ''}>Sim</option></select>
    </div>`;

  function customField(name, f) {
    const label = f?.label || labelFor(name);
    const req = f?.required && f.type !== 'bool';
    if (f?.type === 'long') return input(name, label, { req, type: 'textarea', span: true });
    if (f?.type === 'bool') {
      return `<div class="field span-2" data-field="${name}"><label class="checkbox"><input type="checkbox" name="${name}" data-bool ${form[name] === 'sim' ? 'checked' : ''}> ${esc(label)}</label></div>`;
    }
    if (f?.type === 'options') {
      const opts = f.options || [];
      return `
        <div class="field" data-field="${name}">
          <label class="${req ? 'req' : ''}">${esc(label)}</label>
          <select class="select" name="${name}">
            ${req ? '' : '<option value="">—</option>'}
            ${opts.map((o) => `<option ${o === form[name] ? 'selected' : ''}>${esc(o)}</option>`).join('')}
          </select>
        </div>`;
    }
    return input(name, label, { req });
  }

  function renderForm() {
    const tpl = tplNow();
    body.querySelector('[data-tpl-desc]').textContent = [tpl.site_type ? `Tipo de site: ${tpl.site_type}` : '', tpl.description || ''].filter(Boolean).join(' · ');
    const custom = customVariables(tpl.body, blocks);
    if (!folderTouched && !lead?.folder_path) form.pasta_projeto = autoFolder();
    formEl.innerHTML = `
      <div class="card"><div class="card-header"><h3>Negócio</h3></div><div class="card-body form-grid">
        ${input('nome_negocio', 'Nome do negócio', { req: true })}
        ${input('nicho', 'Nicho')}
        ${input('cidade', 'Cidade')}
        ${input('whatsapp', 'WhatsApp')}
        ${input('endereco', 'Endereço', { span: true, placeholder: 'Rua, número - bairro', hint: lead ? 'Vem do cadastro do lead. Se você mudar aqui, o CRM pergunta se deve atualizar o lead.' : '' })}
      </div></div>
      <div class="card"><div class="card-header"><h3>Identidade visual <span class="faint small">(tudo opcional)</span></h3></div><div class="card-body form-grid">
        ${input('cores', 'Cores', { placeholder: 'Ex.: verde-escuro e creme' })}
        <div class="field" data-field="logo">
          <label>Logo</label>
          <div data-logo-slot></div>
          <span class="hint" data-logo-hint></span>
        </div>
        ${input('estilo', 'Estilo desejado', { type: 'textarea', rows: 2, span: true, placeholder: 'Ex.: moderno e minimalista, fotos claras' })}
        <div class="field span-2" data-field="fotos">
          <label>Fotos <span class="faint">(opcional)</span></label>
          <div data-fotos-slot></div>
          <span class="hint" data-fotos-hint></span>
        </div>
        ${input('instagram', 'Instagram', { span: true, placeholder: 'https://instagram.com/perfil', hint: 'Se preenchido, o prompt pede para analisar o perfil e extrair a identidade visual.' })}
      </div></div>
      <div class="card"><div class="card-header"><h3>Site e funcionalidades</h3></div><div class="card-body form-grid">
        ${yesNo('tem_site', 'Tem site?')}
        <div class="field ${form.tem_site === 'sim' ? '' : 'hidden'}" data-field="site_atual">
          <label>Link do site atual</label>
          <input class="input" name="site_atual" value="${esc(form.site_atual)}">
          <span class="hint">O prompt pede para analisar o site atual (manter, melhorar, desatualizado).</span>
        </div>
        ${yesNo('tem_extra', 'Terá alguma funcionalidade extra?')}
        <div class="field span-2 ${form.tem_extra === 'sim' ? '' : 'hidden'}" data-field="funcionalidade_extra">
          <label>Qual funcionalidade?</label>
          <textarea class="textarea" name="funcionalidade_extra" rows="2" placeholder="Ex.: agendamento online, cardápio com filtro">${esc(form.funcionalidade_extra)}</textarea>
        </div>
        ${input('observacoes', 'Observações', { type: 'textarea', rows: 3, span: true })}
      </div></div>
      <div class="card"><div class="card-header"><h3>Campos do modelo</h3><span class="small faint">${esc(tpl.name)}</span></div><div class="card-body form-grid">
        ${custom.length ? custom.map((n) => customField(n, tpl.fields?.[n])).join('') : '<div class="small faint span-2">Este modelo não tem campos próprios.</div>'}
      </div></div>
      <div class="card"><div class="card-header"><h3>Pasta do projeto</h3>${lead?.folder_path ? '<span class="small faint">já registrada no lead</span>' : ''}</div><div class="card-body stack">
        <input class="input mono" name="pasta_projeto" value="${esc(form.pasta_projeto)}">
        <span class="hint">${lead?.folder_path ? 'Pasta salva no lead. As imagens vão para a subpasta fotos.' : 'Calculada: [pasta base]\\[Nicho]\\[AAAA-MM]_[nome-do-negocio]. A pasta base fica em <a href="#/config">Configurações</a>.'}${lead && !lead.folder_path ? ' Ao salvar, ela fica registrada no lead.' : ''}</span>
      </div></div>`;
    mountImageFields();
  }

  // Campos de imagem: recriados a cada renderização do formulário (os arquivos persistem)
  function mountImageFields() {
    imageWidgets.forEach((w) => w.destroy());
    const disabled = !lead;
    const onChange = () => { updateImageHints(); update(); };
    imageWidgets = [
      imageField({ files: logoFiles, onChange, disabled, emptyText: 'Escolha um lead para salvar imagens na pasta do projeto' }),
      imageField({ multiple: true, files: fotoFiles, onChange, disabled, emptyText: 'Escolha um lead para salvar imagens na pasta do projeto' }),
    ];
    formEl.querySelector('[data-logo-slot]').appendChild(imageWidgets[0].el);
    formEl.querySelector('[data-fotos-slot]').appendChild(imageWidgets[1].el);
    updateImageHints();
  }

  function updateImageHints() {
    const logoHint = formEl.querySelector('[data-logo-hint]');
    const fotosHint = formEl.querySelector('[data-fotos-hint]');
    if (!logoHint) return;
    if (!lead) { logoHint.textContent = ''; fotosHint.textContent = ''; return; }
    const v = imageValues({ logoFile: logoFiles[0], fotoFiles, existing: existingImages });
    const already = existingImages?.logo && !logoFiles.length ? `Já existe ${existingImages.logo} na pasta. ` : '';
    logoHint.textContent = logoFiles.length
      ? `Será salvo como ${v.logo} ao salvar no lead${existingImages?.logo ? ' (o logo atual é mantido como logo-anterior)' : ''}.`
      : `${already}Ao salvar no lead, vai para fotos/logo.[extensão] e preenche {logo}.`;
    const have = existingImages?.fotos_count || 0;
    fotosHint.textContent = fotoFiles.length
      ? `${fotoFiles.length} nova(s): serão salvas como foto-NN ao salvar no lead, depois das ${have} já existente(s).`
      : have ? `Já há ${have} foto(s) em fotos/. Novas continuam a numeração.` : 'Salvas em fotos/ como foto-01, foto-02... ao salvar no lead; preenche {fotos}.';
  }

  // Preenche {logo} e {fotos} a partir dos arquivos (só com lead: sem lead nada é salvo)
  function applyImageValues() {
    Object.assign(form, lead ? imageValues({ logoFile: logoFiles[0], fotoFiles, existing: existingImages }) : { logo: '', fotos: '' });
  }

  function readForm() {
    for (const el of formEl.querySelectorAll('[name]')) form[el.name] = el.dataset.bool !== undefined ? (el.checked ? 'sim' : '') : el.value;
  }

  function update() {
    const tpl = tplNow();
    applyImageValues();
    const { text, missingRequired, unknownBlocks } = buildPrompt(tpl, blocks, form);
    body.querySelector('[data-preview]').textContent = text;
    const miss = body.querySelector('[data-missing]');
    const msgs = [];
    if (missingRequired.length) msgs.push(`<b>Campos obrigatórios sem preencher:</b> ${missingRequired.map((n) => esc(labelFor(n, tpl))).join(', ')}.`);
    if (unknownBlocks.length) msgs.push(`Blocos inexistentes no modelo: ${unknownBlocks.map((k) => `{{${esc(k)}}}`).join(', ')}.`);
    miss.innerHTML = `<div class="grow">${msgs.join('<br>')}</div>`;
    miss.classList.toggle('hidden', !msgs.length);
    formEl.querySelectorAll('[data-field]').forEach((f) => f.classList.toggle('invalid', missingRequired.includes(f.dataset.field)));
    body.querySelector('[data-save]').classList.toggle('hidden', !lead);
    const saved = body.querySelector('[data-saved]');
    saved.innerHTML = pastPrompts.length ? `${pastPrompts.length} prompt(s) já salvo(s) para este lead · último em ${fmtDateTime(pastPrompts[0].created_at)} (<a href="#/projetos/${lead.id}?tab=prompts">ver no projeto</a>)` : '';
    saved.classList.toggle('hidden', !pastPrompts.length);
    return { tpl, text, missingRequired };
  }

  formEl.addEventListener('input', (e) => {
    if (e.target.name === 'pasta_projeto') folderTouched = true;
    readForm();
    if (['nome_negocio', 'nicho', 'cidade'].includes(e.target.name) && !folderTouched && !lead?.folder_path) {
      form.pasta_projeto = autoFolder();
      formEl.querySelector('[name=pasta_projeto]').value = form.pasta_projeto;
    }
    update();
  });
  formEl.addEventListener('change', (e) => {
    readForm();
    if (e.target.name === 'tem_site') formEl.querySelector('[data-field=site_atual]').classList.toggle('hidden', form.tem_site !== 'sim');
    if (e.target.name === 'tem_extra') formEl.querySelector('[data-field=funcionalidade_extra]').classList.toggle('hidden', form.tem_extra !== 'sim');
    update();
    if (e.target.name === 'endereco') askUpdateAddress();
  });

  // Endereço editado no gerador: pergunta se deve atualizar o cadastro do lead
  async function askUpdateAddress() {
    if (!lead) return;
    const value = (form.endereco || '').trim();
    if (value === (lead.address || '').trim() || value === addressAsked) return;
    addressAsked = value;
    const ok = await confirmDialog({
      title: 'Atualizar o lead?',
      message: value ? `Salvar "${value}" como endereço de ${lead.business_name}?` : `Apagar o endereço de ${lead.business_name}?`,
      confirmLabel: 'Atualizar o lead',
    });
    if (!ok) return;
    try {
      lead = await api.patch(`/leads/${lead.id}`, { address: value });
      toast('Endereço do lead atualizado');
    } catch (err) { toastError(err); }
  }
  // Criar / editar modelo sem sair da tela: mantém o que já foi preenchido
  async function openEditor(tpl, opts = {}) {
    const siteTypes = [...new Set(templates.map((t) => t.site_type).filter(Boolean))];
    const saved = await promptTemplateDialog(tpl, { blocks, siteTypes, projectsDir: settings.projects_dir, ...opts });
    if (!saved) return;
    readForm();
    templates = await api.get('/prompt-templates');
    active.splice(0, active.length, ...templates.filter((t) => t.active));
    if (!active.length) { body.innerHTML = '<div class="empty"><h3>Nenhum modelo de prompt ativo</h3><p><a href="#/prompts?tab=modelos">Ver modelos</a></p></div>'; return; }
    tplSel.innerHTML = tplOptions(active);
    tplSel.value = String(active.some((t) => t.id === saved.id) ? saved.id : active[0].id);
    sel.modelo = Number(tplSel.value);
    applyTemplateDefaults();
    renderForm();
    update();
    syncUrl();
  }
  body.querySelector('[data-edit-tpl]').addEventListener('click', () => openEditor(tplNow()));
  body.querySelector('[data-new-tpl]').addEventListener('click', () => openEditor(null));

  tplSel.addEventListener('change', () => { readForm(); sel.modelo = Number(tplSel.value); applyTemplateDefaults(); renderForm(); update(); syncUrl(); });
  leadSel.addEventListener('change', async () => { await loadLead(); renderForm(); update(); syncUrl(); });

  body.querySelector('[data-copy]').addEventListener('click', async () => {
    const { text } = update();
    if (await copyText(text)) toast('Prompt copiado');
    else toastError('Não foi possível copiar automaticamente');
  });
  body.querySelector('[data-save]').addEventListener('click', async () => {
    const { tpl, text, missingRequired } = update();
    if (missingRequired.length && !(await confirmDialog({
      title: 'Campos obrigatórios vazios',
      message: `Faltam: ${missingRequired.map((n) => labelFor(n, tpl)).join(', ')}. Copiar e salvar mesmo assim?`,
      confirmLabel: 'Copiar e salvar',
    }))) return;
    let finalText = text;
    try {
      // 1) Imagens: grava em [pasta do projeto]/fotos e usa os caminhos reais em {logo}/{fotos}
      if (logoFiles.length || fotoFiles.length) {
        const fd = new FormData();
        if (logoFiles[0]) fd.append('logo', logoFiles[0], logoFiles[0].name || `logo${imageExtOf(logoFiles[0])}`);
        fotoFiles.forEach((f, i) => fd.append('fotos', f, f.name || `foto-${i + 1}${imageExtOf(f)}`));
        fd.append('folder_path', form.pasta_projeto || '');
        const r = await api.post(`/leads/${lead.id}/folder/images`, fd);
        existingImages = r;
        logoFiles.length = 0; fotoFiles.length = 0;
        applyImageValues();
        if (r.saved?.logo) form.logo = r.saved.logo;
        finalText = buildPrompt(tpl, blocks, form).text;
        const n = (r.saved?.logo ? 1 : 0) + (r.saved?.fotos?.length || 0);
        toast(`${n} imagem(ns) salva(s) em ${r.folder}\\fotos`);
      }
      // 2) Copia e registra o prompt
      const copied = await copyText(finalText);
      await api.post(`/leads/${lead.id}/prompts`, { template_id: tpl.id, values: form, text: finalText, folder_path: form.pasta_projeto });
      toast(copied ? 'Prompt copiado e salvo no lead' : 'Prompt salvo no lead (copie manualmente: a cópia automática falhou)');
      [lead, pastPrompts, existingImages] = await Promise.all([
        api.get(`/leads/${lead.id}`), api.get(`/leads/${lead.id}/prompts`),
        api.get(`/leads/${lead.id}/folder/images`).catch(() => existingImages),
      ]);
      renderForm();
      update();
    } catch (err) { toastError(err); }
  });

  await loadLead();
  renderForm();
  update();
  syncUrl();
}

// ======================= Modelos =======================
function renderTemplates(body, { templates, blocks, settings }, refresh) {
  const siteTypes = [...new Set(templates.map((t) => t.site_type).filter(Boolean))];
  const open = async (tpl, opts = {}) => { if (await promptTemplateDialog(tpl, { blocks, siteTypes, projectsDir: settings.projects_dir, ...opts })) refresh(); };
  setTopbarActions(`<button class="btn btn-primary" data-new>${icon('plus')} Novo modelo</button>`)
    .querySelector('[data-new]').addEventListener('click', () => open(null));

  const intro = `
    <div class="row between wrap" style="margin-bottom:16px;gap:12px">
      <p class="small muted" style="margin:0;max-width:760px">Um modelo por tipo de site. Escreva o texto do prompt com variáveis (<span class="mono">{nome_negocio}</span>, <span class="mono">{publico_alvo}</span>...) e blocos (<span class="mono">{{evitar}}</span>): cada variável nova vira um campo do formulário. Use <b>Duplicar</b> para criar um modelo a partir de outro.</p>
      <button class="btn btn-primary" data-new-body>${icon('plus')} Novo modelo</button>
    </div>`;
  if (!templates.length) {
    body.innerHTML = `${intro}<div class="empty"><h3>Nenhum modelo de prompt</h3><p>Crie um modelo por tipo de site (institucional, landing page, catálogo...).</p></div>`;
    body.querySelector('[data-new-body]').addEventListener('click', () => open(null));
    return;
  }
  body.innerHTML = `${intro}<div class="grid grid-2">${templates.map((t) => {
    const custom = customVariables(t.body, blocks);
    return `
      <div class="card tpl-card ${t.active ? '' : 'inactive'}" data-id="${t.id}">
        <div class="card-header">
          <h3 class="ellipsis">${esc(t.name)}</h3>
          <div class="row">
            ${t.active ? '' : '<span class="badge">Inativo</span>'}
            <span class="small faint">${t.generated_count} gerado(s)</span>
            <a class="btn btn-ghost btn-sm" href="#/prompts?modelo=${t.id}" title="Gerar com este modelo">Usar</a>
            <button class="btn btn-sm" data-edit title="Editar texto e campos">${icon('edit')} Editar</button>
            <button class="btn btn-ghost btn-sm" data-dup title="Criar um modelo novo a partir deste">Duplicar</button>
            <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
          </div>
        </div>
        <div class="card-body stack" style="gap:8px">
          <div class="row wrap" style="gap:6px">
            ${t.site_type ? `<span class="badge">${esc(t.site_type)}</span>` : ''}
            ${custom.map((v) => `<span class="chip chip-sm">${esc(t.fields?.[v]?.label || v)}${t.fields?.[v]?.required ? ' *' : ''}</span>`).join('')}
          </div>
          ${t.description ? `<div class="small muted">${esc(t.description)}</div>` : ''}
          <div class="tpl-body">${esc(t.body)}</div>
        </div>
      </div>`;
  }).join('')}</div>`;

  const byId = (el) => templates.find((x) => x.id === Number(el.closest('[data-id]').dataset.id));
  body.querySelector('[data-new-body]').addEventListener('click', () => open(null));
  body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => open(byId(b))));
  body.querySelectorAll('[data-dup]').forEach((b) => b.addEventListener('click', () => open(byId(b), { copy: true })));
  body.querySelectorAll('.tpl-card .tpl-body').forEach((el) => { el.style.cursor = 'pointer'; el.title = 'Clique para editar'; el.addEventListener('click', () => open(byId(el))); });
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const t = byId(b);
    const msg = t.generated_count
      ? `"${t.name}" já gerou ${t.generated_count} prompt(s). Ele será desativado (o histórico é mantido).`
      : `Excluir o modelo "${t.name}"?`;
    if (!(await confirmDialog({ title: 'Excluir modelo', message: msg, confirmLabel: t.generated_count ? 'Desativar' : 'Excluir', danger: true }))) return;
    try { await api.del(`/prompt-templates/${t.id}`); toast(t.generated_count ? 'Modelo desativado' : 'Modelo excluído'); refresh(); } catch (err) { toastError(err); }
  }));
}

// ======================= Blocos =======================
function renderBlocks(body, { blocks }, refresh) {
  const open = async (block) => { if (await promptBlockDialog(block, { blocks })) refresh(); };
  setTopbarActions(`<button class="btn btn-primary" data-new>${icon('plus')} Novo bloco</button>`)
    .querySelector('[data-new]').addEventListener('click', () => open(null));

  const intro = '<p class="small muted" style="margin:0 0 16px">Trechos compartilhados entre modelos. Use <span class="mono">{{chave}}</span> no texto do modelo; editar o bloco atualiza todos os modelos que o usam.</p>';
  if (!blocks.length) {
    body.innerHTML = `${intro}<div class="empty"><h3>Nenhum bloco</h3><p>Ex.: "Evitar", "Requisitos de qualidade", "Entrega".</p></div>`;
    return;
  }
  body.innerHTML = `${intro}<div class="grid grid-2">${blocks.map((b) => `
    <div class="card tpl-card" data-id="${b.id}">
      <div class="card-header">
        <h3 class="ellipsis">${esc(b.name)}</h3>
        <div class="row">
          <span class="mono faint">{{${esc(b.key)}}}</span>
          <button class="btn btn-ghost btn-icon btn-sm" data-edit title="Editar">${icon('edit')}</button>
          <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
        </div>
      </div>
      <div class="card-body stack" style="gap:8px">
        <div class="small muted">${b.used_by.length ? `Usado em: ${b.used_by.map((u) => esc(u.name)).join(', ')}` : 'Não usado em nenhum modelo'}</div>
        <div class="tpl-body">${esc(b.body)}</div>
      </div>
    </div>`).join('')}</div>`;

  const byId = (el) => blocks.find((x) => x.id === Number(el.closest('[data-id]').dataset.id));
  body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => open(byId(b))));
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const blk = byId(b);
    if (!(await confirmDialog({ title: 'Excluir bloco', message: `Excluir o bloco "${blk.name}"?`, confirmLabel: 'Excluir', danger: true }))) return;
    try { await api.del(`/prompt-blocks/${blk.id}`); toast('Bloco excluído'); refresh(); } catch (err) { toastError(err); }
  }));
}
