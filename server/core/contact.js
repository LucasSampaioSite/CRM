// Normalização e validação de dados de contato (telefone, e-mail, Instagram).
const { badRequest } = require('./errors');

// Aceita "(19) 99999-1234", "+55 19 99999 1234", "019999991234"...
// Retorna só os dígitos com DDD (10 = fixo, 11 = celular) ou null se vazio.
function normalizePhone(raw, label = 'WhatsApp') {
  if (raw === undefined) return undefined;
  let d = String(raw ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);  // código do país
  d = d.replace(/^0+/, '');                                // 0 de operadora/DDD antigo
  if (d.length < 10 || d.length > 11) {
    throw badRequest(`${label}: informe DDD + número (10 ou 11 dígitos). Recebido: ${d.length} dígito(s).`);
  }
  return d;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(raw) {
  if (raw === undefined) return undefined;
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return null;
  if (!EMAIL_RE.test(v)) throw badRequest('E-mail: formato inválido');
  return v;
}

function normalizeInstagram(raw) {
  if (raw === undefined) return undefined;
  const v = String(raw ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[/?].*$/, '')
    .trim();
  return v || null;
}

module.exports = { normalizePhone, normalizeEmail, normalizeInstagram };
