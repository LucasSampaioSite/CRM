// Célula de lista com miniatura da demo + nome (e nicho/cidade)
import { esc } from '../util.js';

export function thumbCell(l) {
  const sub = [l.niche_name, l.city].filter(Boolean).map(esc).join(' · ');
  return `
    <div class="thumb-cell">
      ${l.thumbnail_path ? `<img class="thumb-sm" src="${esc(l.thumbnail_path)}" alt="" loading="lazy">` : '<span class="thumb-sm thumb-empty"></span>'}
      <div style="min-width:0">
        <div class="cell-title">${esc(l.business_name)}${l.archived ? ' <span class="badge">Arquivado</span>' : ''}</div>
        ${sub ? `<div class="cell-sub">${sub}</div>` : ''}
      </div>
    </div>`;
}
