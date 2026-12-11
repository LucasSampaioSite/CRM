// Backup diário automático do banco.
// - Um arquivo por dia: crm-YYYY-MM-DD.db (backup manual no mesmo dia substitui o do dia)
// - Mantém os N mais recentes (BACKUP_KEEP, padrão 14)
// - Usa "VACUUM INTO": cópia consistente mesmo com o servidor em uso
// - Grava em .tmp e renomeia, para o OneDrive/Drive nunca sincronizar arquivo pela metade
const fs = require('fs');
const path = require('path');
const db = require('../../db/connection');
const config = require('../../config/app');
const { todayLocal, nowLocal } = require('../../core/dates');

const FILE_RE = /^crm-(\d{4}-\d{2}-\d{2})(-pre-migracao)?\.db$/;
let lastResult = null;
let timer = null;

function listBackups() {
  if (!fs.existsSync(config.backup.dir)) return [];
  return fs.readdirSync(config.backup.dir)
    .filter((f) => FILE_RE.test(f))
    .map((f) => {
      const stat = fs.statSync(path.join(config.backup.dir, f));
      return { file: f, size: stat.size, modified_at: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.file.localeCompare(a.file));
}

function writeBackup(fileName) {
  fs.mkdirSync(config.backup.dir, { recursive: true });
  const finalPath = path.join(config.backup.dir, fileName);
  const tmpPath = `${finalPath}.tmp`;
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  db.exec(`VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`);
  fs.renameSync(tmpPath, finalPath);
  return finalPath;
}

function rotate() {
  const daily = listBackups().filter((b) => !b.file.includes('pre-migracao'));
  const removed = [];
  for (const b of daily.slice(config.backup.keep)) {
    fs.unlinkSync(path.join(config.backup.dir, b.file));
    removed.push(b.file);
  }
  // Backups pré-migração: mantém só os 3 últimos
  const pre = listBackups().filter((b) => b.file.includes('pre-migracao'));
  for (const b of pre.slice(3)) fs.unlinkSync(path.join(config.backup.dir, b.file));
  return removed;
}

function runBackup(reason = 'manual') {
  try {
    const file = writeBackup(`crm-${todayLocal()}.db`);
    const removed = rotate();
    lastResult = { ok: true, at: nowLocal(), reason, file, removed };
    console.log(`[backup] ${reason}: ${file}`);
  } catch (err) {
    lastResult = { ok: false, at: nowLocal(), reason, error: err.message };
    console.error('[backup] falhou:', err.message);
  }
  return lastResult;
}

function hasTodayBackup() {
  return fs.existsSync(path.join(config.backup.dir, `crm-${todayLocal()}.db`));
}

function backupIfDue() {
  if (!hasTodayBackup()) runBackup('automático');
}

// Cópia de segurança antes de aplicar migrações novas em um banco já existente
function preMigrationBackup() {
  try {
    writeBackup(`crm-${todayLocal()}-pre-migracao.db`);
    rotate();
  } catch (err) {
    console.error('[backup] pré-migração falhou:', err.message);
  }
}

function startScheduler() {
  setTimeout(backupIfDue, 5000);
  timer = setInterval(backupIfDue, config.backup.checkIntervalMs);
  timer.unref();
}

function status() {
  return {
    dir: config.backup.dir,
    keep: config.backup.keep,
    last: lastResult,
    files: listBackups(),
  };
}

module.exports = { runBackup, backupIfDue, preMigrationBackup, startScheduler, status };
