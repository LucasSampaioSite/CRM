// Ponto de entrada: aplica migrações, registra os módulos e sobe o servidor local.
// Uso: node server/index.js [--open]   (--open abre o navegador ao iniciar)
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('./config/app');
const { errorHandler } = require('./core/errors');
const { openInBrowser } = require('./lib/system');

const dbExisted = fs.existsSync(config.dbPath);
require('./db/connection');
const backup = require('./modules/backup/service');

// Backup de segurança antes de migrações novas em banco existente
if (dbExisted && hasPendingMigrations()) backup.preMigrationBackup();
require('./db/migrate')();

// Módulos ativos. Para adicionar um módulo: crie a pasta em modules/ e inclua aqui.
const modules = [
  require('./modules/meta'),
  require('./modules/niches'),
  require('./modules/leads'),
  require('./modules/timeline'),
  require('./modules/deals'),
  require('./modules/refusals'),
  require('./modules/demos'),
  require('./modules/messages'),
  require('./modules/prompts'),
  require('./modules/settings'),
  require('./modules/project'),
  require('./modules/work'),
  require('./modules/delivery'),
  require('./modules/postsale'),
  require('./modules/projects'),
  require('./modules/finance'),
  require('./modules/analytics'),
  require('./modules/alerts'),
  require('./modules/backup'),
];

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

for (const mod of modules) app.use(mod.mount, mod.router);
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// Arquivos estáticos (frontend, fontes e Chart.js locais, uploads)
const nm = path.join(config.root, 'node_modules');
app.use('/vendor/inter', express.static(path.join(nm, '@fontsource', 'inter', 'files')));
app.use('/vendor/chartjs', express.static(path.join(nm, 'chart.js', 'dist')));
app.use('/uploads', express.static(config.uploadsDir));
// no-cache: o navegador sempre confere se o arquivo mudou (evita JS antigo após atualizar)
app.use(express.static(path.join(config.root, 'public'), {
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
}));

app.use(errorHandler);

const url = `http://localhost:${config.port}`;
const shouldOpen = process.argv.includes('--open');

const server = app.listen(config.port, config.host, () => {
  console.log(`CRM rodando em ${url}`);
  console.log(`Banco: ${config.dbPath}`);
  console.log(`Backups: ${config.backup.dir}`);
  for (const mod of modules) mod.start?.();
  if (shouldOpen) openInBrowser(url);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // Já está rodando (ex.: atalho clicado duas vezes): só abre o navegador
    console.log(`A porta ${config.port} já está em uso; o CRM provavelmente já está aberto.`);
    if (shouldOpen) openInBrowser(url);
    setTimeout(() => process.exit(0), 1500);
  } else {
    console.error(err);
    process.exit(1);
  }
});

function hasPendingMigrations() {
  const db = require('./db/connection');
  const dir = path.join(__dirname, 'db', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f));
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  if (!exists) return files.length > 0;
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').pluck().all());
  return files.some((f) => !applied.has(f));
}
