// Aplica, em ordem, os arquivos migrations/NNN_nome.sql ainda não aplicados.
// Nunca edite uma migração já aplicada: crie uma nova (ex.: 003_algo.sql).
const fs = require('fs');
const path = require('path');
const db = require('./connection');

function migrate() {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  )`);

  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').pluck().all());

  const pending = files.filter((f) => !applied.has(f));
  for (const file of pending) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    })();
    console.log(`[db] migração aplicada: ${file}`);
  }
  return pending.length;
}

module.exports = migrate;
