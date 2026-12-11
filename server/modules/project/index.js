// Projeto do lead: pasta local (abrir no Explorador / VS Code, criar), miniatura da demo
// e cópia no Drive ("Já salvei no Drive", que dispensa o alerta de pasta local).
// Pasta padrão: [pasta base]\[Nicho]\[AAAA-MM]_[nome-do-negocio] (core/projectFolder.js).
// A pasta local NUNCA é apagada pelo CRM.
// Caminho e repositório são campos do lead (PATCH /leads/:id); aqui ficam as ações.
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const config = require('../../config/app');
const leadsRepo = require('../leads/repository');
const leadsService = require('../leads/service');
const system = require('../../lib/system');
const settings = require('../settings');
const events = require('../timeline/repository');
const db = require('../../db/connection');
const { nowLocal } = require('../../core/dates');
const { validate } = require('../../core/validate');
const { projectFolderPath } = require('../../core/projectFolder');
const { parseId } = require('../../core/validate');
const { badRequest, notFound } = require('../../core/errors');

const thumbsDir = path.join(config.uploadsDir, 'thumbs');
const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { fs.mkdirSync(thumbsDir, { recursive: true }); cb(null, thumbsDir); },
    filename: (req, file, cb) => cb(null, `lead-${req.params.id}-${Date.now()}${IMAGE_TYPES[file.mimetype]}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(IMAGE_TYPES[file.mimetype] ? null : badRequest('Envie uma imagem PNG, JPG, WEBP ou GIF.'), !!IMAGE_TYPES[file.mimetype]),
});

function leadOr404(id) {
  const lead = leadsRepo.get(id);
  if (!lead) throw notFound('Lead não encontrado');
  return lead;
}

// Caminho da pasta do lead, validado (absoluto)
function folderOf(lead) {
  const p = (lead.folder_path || '').trim();
  if (!p) throw badRequest('Informe o caminho da pasta do projeto.');
  if (!path.isAbsolute(p)) throw badRequest('Use o caminho completo da pasta (ex.: C:\Users\...\Projetos\...). Defina a pasta base em Configurações.');
  return path.resolve(p);
}

// Pasta padrão do lead a partir da pasta base (Configurações)
function standardFolder(lead) {
  const base = String(settings.getAll().projects_dir || '').trim();
  if (!path.isAbsolute(base)) throw badRequest('A pasta base dos projetos precisa ser um caminho completo. Ajuste em Configurações.');
  return projectFolderPath(base, { niche: lead.niche_name, name: lead.business_name });
}

// Remove arquivo de miniatura antigo (só dentro da pasta de miniaturas)
function removeThumbFile(publicPath) {
  if (!publicPath) return;
  const file = path.resolve(config.uploadsDir, publicPath.replace(/^\/uploads\//, ''));
  if (file.startsWith(thumbsDir + path.sep) && fs.existsSync(file)) fs.unlinkSync(file);
}

leadsService.onRemove((lead) => { try { removeThumbFile(lead.thumbnail_path); } catch (err) { console.error('[projeto] miniatura:', err.message); } });

const router = express.Router();

router.get('/leads/:id/folder', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  if (!lead.folder_path) {
    let suggested = null;
    try { suggested = standardFolder(lead); } catch { /* pasta base inválida */ }
    return res.json({ path: null, exists: false, suggested });
  }
  let dir;
  try { dir = folderOf(lead); } catch (err) { return res.json({ path: lead.folder_path, exists: false, error: err.message }); }
  res.json({ path: dir, exists: fs.existsSync(dir) && fs.statSync(dir).isDirectory(), vscode: !!system.findVSCode() });
});

// Cria a pasta do lead (a já informada ou, se não houver, a do padrão) e cria a do
// nicho se faltar. Se a pasta já existir, não mexe nela: só vincula ao lead.
router.post('/leads/:id/folder/create', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  const dir = lead.folder_path ? folderOf(lead) : standardFolder(lead);
  const existed = fs.existsSync(dir);
  if (existed && !fs.statSync(dir).isDirectory()) throw badRequest(`Já existe um arquivo (não uma pasta) em ${dir}.`);
  if (!existed) fs.mkdirSync(dir, { recursive: true });
  if (lead.folder_path !== dir) leadsRepo.update(lead.id, { folder_path: dir });
  res.json({ path: dir, exists: true, existed });
});

// ---------- Imagens do gerador de prompts: [pasta do projeto]\fotos ----------
// Logo: fotos/logo.[extensão original]. Se já houver um logo diferente, o antigo é
// renomeado para logo-anterior-NN.[ext] (nada é apagado).
// Fotos: fotos/foto-01.[ext], foto-02... continuando do próximo número livre
// (nunca sobrescreve).
const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/bmp': '.bmp', 'image/avif': '.avif' };
const ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif']);
const imagesUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 41 },
  fileFilter: (req, file, cb) => {
    const ok = !!IMAGE_EXT[file.mimetype] || ALLOWED_EXT.has(path.extname(file.originalname || '').toLowerCase());
    cb(ok ? null : badRequest(`"${file.originalname}" não é uma imagem (PNG, JPG, WEBP, GIF, SVG...).`), ok);
  },
}).fields([{ name: 'logo', maxCount: 1 }, { name: 'fotos', maxCount: 40 }]);

// Extensão original do arquivo (ou pelo tipo, para imagens coladas sem nome)
function extOf(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  return ALLOWED_EXT.has(ext) ? ext : (IMAGE_EXT[file.mimetype] || '.png');
}

const isFoto = (name) => /^foto-(\d+)\.[a-z0-9]+$/i.test(name);
const logoFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^logo\.[a-z0-9]+$/i.test(f)) : []);

// Situação da pasta fotos/: logo atual (mais recente) e quantidade de fotos
function imagesInfo(projectDir) {
  const dir = path.join(projectDir, 'fotos');
  if (!fs.existsSync(dir)) return { folder: projectDir, logo: null, fotos_count: 0 };
  const logos = logoFiles(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  return { folder: projectDir, logo: logos[0] ? `fotos/${logos[0].f}` : null, fotos_count: fs.readdirSync(dir).filter(isFoto).length };
}

// Pasta do projeto para gravar imagens: a do lead; senão a informada (absoluta); senão a padrão
function imagesFolder(lead, provided) {
  if (lead.folder_path) return folderOf(lead);
  const p = String(provided || '').trim();
  return p && path.isAbsolute(p) ? path.resolve(p) : standardFolder(lead);
}

function nextFree(dir, prefix, ext, start = 1) {
  for (let n = start; ; n++) {
    const name = `${prefix}${String(n).padStart(2, '0')}${ext}`;
    if (!fs.existsSync(path.join(dir, name))) return { name, n };
  }
}

function saveImages(projectDir, { logo, fotos = [] }) {
  const dir = path.join(projectDir, 'fotos');
  fs.mkdirSync(dir, { recursive: true });
  const saved = { logo: null, fotos: [], renamed: [] };
  if (logo) {
    const name = `logo${extOf(logo)}`;
    for (const old of logoFiles(dir)) {
      const oldPath = path.join(dir, old);
      if (old.toLowerCase() === name && fs.readFileSync(oldPath).equals(logo.buffer)) continue; // mesmo arquivo
      const keep = nextFree(dir, 'logo-anterior-', path.extname(old));
      fs.renameSync(oldPath, path.join(dir, keep.name));
      saved.renamed.push(`fotos/${keep.name}`);
    }
    fs.writeFileSync(path.join(dir, name), logo.buffer);
    saved.logo = `fotos/${name}`;
  }
  // Fotos: a partir do maior número já usado + 1
  const used = fs.readdirSync(dir).filter(isFoto).map((f) => Number(f.match(/^foto-(\d+)/i)[1]));
  let n = (used.length ? Math.max(...used) : 0) + 1;
  for (const f of fotos) {
    const slot = nextFree(dir, 'foto-', extOf(f), n);
    fs.writeFileSync(path.join(dir, slot.name), f.buffer, { flag: 'wx' }); // wx: falha se existir
    saved.fotos.push(`fotos/${slot.name}`);
    n = slot.n + 1;
  }
  return saved;
}

router.get('/leads/:id/folder/images', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  if (!lead.folder_path) return res.json({ folder: null, logo: null, fotos_count: 0 });
  let dir;
  try { dir = folderOf(lead); } catch (err) { return res.json({ folder: lead.folder_path, logo: null, fotos_count: 0, error: err.message }); }
  res.json(imagesInfo(dir));
});

// Grava logo e/ou fotos (multipart: logo, fotos[], folder_path). Cria a pasta do
// projeto e fotos/ se faltarem e vincula a pasta ao lead, se ele ainda não tiver.
router.post('/leads/:id/folder/images', (req, res, next) => {
  const lead = leadOr404(parseId(req.params.id));
  imagesUpload(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(badRequest('Imagem grande demais (máximo 20 MB por arquivo).'));
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return next(badRequest('Envie no máximo 1 logo e 40 fotos por vez.'));
      return next(err);
    }
    try {
      const logo = req.files?.logo?.[0];
      const fotos = req.files?.fotos || [];
      if (!logo && !fotos.length) throw badRequest('Nenhuma imagem enviada.');
      const dir = imagesFolder(lead, req.body?.folder_path);
      if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory()) throw badRequest(`Já existe um arquivo (não uma pasta) em ${dir}.`);
      const saved = saveImages(dir, { logo, fotos });
      if (!lead.folder_path) leadsRepo.update(lead.id, { folder_path: dir });
      res.json({ ...imagesInfo(dir), saved });
    } catch (e) { next(e); }
  });
});

// "Já salvei no Drive": registra a data (e o link/caminho, se informado) e um evento
router.post('/leads/:id/folder/drive-saved', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  const d = validate(req.body, { drive_path: { type: 'string', max: 500, label: 'Cópia no Drive' } });
  const drivePath = d.drive_path !== undefined ? d.drive_path : lead.drive_path;
  const now = nowLocal();
  db.transaction(() => {
    leadsRepo.update(lead.id, { drive_saved_at: now, drive_path: drivePath ?? null });
    events.insert({ lead_id: lead.id, type: 'folder_saved_drive', occurred_at: now, meta: { drive_path: drivePath || null, folder_path: lead.folder_path || null } });
  })();
  res.json(leadsRepo.get(lead.id));
});

// Desfaz o "Já salvei no Drive" (o alerta volta a aparecer, se for o caso)
router.delete('/leads/:id/folder/drive-saved', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  db.transaction(() => {
    leadsRepo.update(lead.id, { drive_saved_at: null });
    db.prepare(`DELETE FROM lead_events WHERE id = (
      SELECT id FROM lead_events WHERE lead_id = ? AND type = 'folder_saved_drive' ORDER BY occurred_at DESC, id DESC LIMIT 1)`).run(lead.id);
  })();
  res.json(leadsRepo.get(lead.id));
});

router.post('/leads/:id/folder/open', (req, res) => {
  const dir = folderOf(leadOr404(parseId(req.params.id)));
  if (!fs.existsSync(dir)) throw notFound('A pasta ainda não existe. Use "Criar pasta".');
  res.json(system.openFolder(dir));
});

router.post('/leads/:id/folder/vscode', (req, res) => {
  const dir = folderOf(leadOr404(parseId(req.params.id)));
  if (!fs.existsSync(dir)) throw notFound('A pasta ainda não existe. Use "Criar pasta".');
  const result = system.openInVSCode(dir);
  if (result.ok === false) throw badRequest(result.error);
  res.json(result);
});

router.post('/leads/:id/thumbnail', (req, res, next) => {
  leadOr404(parseId(req.params.id));
  upload.single('file')(req, res, (err) => {
    if (err) return next(err.code === 'LIMIT_FILE_SIZE' ? badRequest('Imagem grande demais (máximo 5 MB).') : err);
    if (!req.file) return next(badRequest('Nenhuma imagem enviada.'));
    const lead = leadsRepo.get(Number(req.params.id));
    removeThumbFile(lead.thumbnail_path);
    const publicPath = `/uploads/thumbs/${req.file.filename}`;
    leadsRepo.update(lead.id, { thumbnail_path: publicPath });
    res.json({ thumbnail_path: publicPath });
  });
});

router.delete('/leads/:id/thumbnail', (req, res) => {
  const lead = leadOr404(parseId(req.params.id));
  removeThumbFile(lead.thumbnail_path);
  leadsRepo.update(lead.id, { thumbnail_path: null });
  res.status(204).end();
});

module.exports = { name: 'project', mount: '/api', router };
