const db = require('../../db/connection');
const { nowLocal } = require('../../core/dates');

function insert({ lead_id, type, from_status = null, to_status = null, occurred_at, meta = null }) {
  const info = db.prepare(`
    INSERT INTO lead_events (lead_id, type, from_status, to_status, occurred_at, created_at, meta_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(lead_id, type, from_status, to_status, occurred_at || nowLocal(), nowLocal(), meta ? JSON.stringify(meta) : null);
  return get(info.lastInsertRowid);
}

function get(id) {
  return hydrate(db.prepare('SELECT * FROM lead_events WHERE id = ?').get(id));
}

function listByLead(leadId) {
  return db.prepare(`
    SELECT * FROM lead_events WHERE lead_id = ? ORDER BY occurred_at ASC, id ASC
  `).all(leadId).map(hydrate);
}

function update(id, fields) {
  const sets = [];
  const params = [];
  if (fields.occurred_at !== undefined) { sets.push('occurred_at = ?'); params.push(fields.occurred_at); }
  if (fields.meta !== undefined) { sets.push('meta_json = ?'); params.push(fields.meta ? JSON.stringify(fields.meta) : null); }
  if (!sets.length) return get(id);
  db.prepare(`UPDATE lead_events SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
  return get(id);
}

function remove(id) {
  return db.prepare('DELETE FROM lead_events WHERE id = ?').run(id).changes;
}

function hydrate(row) {
  if (!row) return row;
  const { meta_json, ...rest } = row;
  return { ...rest, meta: meta_json ? JSON.parse(meta_json) : null };
}

module.exports = { insert, get, listByLead, update, remove };
