// Padrão das pastas dos projetos: [pasta base]\[Nicho]\[AAAA-MM]_[nome-do-negocio]
// Nomes sem acentos, sem espaços e sem caracteres especiais (viram hífen).
// O nicho mantém maiúsculas/minúsculas (ex.: "Salao-de-Beleza"); o nome do negócio
// fica em minúsculas (ex.: "2026-12_padaria-sol").
// MESMA REGRA no navegador: public/js/components/promptLib.js (projectFolder). Mude os dois juntos.
const path = require('path');

const clean = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const nicheFolderName = (niche) => clean(niche) || 'Sem-nicho';
const projectFolderName = (name, date = new Date()) => {
  const ym = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  return `${ym}_${clean(name).toLowerCase() || 'sem-nome'}`;
};

function projectFolderPath(base, { niche, name }, date = new Date()) {
  return path.join(base, nicheFolderName(niche), projectFolderName(name, date));
}

module.exports = { clean, nicheFolderName, projectFolderName, projectFolderPath };
