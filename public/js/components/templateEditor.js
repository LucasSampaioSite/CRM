// Editor de modelo de mensagem: nome, tipo, texto com variáveis e prévia ao vivo.
import { api } from '../api.js';
import { esc, h } from '../util.js';
import { domain } from '../state.js';
import { options } from './status.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';
import { renderTemplate, lintTemplate } from '../lib/template.js';
import { SAMPLE_VARIABLES, VARIABLE_LABELS } from './leadVariables.js';

export function templateDialog(tpl = null, { defaultType } = {}) {
  const d = domain();
  const vars = d.templateVariables;
  const body = h(`
    <div class="tpl-editor">
      <div class="stack">
        <div class="form-grid">
          <div class="field">
            <label class="req">Nome</label>
            <input class="input" name="name" maxlength="120" value="${esc(tpl?.name)}" placeholder="Ex.: Demo pronta – curta">
          </div>
          <div class="field">
            <label class="req">Tipo</label>
            <select class="select" name="type">${options(d.templateTypes, tpl?.type || defaultType || 'primeiro_contato')}</select>
          </div>
        </div>
        <div class="field">
          <label class="req">Texto</label>
          <div class="var-chips">
            ${vars.map((v) => `<button type="button" class="chip chip-sm" data-var="${v}" title="${esc(VARIABLE_LABELS[v] || v)}">{${v}}</button>`).join('')}
          </div>
          <textarea class="textarea mono-ish" name="body" rows="10" placeholder="Olá! Preparei uma prévia do site da {nome_negocio}: {link_demo}">${esc(tpl?.body)}</textarea>
          <span class="hint">Trecho condicional: <span class="mono">{?link_demo}texto só se houver demo{/link_demo}</span>. Use <span class="mono">{!var}…{/var}</span> para "se estiver vazio".</span>
          <div class="field-error" data-lint></div>
        </div>
        <label class="checkbox"><input type="checkbox" name="active" ${tpl?.active === 0 ? '' : 'checked'}> Ativo (aparece na hora de enviar)</label>
      </div>
      <div class="tpl-preview">
        <div class="label">Prévia com dados de exemplo</div>
        <div class="msg-bubble" data-preview></div>
      </div>
    </div>`);

  const ta = body.querySelector('[name=body]');
  const update = () => {
    body.querySelector('[data-preview]').textContent = renderTemplate(ta.value, SAMPLE_VARIABLES).text || '…';
    body.querySelector('[data-lint]').textContent = lintTemplate(ta.value, vars).join(' ');
  };
  ta.addEventListener('input', update);
  body.querySelectorAll('[data-var]').forEach((b) => b.addEventListener('click', () => {
    const token = `{${b.dataset.var}}`;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? start;
    ta.value = ta.value.slice(0, start) + token + ta.value.slice(end);
    ta.focus();
    ta.setSelectionRange(start + token.length, start + token.length);
    update();
  }));
  update();

  return openModal({
    title: tpl ? 'Editar modelo' : 'Novo modelo de mensagem',
    body,
    size: 'lg',
    onSubmit: async (form) => {
      const payload = {
        name: form.elements.name.value.trim(),
        type: form.elements.type.value,
        body: form.elements.body.value,
        active: form.elements.active.checked,
      };
      if (!payload.name) throw new Error('Informe o nome do modelo');
      if (!payload.body.trim()) throw new Error('Escreva o texto do modelo');
      const saved = tpl ? await api.patch(`/message-templates/${tpl.id}`, payload) : await api.post('/message-templates', payload);
      toast('Modelo salvo');
      return saved;
    },
  }).done;
}
