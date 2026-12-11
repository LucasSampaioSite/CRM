// Aba "Pós-venda" do lead (fechados e concluídos): depoimento, "fecharia mais
// projetos comigo?" e venda extra.
import { api } from '../../api.js';
import { esc, h, fmtDate, daysSince } from '../../util.js';
import { domain, state } from '../../state.js';
import { toast, toastError } from '../../components/toast.js';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export async function renderPostsaleTab(body, ctx) {
  const lead = ctx.lead;
  const ps = await api.get(`/leads/${lead.id}/postsale`);
  const d = domain();
  const supportOver = lead.support_until && daysSince(lead.support_until) > 0;
  const concluded = lead.status === 'concluido';

  const hint = !concluded && !supportOver
    ? `<div class="banner info"><div class="grow">O pós-venda começa ao fim do suporte (${lead.support_until ? fmtDate(lead.support_until) : 'que conta a partir da entrega'}). Você já pode preencher se quiser.</div></div>`
    : !ps.testimonial_requested_at && !ps.testimonial_text
      ? '<div class="banner warn"><div class="grow"><b>Peça o depoimento.</b> O suporte terminou; bom momento para pedir.</div></div>' : '';

  const form = h(`
    <form class="stack" style="gap:16px" novalidate>
      ${hint}
      <div class="card">
        <div class="card-header"><h3>Depoimento</h3>
          ${ps.testimonial_text ? '<span class="badge ok">Recebido</span>' : ps.testimonial_requested_at ? `<span class="badge">Pedido em ${fmtDate(ps.testimonial_requested_at)}</span>` : '<span class="badge">Não pedido</span>'}
        </div>
        <div class="card-body form-grid">
          <div class="field">
            <label>Pedido em</label>
            <div class="row">
              <input class="input" type="date" name="testimonial_requested_at" value="${esc(ps.testimonial_requested_at || '')}">
              ${ps.testimonial_requested_at ? '' : '<button type="button" class="btn btn-sm" data-asked>Pedi hoje</button>'}
            </div>
          </div>
          <div class="field" style="justify-content:flex-end">
            <label class="checkbox"><input type="checkbox" name="testimonial_authorized" ${ps.testimonial_authorized ? 'checked' : ''}> Autorizou usar no portfólio</label>
          </div>
          <div class="field span-2">
            <label>Texto do depoimento</label>
            <textarea class="textarea" name="testimonial_text" rows="4">${esc(ps.testimonial_text)}</textarea>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Fecharia mais projetos comigo?</h3></div>
        <div class="card-body form-grid">
          <div class="field">
            <label>Resposta</label>
            <select class="select" name="would_rehire">
              <option value="">Ainda não perguntei</option>
              ${d.rehireOptions.map((o) => `<option value="${o.key}" ${o.key === ps.would_rehire ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field span-2">
            <label>Comentário</label>
            <textarea class="textarea" name="rehire_comment" rows="2">${esc(ps.rehire_comment)}</textarea>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3>Venda extra</h3>
          ${ps.upsell_done_at ? `<span class="badge ok">Oferecida em ${fmtDate(ps.upsell_done_at)}</span>` : ''}
        </div>
        <div class="card-body form-grid">
          <div class="field">
            <label>Lembrar em</label>
            <input class="input" type="date" name="upsell_date" value="${esc(ps.upsell_date || '')}">
            <span class="hint">Sugerida automaticamente ${state.meta.defaults.upsellAfterMonths} meses após concluir.</span>
          </div>
          <div class="field">
            <label>Oferecida em</label>
            <input class="input" type="date" name="upsell_done_at" value="${esc(ps.upsell_done_at || '')}">
          </div>
          <div class="field span-2">
            <label>Ideias de melhoria para oferecer</label>
            <textarea class="textarea" name="upsell_ideas" rows="3" placeholder="Ex.: agendamento online, nova página de serviços">${esc(ps.upsell_ideas)}</textarea>
          </div>
        </div>
      </div>
      <div class="row" style="justify-content:flex-end"><button type="submit" class="btn btn-primary">Salvar pós-venda</button></div>
    </form>`);
  body.appendChild(form);

  form.querySelector('[data-asked]')?.addEventListener('click', () => { form.elements.testimonial_requested_at.value = todayIso(); form.requestSubmit(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements;
    try {
      await api.put(`/leads/${lead.id}/postsale`, {
        testimonial_requested_at: f.testimonial_requested_at.value,
        testimonial_text: f.testimonial_text.value,
        testimonial_authorized: f.testimonial_authorized.checked,
        would_rehire: f.would_rehire.value,
        rehire_comment: f.rehire_comment.value,
        upsell_date: f.upsell_date.value,
        upsell_done_at: f.upsell_done_at.value,
        upsell_ideas: f.upsell_ideas.value,
      });
      toast('Pós-venda salvo');
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  });
}
