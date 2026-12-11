// Aba "Visão geral" do projeto: pasta local (abrir no Explorador / VS Code),
// cópia no Drive, repositório, miniatura da demo e aprendizados.
// Pasta padrão: [pasta base]\[Nicho]\[AAAA-MM]_[nome-do-negocio] (criada pelo servidor).
import { api } from '../../api.js';
import { esc, h, externalUrl, fmtDate } from '../../util.js';
import { icon } from '../../components/icons.js';
import { confirmDialog } from '../../components/modal.js';
import { toast, toastError } from '../../components/toast.js';
import { driveSavedDialog } from '../../components/driveDialog.js';

export async function renderOverviewTab(body, ctx) {
  const lead = ctx.lead;
  const folder = await api.get(`/leads/${lead.id}/folder`);
  const wrap = h('<div class="stack" style="gap:16px"></div>');
  body.appendChild(wrap);

  // ---------- Pasta e repositório ----------
  const status = !lead.folder_path
    ? '<span class="badge">Sem pasta</span>'
    : folder.error ? '<span class="badge warn">Caminho incompleto</span>'
      : folder.exists ? '<span class="badge ok">Pasta encontrada</span>' : '<span class="badge warn">Pasta não existe</span>';
  const folderCard = h(`
    <form class="card" novalidate>
      <div class="card-header"><h3>Pasta do projeto</h3>${status}</div>
      <div class="card-body stack">
        <div class="field">
          <label>Caminho da pasta</label>
          <input class="input mono" name="folder_path" value="${esc(lead.folder_path)}" placeholder="${esc(folder.suggested || 'C:\\Users\\...\\Documentos\\Projetos\\Nicho\\AAAA-MM_nome-do-negocio')}">
          <span class="hint">${folder.error ? esc(folder.error)
            : !lead.folder_path && folder.suggested ? `"Criar pasta" cria <span class="mono">${esc(folder.suggested)}</span> (e a pasta do nicho, se faltar). Também é preenchida ao salvar um prompt pelo gerador.`
              : 'Se a pasta já existir, ela só é vinculada ao lead (nada é sobrescrito).'}</span>
        </div>
        <div class="row wrap">
          <button type="button" class="btn" data-open ${folder.exists ? '' : 'disabled'}>${icon('folder')} Abrir pasta</button>
          <button type="button" class="btn" data-vscode ${folder.exists ? '' : 'disabled'}>${icon('code')} Abrir no VS Code</button>
          ${(lead.folder_path && !folder.exists && !folder.error) || (!lead.folder_path && folder.suggested) ? `<button type="button" class="btn" data-create>${icon('folder')} Criar pasta</button>` : ''}
          ${!lead.folder_path ? `<a class="btn btn-ghost" href="#/prompts?lead=${lead.id}">Gerar prompt</a>` : ''}
        </div>
        <div class="field">
          <label>Cópia no Drive <span class="faint">(opcional: link ou caminho)</span></label>
          <div class="row">
            <input class="input mono grow" name="drive_path" value="${esc(lead.drive_path)}" placeholder="https://drive.google.com/... ou G:\\Meu Drive\\...">
            ${/^https?:\/\//i.test(lead.drive_path || '') ? `<a class="btn" href="${esc(lead.drive_path)}" target="_blank" rel="noopener">${icon('link')} Abrir</a>` : ''}
          </div>
          <div class="row wrap" style="gap:8px">
            ${lead.drive_saved_at
              ? `<span class="badge ok">Salvo no Drive em ${esc(fmtDate(lead.drive_saved_at))}</span><button type="button" class="btn btn-sm btn-ghost" data-drive-undo>Desfazer</button>`
              : '<button type="button" class="btn btn-sm" data-drive-saved>Já salvei no Drive</button>'}
          </div>
          <span class="hint">O CRM nunca apaga a pasta local. 30 dias após o fim do suporte, avisa que ela pode ser apagada, se já estiver no Drive.</span>
        </div>
        <div class="field">
          <label>Repositório <span class="faint">(opcional)</span></label>
          <div class="row">
            <input class="input grow" name="repo_url" value="${esc(lead.repo_url)}" placeholder="https://github.com/usuario/projeto">
            ${lead.repo_url ? `<a class="btn" href="${esc(externalUrl(lead.repo_url))}" target="_blank" rel="noopener">${icon('link')} Abrir</a>` : ''}
          </div>
        </div>
      </div>
      <div class="card-footer"><button type="submit" class="btn btn-primary">Salvar</button></div>
    </form>`);
  wrap.appendChild(folderCard);

  const act = (sel, url, okMsg) => folderCard.querySelector(sel)?.addEventListener('click', async () => {
    try { await api.post(url); if (okMsg) toast(okMsg); } catch (err) { toastError(err); }
  });
  act('[data-open]', `/leads/${lead.id}/folder/open`, 'Abrindo a pasta…');
  act('[data-vscode]', `/leads/${lead.id}/folder/vscode`, 'Abrindo no VS Code…');
  folderCard.querySelector('[data-create]')?.addEventListener('click', async () => {
    try {
      const r = await api.post(`/leads/${lead.id}/folder/create`);
      toast(r.existed ? 'A pasta já existia: só foi vinculada ao lead' : 'Pasta criada');
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  });
  folderCard.querySelector('[data-drive-saved]')?.addEventListener('click', async () => {
    if (await driveSavedDialog({ ...lead, drive_path: folderCard.elements.drive_path.value.trim() })) ctx.refreshAll();
  });
  folderCard.querySelector('[data-drive-undo]')?.addEventListener('click', async () => {
    try { await api.del(`/leads/${lead.id}/folder/drive-saved`); toast('Desfeito'); ctx.refreshAll(); } catch (err) { toastError(err); }
  });
  folderCard.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.patch(`/leads/${lead.id}`, {
        folder_path: folderCard.elements.folder_path.value.trim(),
        repo_url: folderCard.elements.repo_url.value.trim(),
        drive_path: folderCard.elements.drive_path.value.trim(),
      });
      toast('Projeto salvo');
      ctx.refreshAll();
    } catch (err) { toastError(err); }
  });

  // ---------- Miniatura ----------
  const thumbCard = h(`
    <div class="card">
      <div class="card-header"><h3>Miniatura da demo</h3><span class="small faint">aparece nas listas</span></div>
      <div class="card-body row wrap" style="gap:16px;align-items:flex-start">
        ${lead.thumbnail_path
          ? `<a href="${esc(lead.thumbnail_path)}" target="_blank" rel="noopener"><img class="thumb-lg" src="${esc(lead.thumbnail_path)}" alt="Miniatura de ${esc(lead.business_name)}"></a>`
          : '<div class="thumb-lg thumb-empty">Sem imagem</div>'}
        <div class="stack" style="gap:8px">
          <label class="btn">${icon('upload')} ${lead.thumbnail_path ? 'Trocar imagem' : 'Enviar imagem'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-file></label>
          ${lead.thumbnail_path ? `<button class="btn btn-ghost btn-danger" data-remove>${icon('trash')} Remover</button>` : ''}
          <span class="hint small faint">PNG, JPG, WEBP ou GIF até 5 MB. Dica: um print da demo.</span>
        </div>
      </div>
    </div>`);
  wrap.appendChild(thumbCard);
  thumbCard.querySelector('[data-file]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try { await api.post(`/leads/${lead.id}/thumbnail`, fd); toast('Miniatura salva'); ctx.refreshAll(); } catch (err) { toastError(err); }
  });
  thumbCard.querySelector('[data-remove]')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Remover miniatura', message: 'Remover a imagem deste lead?', confirmLabel: 'Remover', danger: true }))) return;
    await api.del(`/leads/${lead.id}/thumbnail`);
    toast('Miniatura removida');
    ctx.refreshAll();
  });

  // ---------- Aprendizados ----------
  const learn = h(`
    <form class="card" novalidate>
      <div class="card-header">
        <h3>Aprendizados</h3>
        ${lead.learnings_required ? '<span class="badge warn">Pendente</span>' : ''}
      </div>
      <div class="card-body">
        <textarea class="textarea" name="learnings" rows="6" placeholder="O que o cliente gostou, o que criticou, o que replicar nos próximos…">${esc(lead.learnings)}</textarea>
      </div>
      <div class="card-footer"><button type="submit" class="btn">Salvar aprendizados</button></div>
    </form>`);
  wrap.appendChild(learn);
  learn.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.patch(`/leads/${lead.id}`, { learnings: learn.elements.learnings.value });
      toast('Aprendizados salvos');
      await ctx.refreshAll();
    } catch (err) { toastError(err); }
  });
}
