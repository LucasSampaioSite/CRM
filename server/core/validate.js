// Validação mínima e declarativa de payloads.
// spec: { campo: { type, required, values, max, nullable } }
//   type: 'string' | 'text' | 'int' | 'bool' | 'enum' | 'date' | 'datetime'
// Retorna só os campos presentes no body (para PATCH) ou todos (partial=false).
const { badRequest } = require('./errors');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function coerce(name, rule, raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') {
    if (rule.required) throw badRequest(`Campo obrigatório: ${rule.label || name}`);
    return rule.type === 'bool' ? 0 : null;
  }
  switch (rule.type) {
    case 'string':
    case 'text': {
      const v = String(raw).trim();
      if (!v && rule.required) throw badRequest(`Campo obrigatório: ${rule.label || name}`);
      const max = rule.max || (rule.type === 'string' ? 300 : 20000);
      if (v.length > max) throw badRequest(`${rule.label || name}: máximo de ${max} caracteres`);
      return v || null;
    }
    case 'int': {
      const v = Number(raw);
      if (!Number.isInteger(v)) throw badRequest(`${rule.label || name}: número inteiro inválido`);
      if (rule.min !== undefined && v < rule.min) throw badRequest(`${rule.label || name}: mínimo ${rule.min}`);
      return v;
    }
    case 'bool':
      return raw === true || raw === 1 || raw === '1' || raw === 'true' ? 1 : 0;
    case 'enum': {
      const v = String(raw);
      if (!rule.values.includes(v)) throw badRequest(`${rule.label || name}: valor inválido`);
      return v;
    }
    case 'date': {
      const v = String(raw).slice(0, 10);
      if (!DATE_RE.test(v)) throw badRequest(`${rule.label || name}: data inválida`);
      return v;
    }
    case 'datetime': {
      let v = String(raw).slice(0, 19);
      if (!DATETIME_RE.test(v)) throw badRequest(`${rule.label || name}: data/hora inválida`);
      if (v.length === 16) v += ':00';
      return v;
    }
    default:
      throw new Error(`Tipo de validação desconhecido: ${rule.type}`);
  }
}

function validate(body, spec, { partial = false } = {}) {
  const out = {};
  const src = body || {};
  for (const [name, rule] of Object.entries(spec)) {
    if (!(name in src)) {
      if (!partial && rule.required) throw badRequest(`Campo obrigatório: ${rule.label || name}`);
      continue;
    }
    out[name] = coerce(name, rule, src[name]);
  }
  return out;
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw badRequest('ID inválido');
  return id;
}

module.exports = { validate, parseId };
