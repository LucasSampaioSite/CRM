// Lista editável de nichos/categorias.
const express = require('express');
const db = require('../../db/connection');
const { validate, parseId } = require('../../core/validate');
const { notFound, conflict } = require('../../core/errors');
const { nowLocal } = require('../../core/dates');

const router = express.Router();

const listAll = () => db.prepare(`
  SELECT n.*, (SELECT COUNT(*) FROM leads l WHERE l.niche_id = n.id) AS lead_count
  FROM niches n ORDER BY n.sort_order, n.name COLLATE NOCASE
`).all();

const get = (id) => db.prepare('SELECT * FROM niches WHERE id = ?').get(id);

function assertUniqueName(name, exceptId = 0) {
  const dup = db.prepare('SELECT id FROM niches WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, exceptId);
  if (dup) throw conflict('Já existe um nicho com esse nome');
}

router.get('/', (req, res) => res.json(listAll()));

router.post('/', (req, res) => {
  const { name } = validate(req.body, { name: { type: 'string', required: true, max: 80, label: 'Nome' } });
  assertUniqueName(name);
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) FROM niches').pluck().get();
  const info = db.prepare('INSERT INTO niches (name, sort_order, created_at) VALUES (?, ?, ?)').run(name, max + 1, nowLocal());
  res.status(201).json(get(info.lastInsertRowid));
});

router.patch('/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!get(id)) throw notFound('Nicho não encontrado');
  const data = validate(req.body, {
    name: { type: 'string', required: true, max: 80, label: 'Nome' },
    active: { type: 'bool' },
    sort_order: { type: 'int' },
  }, { partial: true });
  if (data.name) assertUniqueName(data.name, id);
  const cols = Object.keys(data);
  if (cols.length) {
    db.prepare(`UPDATE niches SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => data[c]), id);
  }
  res.json(get(id));
});

// Reordenar: body { ids: [3, 1, 2, ...] }
router.put('/order', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  const stmt = db.prepare('UPDATE niches SET sort_order = ? WHERE id = ?');
  db.transaction(() => ids.forEach((id, i) => stmt.run(i + 1, id)))();
  res.json(listAll());
});

router.delete('/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!get(id)) throw notFound('Nicho não encontrado');
  const used = db.prepare('SELECT COUNT(*) FROM leads WHERE niche_id = ?').pluck().get(id);
  if (used) throw conflict(`Nicho usado em ${used} lead(s). Desative-o em vez de excluir.`);
  db.prepare('DELETE FROM niches WHERE id = ?').run(id);
  res.status(204).end();
});

module.exports = { name: 'niches', mount: '/api/niches', router };
