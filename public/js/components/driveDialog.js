// "Já salvei no Drive": confirma a cópia da pasta do projeto no Drive, com campo
// opcional para o link/caminho. Registra na linha do tempo e dispensa o alerta
// "Pasta local pode ser apagada". Usado no painel de alertas e no Projeto.
// O CRM nunca apaga a pasta local: isso fica a cargo do usuário.
import { api } from '../api.js';
import { esc } from '../util.js';
import { openModal } from './modal.js';
import { toast } from './toast.js';

export function driveSavedDialog(lead) {
  return openModal({
    title: 'Já salvei no Drive',
    description: lead.business_name,
    size: 'sm',
    submitLabel: 'Confirmar',
    body: `
      <div class="field">
        <label for="drive-path">Link ou caminho da cópia no Drive <span class="faint">(opcional)</span></label>
        <input class="input mono" id="drive-path" name="drive_path" value="${esc(lead.drive_path)}" placeholder="https://drive.google.com/... ou G:\\Meu Drive\\...">
        <span class="hint">O CRM não apaga nada: a pasta local ${lead.folder_path ? `(<span class="mono">${esc(lead.folder_path)}</span>) ` : ''}continua onde está. Apague-a você mesmo, se quiser.</span>
      </div>`,
    onSubmit: async (form) => {
      const updated = await api.post(`/leads/${lead.id}/folder/drive-saved`, { drive_path: form.elements.drive_path.value.trim() });
      toast('Marcado como salvo no Drive');
      return updated;
    },
  }).done;
}
