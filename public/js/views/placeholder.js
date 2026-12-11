// Tela provisória para seções das próximas etapas.
import { esc } from '../util.js';
import { setTopbarActions } from '../shell.js';

export function placeholder(title, stage, description) {
  return {
    render(view) {
      setTopbarActions('');
      view.innerHTML = `
        <div class="page-header"><div><h1>${esc(title)}</h1></div></div>
        <div class="placeholder">
          <h3>Disponível na etapa ${stage}</h3>
          <p>${esc(description)}</p>
        </div>`;
    },
  };
}
