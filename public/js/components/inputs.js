// Comportamentos de campos: máscara de telefone e erro inline.
import { maskPhone, phoneDigits, phoneError } from '../util.js';

// Mostra/limpa mensagem de erro abaixo do campo (.field)
export function setFieldError(input, message) {
  const field = input.closest('.field');
  if (!field) return;
  let el = field.querySelector('.field-error');
  if (message) {
    if (!el) {
      el = document.createElement('div');
      el.className = 'field-error';
      field.appendChild(el);
    }
    el.textContent = message;
    field.classList.add('invalid');
  } else {
    el?.remove();
    field.classList.remove('invalid');
  }
}

// Valida um campo e retorna true se ok
export function checkField(input, validator) {
  const msg = validator(input.value);
  setFieldError(input, msg);
  return !msg;
}

// Máscara de telefone enquanto digita, preservando a posição do cursor.
// Ao apagar, não reformata (evita "travar" em parênteses/traço); reformata ao sair do campo.
export function attachPhoneMask(input) {
  input.addEventListener('input', (e) => {
    if (e.inputType?.startsWith('delete')) return;
    const caret = input.selectionStart ?? input.value.length;
    const digitsBefore = phoneDigits(input.value.slice(0, caret)).length;
    const pasted = e.inputType === 'insertFromPaste';
    input.value = maskPhone(input.value);
    if (!pasted && document.activeElement === input) {
      let pos = 0;
      let seen = 0;
      while (pos < input.value.length && seen < digitsBefore) {
        if (/\d/.test(input.value[pos])) seen++;
        pos++;
      }
      input.setSelectionRange(pos, pos);
    }
    // Erro imediato se passou de 11 dígitos; os demais erros aparecem ao sair do campo
    if (phoneDigits(input.value).length > 11 || input.closest('.field')?.classList.contains('invalid')) {
      checkField(input, phoneError);
    }
  });
  input.addEventListener('blur', () => {
    input.value = maskPhone(input.value);
    checkField(input, phoneError);
  });
}
