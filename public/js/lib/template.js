// Motor de modelos de texto (mensagens; reaproveitável para outros usos, ex.: prompts).
//
// Sintaxe:
//   {variavel}                 -> valor da variável
//   {?variavel} ... {/variavel} -> trecho só aparece se a variável tiver valor
//   {!variavel} ... {/variavel} -> trecho só aparece se a variável estiver vazia
//   {{chave}}                  -> texto do bloco reutilizável com essa chave (prompts)
// Nomes de variáveis: letras minúsculas, números e _ (ex.: nome_negocio).
// Variável sem valor fora de um trecho condicional vira [variavel] e entra em "missing".

const NAME = '[a-z][a-z0-9_]*';
const VAR_RE = new RegExp(`\\{(${NAME})\\}`, 'g');
const COND_RE = new RegExp(`\\{([?!])(${NAME})\\}([\\s\\S]*?)\\{\\/\\2\\}`, 'g');

const BLOCK_RE = new RegExp(`\\{\\{(${NAME})\\}\\}`, 'g');

// Chaves de blocos usadas no texto ({{chave}}), sem expandir
export function extractBlockKeys(text) {
  return [...new Set([...String(text ?? '').matchAll(BLOCK_RE)].map((m) => m[1]))];
}

// Troca {{chave}} pelo texto do bloco (blocos podem usar outros blocos).
// blocks: { chave: texto }. Retorna { text, unknown: [chaves sem bloco] }.
export function expandBlocks(text, blocks = {}) {
  const unknown = new Set();
  let out = String(text ?? '');
  for (let depth = 0; depth < 5; depth++) {
    let changed = false;
    out = out.replace(BLOCK_RE, (_, key) => {
      if (!(key in blocks)) { unknown.add(key); return `[bloco ${key} não encontrado]`; }
      changed = true;
      return blocks[key];
    });
    if (!changed) break;
  }
  // Referências que sobraram (ciclo entre blocos)
  out = out.replace(BLOCK_RE, (_, key) => `[bloco ${key} em ciclo]`);
  return { text: out, unknown: [...unknown] };
}

const hasValue = (v) => v !== undefined && v !== null && String(v).trim() !== '';

// Lista as variáveis usadas no texto (inclusive dentro de condicionais), na ordem
export function extractVariables(text) {
  const names = new Set();
  const src = String(text ?? '');
  for (const m of src.matchAll(new RegExp(`\\{[?!]?(${NAME})\\}`, 'g'))) names.add(m[1]);
  return [...names];
}

// Problemas de sintaxe: condicionais sem fechamento / variáveis desconhecidas
export function lintTemplate(text, knownVariables = null) {
  const issues = [];
  const src = String(text ?? '');
  const opens = [...src.matchAll(new RegExp(`\\{[?!](${NAME})\\}`, 'g'))].map((m) => m[1]);
  const closes = [...src.matchAll(new RegExp(`\\{\\/(${NAME})\\}`, 'g'))].map((m) => m[1]);
  for (const name of new Set([...opens, ...closes])) {
    const o = opens.filter((x) => x === name).length;
    const c = closes.filter((x) => x === name).length;
    if (o !== c) issues.push(`Trecho condicional de {${name}} sem abertura ou fechamento correspondente.`);
  }
  if (knownVariables) {
    const unknown = extractVariables(src).filter((v) => !knownVariables.includes(v));
    if (unknown.length) issues.push(`Variáveis desconhecidas: ${unknown.map((v) => `{${v}}`).join(', ')}.`);
  }
  return issues;
}

// options.optional(name): variável opcional sem valor some (em vez de virar [nome])
export function renderTemplate(text, values = {}, { optional } = {}) {
  let out = String(text ?? '');

  // Condicionais (repete para permitir aninhamento de variáveis diferentes)
  for (let i = 0; i < 10; i++) {
    const next = out.replace(COND_RE, (_, op, name, inner) => {
      const show = op === '?' ? hasValue(values[name]) : !hasValue(values[name]);
      return show ? inner : '';
    });
    if (next === out) break;
    out = next;
  }

  const missing = new Set();
  out = out.replace(VAR_RE, (_, name) => {
    if (hasValue(values[name])) return String(values[name]);
    if (optional?.(name)) return '';
    missing.add(name);
    return `[${name}]`;
  });

  // Limpa linhas em branco duplicadas deixadas por trechos removidos
  out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: out, missing: [...missing] };
}
