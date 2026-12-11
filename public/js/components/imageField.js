// Campo de imagem: colar (Ctrl+V), arrastar e soltar ou escolher o arquivo.
// Mostra miniaturas com botão de remover. Os arquivos ficam no navegador até
// quem usa o campo enviá-los (ex.: o gerador de prompts, ao salvar no lead).
//
// imageField({ multiple, files, onChange, disabled, emptyText }) -> { el, destroy }
//  - files: array de File (o mesmo array é atualizado; onChange(files) a cada mudança)
//  - Ctrl+V vale para o campo que está com o foco ou sob o mouse.
import { esc, h } from '../util.js';
import { icon } from './icons.js';
import { toastError } from './toast.js';

const isImage = (f) => f && (f.type?.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(f.name || ''));

export function imageField({ multiple = false, files = [], onChange = () => {}, disabled = false, emptyText = '' } = {}) {
  const urls = new Map(); // File -> URL da miniatura
  const el = h(`
    <div class="image-field ${disabled ? 'disabled' : ''}" tabindex="${disabled ? -1 : 0}">
      <div class="image-thumbs" data-thumbs></div>
      <div class="image-drop" data-drop>
        ${icon('upload')}
        <span>${disabled ? esc(emptyText) : `Cole (Ctrl+V), arraste ${multiple ? 'as imagens' : 'a imagem'} aqui ou`}</span>
        ${disabled ? '' : `<label class="btn btn-sm">Escolher arquivo${multiple ? 's' : ''}<input type="file" accept="image/*" ${multiple ? 'multiple' : ''} hidden data-file></label>`}
      </div>
    </div>`);

  const thumbs = el.querySelector('[data-thumbs]');
  const urlOf = (f) => { if (!urls.has(f)) urls.set(f, URL.createObjectURL(f)); return urls.get(f); };

  function draw() {
    for (const [f, u] of urls) if (!files.includes(f)) { URL.revokeObjectURL(u); urls.delete(f); }
    thumbs.innerHTML = files.map((f, i) => `
      <div class="image-thumb" title="${esc(f.name || 'imagem colada')}">
        <img src="${urlOf(f)}" alt="">
        ${disabled ? '' : `<button type="button" class="btn btn-icon btn-sm image-remove" data-remove="${i}" title="Remover">${icon('x')}</button>`}
      </div>`).join('');
    thumbs.classList.toggle('hidden', !files.length);
    el.querySelector('[data-drop]').classList.toggle('hidden', !multiple && files.length > 0);
    thumbs.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      files.splice(Number(b.dataset.remove), 1);
      draw();
      onChange(files);
    }));
  }

  function add(list) {
    if (disabled) return;
    const imgs = [...list].filter(isImage);
    if (list.length && !imgs.length) { toastError('Envie arquivos de imagem (PNG, JPG, WEBP...).'); return; }
    if (!imgs.length) return;
    if (multiple) files.push(...imgs);
    else files.splice(0, files.length, imgs[0]);
    draw();
    onChange(files);
  }

  el.querySelector('[data-file]')?.addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
  el.addEventListener('dragover', (e) => { if (disabled) return; e.preventDefault(); el.classList.add('dragging'); });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('dragging'); });
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('dragging'); add(e.dataTransfer.files); });

  // Ctrl+V: só para o campo com foco ou sob o mouse (e nunca dentro de outro campo de texto)
  const onPaste = (e) => {
    if (!el.isConnected) { document.removeEventListener('paste', onPaste); return; }
    const active = document.activeElement;
    const focusedHere = el.contains(active);
    const typing = active && !focusedHere && (active.matches('input, textarea, select, [contenteditable]'));
    if (typing || !(focusedHere || el.matches(':hover'))) return;
    const pasted = [...(e.clipboardData?.files || [])];
    if (!pasted.length) return;
    e.preventDefault();
    add(pasted);
  };
  document.addEventListener('paste', onPaste);

  draw();
  return {
    el,
    destroy() { document.removeEventListener('paste', onPaste); for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); },
  };
}
