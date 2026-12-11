// Aba "Mensagens" do lead: escolher modelo, ver a mensagem preenchida, copiar,
// abrir no WhatsApp (registra o envio automaticamente) e histórico de envios.
import { api } from '../../api.js';
import { esc, h, fmtDateTime, waLink, copyText } from '../../util.js';
import { domain, labelOf } from '../../state.js';
import { icon } from '../../components/icons.js';
import { confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';
import { renderTemplate } from '../../lib/template.js';
import { leadVariables, VARIABLE_LABELS } from '../../components/leadVariables.js';
import { leadDemoState } from './demoTab.js';

// Tipo de modelo sugerido conforme o status do lead
const TYPE_BY_STATUS = {
  nao_contatado: 'primeiro_contato',
  aguardando_resposta: 'reenvio',
  vai_olhar_demo: 'reenvio',
  em_negociacao: 'valores',
  fechado: 'pos_venda',
  recusado: 'recontato',
  concluido: 'venda_extra',
};

export async function renderMessagesTab(body, ctx) {
  const lead = ctx.lead;
  const [templates, sends] = await Promise.all([api.get('/message-templates'), api.get(`/leads/${lead.id}/messages`)]);
  const active = templates.filter((t) => t.active);
  const linkPending = leadDemoState(lead) === 'aguardando_envio';
  const wantedType = ctx.consumeMessageType?.() || (linkPending ? 'envio_demo' : TYPE_BY_STATUS[lead.status]);
  const initial = active.find((t) => t.type === wantedType) || active[0];
  const vars = leadVariables(lead);

  const groups = domain().templateTypes
    .map((tt) => ({ tt, list: active.filter((t) => t.type === tt.key) }))
    .filter((g) => g.list.length);

  const card = h(`
    <div class="card">
      <div class="card-header"><h3>Enviar mensagem</h3>
        <a class="small" href="#/mensagens">Gerenciar modelos</a>
      </div>
      <div class="card-body stack">
        <div class="field">
          <label>Modelo</label>
          <select class="select" name="template">
            ${groups.map((g) => `<optgroup label="${esc(g.tt.label)}">
              ${g.list.map((t) => `<option value="${t.id}" ${t.id === initial?.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
            </optgroup>`).join('')}
            <option value="" ${initial ? '' : 'selected'}>Texto livre (sem modelo)</option>
          </select>
        </div>
        <div class="field">
          <label>Mensagem <span class="faint">(pode ajustar antes de enviar)</span></label>
          <textarea class="textarea" name="text" rows="8"></textarea>
          <div class="field-error" data-missing></div>
        </div>
        ${linkPending ? '<div class="small muted">Ao registrar uma mensagem do tipo <b>Envio da demo</b>, começa a contar a validade da demo.</div>' : ''}
        ${lead.status === 'nao_contatado' ? `
          <label class="checkbox"><input type="checkbox" name="move" checked> Mover o lead para "Aguardando resposta" ao registrar o envio</label>` : ''}
      </div>
      <div class="card-footer" style="justify-content:space-between">
        <span class="small faint" data-hint>O envio é registrado ao abrir no WhatsApp.</span>
        <div class="row">
          <button class="btn" data-copy>Copiar</button>
          <button class="btn hidden" data-register>Registrar como enviada</button>
          <a class="btn btn-primary" data-wa target="_blank" rel="noopener">${icon('whatsapp')} Abrir no WhatsApp</a>
        </div>
      </div>
    </div>`);
  body.appendChild(card);

  const sel = card.querySelector('[name=template]');
  const ta = card.querySelector('[name=text]');
  const wa = card.querySelector('[data-wa]');
  const missingEl = card.querySelector('[data-missing]');

  function fill() {
    const tpl = templates.find((t) => t.id === Number(sel.value));
    const { text, missing } = tpl ? renderTemplate(tpl.body, vars) : { text: '', missing: [] };
    ta.value = text;
    missingEl.innerHTML = missing.length
      ? `Sem valor para: ${missing.map((m) => esc(VARIABLE_LABELS[m] || m)).join(', ')}.${missing.some((m) => m.includes('demo')) ? ' Cadastre a demo na aba <a href="#" data-goto-demo>Demo</a>.' : ''}`
      : '';
    missingEl.querySelector('[data-goto-demo]')?.addEventListener('click', (e) => { e.preventDefault(); ctx.showTab('demo'); });
    syncWa();
  }
  function syncWa() {
    const link = waLink(lead.whatsapp, ta.value);
    if (link) { wa.href = link; wa.classList.remove('disabled'); wa.removeAttribute('aria-disabled'); wa.title = ''; }
    else { wa.removeAttribute('href'); wa.classList.add('disabled'); wa.setAttribute('aria-disabled', 'true'); wa.title = 'Cadastre o WhatsApp do lead na Visão geral'; }
  }
  sel.addEventListener('change', fill);
  ta.addEventListener('input', syncWa);
  fill();

  async function register(channel) {
    const payload = {
      template_id: sel.value ? Number(sel.value) : null,
      rendered_text: ta.value,
      channel,
      move_to_waiting: card.querySelector('[name=move]')?.checked ?? false,
    };
    try {
      await api.post(`/leads/${lead.id}/messages`, payload);
      toast('Envio registrado');
      await ctx.refreshAll();
    } catch (err) { toastError(err); }
  }

  wa.addEventListener('click', (e) => {
    if (!wa.href) { e.preventDefault(); toastError('Cadastre o WhatsApp do lead na Visão geral'); return; }
    if (!ta.value.trim()) { e.preventDefault(); toastError('A mensagem está vazia'); return; }
    // O link abre normalmente (nova aba); o registro acontece em paralelo
    register('whatsapp');
  });

  card.querySelector('[data-copy]').addEventListener('click', async () => {
    if (await copyText(ta.value)) toast('Mensagem copiada');
    else { ta.focus(); ta.select(); toastError('Não foi possível copiar automaticamente: o texto foi selecionado, use Ctrl+C.'); }
    // Em qualquer caso, permite registrar o envio feito por fora
    card.querySelector('[data-register]').classList.remove('hidden');
    card.querySelector('[data-hint]').textContent = 'Depois de enviar por fora, clique em "Registrar como enviada".';
  });
  card.querySelector('[data-register]').addEventListener('click', () => register('copiado'));

  // Histórico de envios
  const hist = h(`
    <div class="card" style="margin-top:16px">
      <div class="card-header"><h3>Mensagens enviadas</h3><span class="small faint">${sends.length} envio(s)</span></div>
      ${sends.length ? `<ul class="list">${sends.map((m) => `
        <li class="list-item" style="align-items:flex-start" data-id="${m.id}">
          <div class="grow">
            <div class="row wrap" style="gap:6px">
              <span class="cell-title">${esc(m.template_name || 'Texto livre')}</span>
              ${m.template_type ? `<span class="badge">${esc(labelOf('templateTypes', m.template_type))}</span>` : ''}
              <span class="small faint">${fmtDateTime(m.sent_at)}</span>
            </div>
            ${m.rendered_text ? `<details class="small muted" style="margin-top:4px"><summary>Ver texto</summary><div class="tpl-body" style="margin-top:6px">${esc(m.rendered_text)}</div></details>` : ''}
          </div>
          <button class="btn btn-ghost btn-icon btn-sm" data-del title="Desfazer registro">${icon('trash')}</button>
        </li>`).join('')}</ul>` : '<div class="empty small">Nenhuma mensagem registrada.</div>'}
    </div>`);
  body.appendChild(hist);
  hist.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.closest('[data-id]').dataset.id;
    if (!(await confirmDialog({ title: 'Desfazer registro', message: 'Remover este envio do histórico e das estatísticas? O status do lead não é alterado.', confirmLabel: 'Remover', danger: true }))) return;
    await api.del(`/messages/${id}`);
    toast('Registro removido');
    ctx.refreshAll();
  }));
}

export { TYPE_BY_STATUS };
