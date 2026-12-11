// Configuração técnica da aplicação (caminhos, porta, padrões numéricos).
// Vocabulário do negócio (status, origens, motivos...) fica em domain.js.
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..', '..');

// Carrega .env sem dependências externas (Node >= 20.12)
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const resolveFromRoot = (p, fallback) => {
  const value = (p || '').trim() || fallback;
  return path.isAbsolute(value) ? value : path.join(ROOT, value);
};

const config = {
  // Incrementar a cada mudança de API; o frontend compara com o seu próprio
  // número (public/js/app.js) e avisa se servidor e telas estiverem desencontrados.
  apiVersion: 14,
  root: ROOT,
  host: '127.0.0.1',
  port: Number(process.env.PORT) || 3210,
  dbPath: resolveFromRoot(process.env.DB_PATH, 'data/crm.db'),
  // Imagens enviadas (miniaturas) ficam ao lado do banco: data/uploads
  get uploadsDir() { return path.join(path.dirname(this.dbPath), 'uploads'); },
  // Pasta base dos projetos (padrão; pode ser trocada em Configurações):
  // PROJECTS_DIR ou [Documentos do usuário]\Projetos. Calculada só quando usada.
  get projectsDir() {
    const env = (process.env.PROJECTS_DIR || '').trim();
    if (env) return resolveFromRoot(env);
    return require('path').join(require('../lib/system').documentsDir(), 'Projetos');
  },
  backup: {
    dir: resolveFromRoot(process.env.BACKUP_DIR, 'data/backups'),
    keep: Number(process.env.BACKUP_KEEP) || 14,
    checkIntervalMs: 60 * 60 * 1000, // verifica a cada hora se o backup do dia já foi feito
  },
  // Padrões de negócio que podem virar configuração editável depois
  defaults: {
    demoValidityDays: 7,
    supportDays: 30,
    resendAfterDays: 3,
    recontactSuggestMonths: 3,
    upsellAfterMonths: 3,
  },
  phase2: {
    enabled: false,
    googlePlacesKey: process.env.GOOGLE_PLACES_KEY || '',
    anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  },
};

module.exports = config;
