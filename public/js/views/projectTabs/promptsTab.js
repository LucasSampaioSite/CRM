// Aba "Prompts" do projeto: prompts gerados (data, modelo, tipo de site, pasta e texto).
import { api } from '../../api.js';
import { esc, h, fmtDateTime, copyText } from '../../util.js';
import { icon } from '../../components/icons.js';
import { confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';

export async function renderPromptsTab(body, ctx) {
  const lead = ctx.lead;
  const list = await api.get(`/leads/${lead.id}/prompts`);
  const card = h(`
    <div class="card">
      <div class="card-header">
        <h3>Prompts gerados</h3>
        <a class="btn btn-primary btn-sm" href="#/prompts?lead=${lead.id}">${icon('prompt')} Gerar prompt</a>
      </div>
      ${list.length ? `<ul class="list">${list.map((p) => `
        <li class="list-item" style="align-items:flex-start" data-id="${p.id}">
          <div class="grow" style="min-width:0">
            <div class="row wrap" style="gap:6px">
              <span class="cell-title">${esc(p.template_name || 'Modelo excluído')}</span>
              ${p.site_type ? `<span class="badge">${esc(p.site_type)}</span>` : ''}
              <span class="small faint">${fmtDateTime(p.created_at)}</span>
            </div>
            ${p.folder_path ? `<div class="mono small muted ellipsis" style="margin-top:4px">${esc(p.folder_path)}</div>` : ''}
            <details class="small muted" style="margin-top:4px"><summary>Ver prompt</summary><pre class="prompt-preview" style="margin-top:6px;max-height:420px">${esc(p.text)}</pre></details>
          </div>
          <button class="btn btn-sm" data-copy>Copiar</button>
          <a class="btn btn-ghost btn-sm" href="#/prompts?lead=${lead.id}&modelo=${p.template_id || ''}" title="Gerar de novo com este modelo">Gerar de novo</a>
          <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
        </li>`).join('')}</ul>`
      : '<div class="empty small">Nenhum prompt gerado para este projeto. Clique em "Gerar prompt": os dados do lead já vêm preenchidos.</div>'}
    </div>`);
  body.appendChild(card);
  const byId = (el) => list.find((p) => p.id === Number(el.closest('[data-id]').dataset.id));
  card.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    if (await copyText(byId(b).text)) toast('Prompt copiado'); else toastError('Não foi possível copiar');
  }));
  card.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Excluir prompt', message: 'Remover este prompt do histórico do lead (e da linha do tempo)?', confirmLabel: 'Excluir', danger: true }))) return;
    await api.del(`/prompts/${byId(b).id}`);
    toast('Prompt excluído');
    ctx.refreshAll();
  }));
}
