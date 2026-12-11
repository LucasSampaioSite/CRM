// Aba "Demo" do lead: demo atual (link, publicação, validade, status) e histórico.
// Ao expirar: aviso para mandar a última mensagem ou tirar do ar.
import { api } from '../../api.js';
import { esc, h, fmtDate, fmtDateTime, toInputDateTime, nowLocalIso, daysSince, externalUrl, copyText } from '../../util.js';
import { state, labelOf } from '../../state.js';
import { icon } from '../../components/icons.js';
import { openModal, confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';

// Estado efetivo da demo atual a partir dos campos resumidos do lead (lista/kanban)
export function leadDemoState(lead) {
  if (!lead.demo_url) return null;
  if (lead.demo_status === 'tirada') return 'tirada';
  if (!lead.demo_expires_at) return 'aguardando_envio';
  return daysSince(lead.demo_expires_at) > 0 ? 'expirada' : 'no_ar';
}

export function demoStateBadge(stateKey, expiresAt) {
  if (stateKey === 'tirada') return '<span class="badge">Tirada do ar</span>';
  if (stateKey === 'expirada') return '<span class="badge danger">Expirada</span>';
  if (stateKey === 'aguardando_envio') return '<span class="badge">Link não enviado</span>';
  const left = -daysSince(expiresAt);
  if (left <= 1) return `<span class="badge warn">${left === 0 ? 'Expira hoje' : 'Expira amanhã'}</span>`;
  return '<span class="badge ok">No ar</span>';
}

export async function renderDemoTab(body, ctx) {
  const lead = ctx.lead;
  const demos = await api.get(`/leads/${lead.id}/demos`);
  const current = demos[0];

  if (current) {
    const left = -daysSince(current.expires_at);
    let banner = '';
    if (current.state === 'aguardando_envio') {
      banner = `<div class="banner info">
        <div class="grow"><b>Link ainda não enviado.</b> Os ${current.validity_days} dias de validade começam a contar quando você enviar a mensagem de <b>Envio da demo</b> ou mudar o status para <b>Vai olhar a demo</b>.</div>
        <button class="btn btn-sm btn-primary" data-send-link>Enviar link</button>
        <button class="btn btn-sm" data-mark-sent>Já enviei</button>
      </div>`;
    } else if (current.state === 'expirada' && !current.final_message_sent_at) {
      banner = `<div class="banner danger">
        <div class="grow"><b>Demo expirada sem resposta.</b> Envie a última mensagem ou tire a demo do ar.</div>
        <button class="btn btn-sm" data-last-msg>Enviar última mensagem</button>
        <button class="btn btn-sm" data-takedown2>Tirar do ar</button>
      </div>`;
    } else if (current.state === 'no_ar' && left <= 1) {
      banner = `<div class="banner warn"><div class="grow"><b>A demo ${left === 0 ? 'expira hoje' : 'expira amanhã'}.</b> Bom momento para um reenvio.</div>
        <button class="btn btn-sm" data-last-msg>Enviar mensagem</button></div>`;
    }

    const card = h(`
      <div class="card">
        <div class="card-header">
          <h3>Demo atual</h3>
          ${demoStateBadge(current.state, current.expires_at)}
        </div>
        <div class="card-body stack">
          ${banner}
          <div class="row wrap" style="gap:8px">
            <a class="mono grow ellipsis" href="${esc(externalUrl(current.url))}" target="_blank" rel="noopener">${esc(current.url)}</a>
            <button class="btn btn-sm" data-copy-url>Copiar link</button>
          </div>
          <dl class="kv">
            <dt>Publicada em</dt><dd>${fmtDateTime(current.published_at)}</dd>
            <dt>Validade</dt><dd>${current.validity_days} dias, a partir do envio do link</dd>
            <dt>Link enviado em</dt><dd>${current.link_sent_start ? `${fmtDateTime(current.link_sent_start)} <span class="faint">(${{ manual: 'marcado manualmente', mensagem: 'pela mensagem de envio', status: 'pelo status "Vai olhar a demo"' }[current.link_sent_source] || ''})</span>` : '<span class="faint">ainda não enviado</span>'}</dd>
            <dt>No ar até</dt><dd>${current.expires_at ? fmtDate(current.expires_at) : '<span class="faint">começa a contar no envio do link</span>'}${current.state === 'no_ar' ? ` <span class="faint">(${left === 0 ? 'hoje' : `${left} dia(s)`})</span>` : ''}</dd>
            ${current.taken_down_at ? `<dt>Tirada do ar em</dt><dd>${fmtDateTime(current.taken_down_at)}</dd>` : ''}
            ${current.final_message_sent_at ? `<dt>Última mensagem</dt><dd>${fmtDateTime(current.final_message_sent_at)}</dd>` : ''}
          </dl>
        </div>
        <div class="card-footer" style="justify-content:space-between">
          <button class="btn btn-ghost btn-sm btn-danger" data-delete>${icon('trash')} Excluir registro</button>
          <div class="row">
            ${current.state === 'expirada' && !current.final_message_sent_at ? '<button class="btn btn-sm" data-mark-final>Marcar última mensagem enviada</button>' : ''}
            <button class="btn btn-sm" data-edit>${icon('edit')} Editar</button>
            ${current.state === 'tirada'
              ? '<button class="btn btn-sm" data-restore>Recolocar no ar</button>'
              : '<button class="btn btn-sm" data-takedown>Tirar do ar</button>'}
          </div>
        </div>
      </div>`);
    body.appendChild(card);

    const goMessage = () => { ctx.setMessageType('reenvio'); ctx.showTab('messages'); };
    card.querySelectorAll('[data-last-msg]').forEach((b) => b.addEventListener('click', goMessage));
    card.querySelector('[data-send-link]')?.addEventListener('click', () => { ctx.setMessageType('envio_demo'); ctx.showTab('messages'); });
    card.querySelector('[data-mark-sent]')?.addEventListener('click', async () => {
      await api.patch(`/demos/${current.id}`, { link_sent_at: nowLocalIso() });
      toast('Envio do link marcado: a validade começou a contar');
      ctx.refreshAll();
    });
    card.querySelector('[data-copy-url]').addEventListener('click', async () => {
      if (await copyText(current.url)) toast('Link copiado'); else toastError('Não foi possível copiar');
    });
    const takeDown = async () => {
      if (!(await confirmDialog({ title: 'Tirar demo do ar', message: 'Registrar que a demo foi tirada do ar agora? (Lembre de despublicar no Netlify.)', confirmLabel: 'Tirar do ar' }))) return;
      await api.post(`/demos/${current.id}/take-down`, {});
      toast('Demo marcada como tirada do ar');
      ctx.refreshAll();
    };
    card.querySelector('[data-takedown]')?.addEventListener('click', takeDown);
    card.querySelector('[data-takedown2]')?.addEventListener('click', takeDown);
    card.querySelector('[data-restore]')?.addEventListener('click', async () => {
      await api.post(`/demos/${current.id}/restore`, {});
      toast('Demo recolocada no ar');
      ctx.refreshAll();
    });
    card.querySelector('[data-mark-final]')?.addEventListener('click', async () => {
      await api.patch(`/demos/${current.id}`, { final_message_sent_at: nowLocalIso() });
      toast('Última mensagem registrada');
      ctx.refreshAll();
    });
    card.querySelector('[data-edit]').addEventListener('click', async () => {
      if (await demoDialog(lead, current)) ctx.refreshAll();
    });
    card.querySelector('[data-delete]').addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Excluir registro da demo', message: 'Apagar este registro de demo (e seus eventos na linha do tempo)? Use só para corrigir um cadastro errado.', confirmLabel: 'Excluir', danger: true }))) return;
      await api.del(`/demos/${current.id}`);
      toast('Registro excluído');
      ctx.refreshAll();
    });
  }

  const newCard = h(`
    <div class="card" style="margin-top:${current ? 16 : 0}px">
      <div class="card-header"><h3>${current ? 'Publicar nova versão da demo' : 'Cadastrar demo publicada'}</h3></div>
      <div class="card-body small muted" style="padding-bottom:0">${current ? 'Use quando republicar a demo (novo link ou nova validade). A anterior fica no histórico.' : 'Cole o link publicado (ex.: Netlify). A validade padrão é de ' + state.meta.defaults.demoValidityDays + ' dias, contados a partir do envio do link ao cliente.'}</div>
      <div class="card-footer"><button class="btn btn-primary" data-new>${icon('plus')} ${current ? 'Nova versão' : 'Cadastrar demo'}</button></div>
    </div>`);
  body.appendChild(newCard);
  newCard.querySelector('[data-new]').addEventListener('click', async () => {
    if (await demoDialog(lead)) ctx.refreshAll();
  });

  if (demos.length > 1) {
    body.appendChild(h(`
      <div class="card" style="margin-top:16px">
        <div class="card-header"><h3>Versões anteriores</h3></div>
        <table class="table"><thead><tr><th>Link</th><th>Publicada</th><th>Validade</th><th>Situação</th></tr></thead>
          <tbody>${demos.slice(1).map((d) => `<tr>
            <td class="mono ellipsis" style="max-width:280px">${esc(d.url)}</td>
            <td class="nowrap">${fmtDate(d.published_at)}</td>
            <td class="nowrap">${d.validity_days} dias</td>
            <td>${esc(labelOf('demoStatuses', d.state))}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>`));
  }
}

function demoDialog(lead, demo = null) {
  const body = h(`
    <div class="stack">
      <div class="field">
        <label class="req">Link da demo</label>
        <input class="input" name="url" placeholder="https://nome-do-negocio.netlify.app" value="${esc(demo?.url)}">
      </div>
      <div class="form-grid">
        <div class="field">
          <label>Publicada em</label>
          <input class="input" type="datetime-local" name="published_at" value="${demo ? toInputDateTime(demo.published_at) : nowLocalIso()}">
        </div>
        <div class="field">
          <label>Validade (dias)</label>
          <input class="input num" type="number" min="1" name="validity_days" value="${demo?.validity_days ?? state.meta.defaults.demoValidityDays}">
        </div>
      </div>
      <div class="field">
        <label>Link enviado em <span class="faint">(opcional)</span></label>
        <input class="input" type="datetime-local" name="link_sent_at" value="${toInputDateTime(demo?.link_sent_at)}">
        <div class="hint small faint">Deixe vazio: a data é preenchida sozinha quando você registrar a mensagem de Envio da demo. A validade conta a partir daqui.</div>
      </div>
    </div>`);
  return openModal({
    title: demo ? 'Editar demo' : 'Cadastrar demo',
    description: lead.business_name,
    body,
    size: 'sm',
    onSubmit: async (form) => {
      const url = form.elements.url.value.trim();
      if (!url) throw new Error('Informe o link da demo');
      const payload = {
        url,
        published_at: form.elements.published_at.value,
        validity_days: Number(form.elements.validity_days.value) || state.meta.defaults.demoValidityDays,
        link_sent_at: form.elements.link_sent_at.value,
      };
      if (demo) await api.patch(`/demos/${demo.id}`, payload);
      else await api.post(`/leads/${lead.id}/demos`, payload);
      toast('Demo salva');
      return true;
    },
  }).done;
}
