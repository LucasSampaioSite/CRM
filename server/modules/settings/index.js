// Configurações editáveis pela tela (tabela settings). Só chaves conhecidas.
const express = require('express');
const db = require('../../db/connection');
const config = require('../../config/app');
const { badRequest } = require('../../core/errors');

// chave -> { padrão, tamanho máximo }
const KNOWN = {
  projects_dir: { default: () => config.projectsDir, max: 500 },
};

function getAll() {
  const rows = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  return Object.fromEntries(Object.entries(KNOWN).map(([k, s]) => [k, rows[k] || s.default()]));
}

const router = express.Router();

router.get('/', (req, res) => res.json(getAll()));

router.patch('/', (req, res) => {
  const body = req.body || {};
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    for (const [k, v] of Object.entries(body)) {
      const spec = KNOWN[k];
      if (!spec) throw badRequest(`Configuração desconhecida: ${k}`);
      const value = String(v ?? '').trim();
      if (value.length > spec.max) throw badRequest(`Valor longo demais: ${k}`);
      upsert.run(k, value);
    }
  })();
  res.json(getAll());
});

module.exports = { name: 'settings', mount: '/api/settings', router, getAll };
