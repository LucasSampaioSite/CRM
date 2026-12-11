// Configurações: nichos, backup, gerador de prompts, checklist padrão e aparência.
import { api } from '../api.js';
import { esc, h, fmtDateTime } from '../util.js';
import { reloadNiches, toggleTheme } from '../state.js';
import { icon } from '../components/icons.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast, toastError } from '../components/toast.js';
import { setTopbarActions } from '../shell.js';

export async function render(view) {
  setTopbarActions('');
  view.innerHTML = `
    <div class="page-header"><div><h1>Configurações</h1><div class="subtitle">Listas editáveis, backup e aparência</div></div></div>
    <div class="grid grid-2" style="align-items:start">
      <div class="card">
        <div class="card-header">
          <h3>Nichos / categorias</h3>
          <button class="btn btn-sm" data-add-niche>${icon('plus')} Adicionar</button>
        </div>
        <ul class="list" data-niches></ul>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-header">
            <h3>Backup</h3>
            <button class="btn btn-sm" data-backup>Fazer backup agora</button>
          </div>
          <div class="card-body" data-backup-body><span class="muted small">Carregando…</span></div>
        </div>
        <div class="card">
          <div class="card-header"><h3>Gerador de prompts</h3></div>
          <form class="card-body stack" data-prompt-settings>
            <div class="field">
              <label for="s-projects-dir">Pasta base dos projetos</label>
              <div class="row">
                <input class="input mono grow" id="s-projects-dir" name="projects_dir" placeholder="C:\\Users\\...\\Documentos\\Projetos">
                <button class="btn btn-sm" type="submit">Salvar</button>
              </div>
              <span class="hint">Cada projeto fica em <span class="mono">[pasta base]\\[Nicho]\\[AAAA-MM]_[nome-do-negocio]</span> (sem acentos, espaços ou caracteres especiais). A pasta do nicho é criada quando falta; uma pasta que já existe nunca é sobrescrita. Deixe vazio para usar <span class="mono">Documentos\\Projetos</span>.</span>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><h3>Checklist de entrega padrão</h3></div>
          <form class="card-body stack" data-checklist-tpl>
            <textarea class="textarea" name="items" rows="8"></textarea>
            <div class="row between">
              <span class="hint">Um item por linha. Vale para os próximos fechamentos; cada projeto pode ter itens a mais.</span>
              <button class="btn btn-sm" type="submit">Salvar</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><h3>Aparência</h3></div>
          <div class="card-body row between">
            <span class="muted">Tema claro / escuro</span>
            <button class="btn btn-sm" data-theme>Alternar tema</button>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3>CRM</h3></div>
          <div class="card-body row between">
            <span class="muted small">O CRM roda em segundo plano. Para abrir de novo, use o atalho <b>CRM de Leads</b> na área de trabalho.</span>
            <button class="btn btn-sm btn-danger" data-shutdown>Desligar o CRM</button>
          </div>
        </div>
      </div>
    </div>`;

  view.querySelector('[data-theme]').addEventListener('click', toggleTheme);
  view.querySelector('[data-shutdown]').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Desligar o CRM?', message: 'O CRM vai parar de funcionar até você abrir de novo pelo atalho "CRM de Leads".', confirmLabel: 'Desligar', danger: true });
    if (!ok) return;
    try {
      await fetch('/api/meta/shutdown', { method: 'POST', headers: { 'X-CRM': '1' } });
      document.getElementById('view').innerHTML = '<div class="empty"><h3>CRM desligado</h3><p>Pode fechar esta aba. Para abrir de novo, use o atalho <b>CRM de Leads</b> na área de trabalho.</p></div>';
    } catch (err) { toastError(err); }
  });
  view.querySelector('[data-add-niche]').addEventListener('click', () => nicheDialog().then((ok) => ok && loadNiches()));
  view.querySelector('[data-backup]').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const res = await api.post('/backup/run');
      toast(res.result.ok ? 'Backup concluído' : `Falha no backup: ${res.result.error}`);
      renderBackup(res);
    } catch (err) { toastError(err); } finally { e.target.disabled = false; }
  });

  async function loadNiches() {
    const niches = await reloadNiches();
    const list = view.querySelector('[data-niches]');
    list.innerHTML = niches.map((n, i) => `
      <li class="list-item ${n.active ? '' : 'inactive'}" data-id="${n.id}">
        <span class="list-title grow">${esc(n.name)}</span>
        <span class="small faint">${n.lead_count} ${n.lead_count === 1 ? 'lead' : 'leads'}</span>
        <button class="btn btn-ghost btn-icon btn-sm" data-move="-1" title="Subir" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button class="btn btn-ghost btn-icon btn-sm" data-move="1" title="Descer" ${i === niches.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button class="btn btn-ghost btn-sm" data-toggle>${n.active ? 'Desativar' : 'Ativar'}</button>
        <button class="btn btn-ghost btn-icon btn-sm" data-rename title="Renomear">${icon('edit')}</button>
        <button class="btn btn-ghost btn-icon btn-sm" data-del title="Excluir">${icon('trash')}</button>
      </li>`).join('') || '<li class="empty small">Nenhum nicho.</li>';

    const byId = (el) => niches.find((n) => n.id === Number(el.closest('[data-id]').dataset.id));

    list.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', async () => {
      const n = byId(b);
      const ids = niches.map((x) => x.id);
      const i = ids.indexOf(n.id);
      const j = i + Number(b.dataset.move);
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await api.put('/niches/order', { ids });
      loadNiches();
    }));
    list.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
      const n = byId(b);
      await api.patch(`/niches/${n.id}`, { active: !n.active });
      loadNiches();
    }));
    list.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', () => {
      nicheDialog(byId(b)).then((ok) => ok && loadNiches());
    }));
    list.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const n = byId(b);
      if (!(await confirmDialog({ title: 'Excluir nicho', message: `Excluir "${n.name}"?`, confirmLabel: 'Excluir', danger: true }))) return;
      try { await api.del(`/niches/${n.id}`); toast('Nicho excluído'); loadNiches(); } catch (err) { toastError(err); }
    }));
  }

  function renderBackup(status) {
    const body = view.querySelector('[data-backup-body]');
    const last = status.files[0];
    body.innerHTML = `
      <dl class="kv" style="margin-bottom:12px">
        <dt>Pasta de destino</dt><dd class="mono">${esc(status.dir)}</dd>
        <dt>Mantém</dt><dd>últimos ${status.keep} dias</dd>
        <dt>Backup mais recente</dt><dd>${last ? esc(last.file) : '<span class="faint">nenhum ainda</span>'}</dd>
        ${status.last && !status.last.ok ? `<dt>Último erro</dt><dd><span class="badge danger">${esc(status.last.error)}</span></dd>` : ''}
      </dl>
      <p class="small muted" style="margin:0">Backup automático uma vez por dia enquanto o CRM estiver aberto. Para mudar a pasta (ex.: OneDrive/Google Drive), defina <span class="mono">BACKUP_DIR</span> no arquivo <span class="mono">.env</span> e reinicie.</p>
      ${status.files.length ? `<div class="divider"></div><div class="small muted">${status.files.map((f) => `${esc(f.file)} · ${(f.size / 1024).toFixed(0)} KB`).join('<br>')}</div>` : ''}`;
  }

  const promptForm = view.querySelector('[data-prompt-settings]');
  promptForm.elements.projects_dir.value = (await api.get('/settings')).projects_dir || '';
  promptForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api.patch('/settings', { projects_dir: promptForm.elements.projects_dir.value }); toast('Pasta base salva'); } catch (err) { toastError(err); }
  });

  const clForm = view.querySelector('[data-checklist-tpl]');
  clForm.elements.items.value = (await api.get('/checklist-template')).map((i) => i.label).join('\n');
  clForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const saved = await api.put('/checklist-template', { items: clForm.elements.items.value.split('\n') });
      clForm.elements.items.value = saved.map((i) => i.label).join('\n');
      toast('Checklist padrão salvo');
    } catch (err) { toastError(err); }
  });

  await loadNiches();
  renderBackup(await api.get('/backup'));
}

function nicheDialog(niche) {
  return openModal({
    title: niche ? 'Renomear nicho' : 'Novo nicho',
    body: h(`<div class="field"><label>Nome</label><input class="input" name="name" maxlength="80" value="${esc(niche?.name)}"></div>`),
    size: 'sm',
    onSubmit: async (form) => {
      const name = form.elements.name.value.trim();
      if (!name) throw new Error('Informe o nome');
      if (niche) await api.patch(`/niches/${niche.id}`, { name });
      else await api.post('/niches', { name });
      toast('Nicho salvo');
      return true;
    },
  }).done;
}
