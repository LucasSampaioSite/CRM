// Gerador de prompts: blocos reutilizáveis, modelos por tipo de site e prompts gerados por lead.
// Como nas mensagens, o texto final é montado no navegador (public/js/lib/template.js);
// aqui ficam os cadastros e o registro do que foi gerado (com evento na linha do tempo).
//
// Sintaxe nos modelos: {variavel}, {?var}…{/var}, {!var}…{/var} e {{chave_do_bloco}}.
const express = require('express');
const db = require('../../db/connection');
const domain = require('../../config/domain');
const events = require('../timeline/repository');
const leadsRepo = require('../leads/repository');
const { validate, parseId } = require('../../core/validate');
const { notFound, badRequest, conflict } = require('../../core/errors');
const { nowLocal } = require('../../core/dates');

const KEY_RE = /^[a-z][a-z0-9_]*$/;
const FIELD_TYPES = domain.promptFieldTypes.map((t) => t.key);

// ---------- Blocos ----------
const BLOCK_SPEC = {
  key: { type: 'string', required: true, max: 60, label: 'Chave' },
  name: { type: 'string', required: true, max: 120, label: 'Nome' },
  body: { type: 'text', required: true, max: 20000, label: 'Texto' },
};

const token = (key) => `{{${key}}}`;
const usersOf = (key) => db.prepare(`
  SELECT id, name, 'modelo' AS kind FROM prompt_templates WHERE instr(body, ?) > 0
  UNION ALL SELECT id, name, 'bloco' FROM prompt_blocks WHERE instr(body, ?) > 0 AND key <> ?
`).all(token(key), token(key), key);

const listBlocks = () => db.prepare('SELECT * FROM prompt_blocks ORDER BY name COLLATE NOCASE').all()
  .map((b) => ({ ...b, used_by: usersOf(b.key) }));
const getBlock = (id) => db.prepare('SELECT * FROM prompt_blocks WHERE id = ?').get(id);

function checkKey(key, exceptId = 0) {
  if (!KEY_RE.test(key)) throw badRequest('Chave do bloco: use letras minúsculas, números e _ (ex.: requisitos_de_qualidade).');
  if (domain.promptFixedFields.some((f) => f.key === key)) throw badRequest(`"${key}" é o nome de um campo fixo; escolha outra chave.`);
  if (db.prepare('SELECT 1 FROM prompt_blocks WHERE key = ? AND id <> ?').get(key, exceptId)) throw conflict(`Já existe um bloco com a chave "${key}".`);
}

// ---------- Modelos ----------
const TEMPLATE_SPEC = {
  name: { type: 'string', required: true, max: 120, label: 'Nome' },
  site_type: { type: 'string', max: 120, label: 'Tipo de site' },
  description: { type: 'string', max: 500, label: 'Descrição' },
  body: { type: 'text', required: true, max: 50000, label: 'Texto' },
  active: { type: 'bool' },
};

// Configuração dos campos: { var: { label, type, required, default, options[] } }
function cleanFields(raw) {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('Configuração de campos inválida');
  const out = {};
  for (const [name, f] of Object.entries(raw)) {
    if (!KEY_RE.test(name) || !f || typeof f !== 'object') continue;
    const type = FIELD_TYPES.includes(f.type) ? f.type : 'short';
    out[name] = {
      label: String(f.label ?? '').trim().slice(0, 120) || name,
      type,
      required: !!f.required,
      default: String(f.default ?? '').slice(0, 5000),
      ...(type === 'options' ? { options: (Array.isArray(f.options) ? f.options : []).map((o) => String(o).trim()).filter(Boolean).slice(0, 50) } : {}),
    };
  }
  return JSON.stringify(out);
}

const parseFields = (t) => (t ? { ...t, fields: JSON.parse(t.fields_json || '{}'), fields_json: undefined } : t);
const listTemplates = () => db.prepare(`
  SELECT t.*, (SELECT COUNT(*) FROM generated_prompts g WHERE g.template_id = t.id) AS generated_count
  FROM prompt_templates t ORDER BY t.active DESC, t.name COLLATE NOCASE
`).all().map(parseFields);
const getTemplate = (id) => parseFields(db.prepare('SELECT * FROM prompt_templates WHERE id = ?').get(id));

// ---------- Prompts gerados ----------
const parseGenerated = (g) => (g ? { ...g, values: JSON.parse(g.values_json || '{}'), values_json: undefined } : g);
const listGenerated = (leadId) => db.prepare('SELECT * FROM generated_prompts WHERE lead_id = ? ORDER BY created_at DESC, id DESC').all(leadId).map(parseGenerated);

const router = express.Router();

router.get('/prompt-blocks', (req, res) => res.json(listBlocks()));

router.post('/prompt-blocks', (req, res) => {
  const d = validate(req.body, BLOCK_SPEC);
  checkKey(d.key);
  const now = nowLocal();
  const info = db.prepare('INSERT INTO prompt_blocks (key, name, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(d.key, d.name, d.body, now, now);
  res.status(201).json(getBlock(info.lastInsertRowid));
});

// Mudar a chave atualiza os modelos e blocos que usam {{chave}}
router.patch('/prompt-blocks/:id', (req, res) => {
  const id = parseId(req.params.id);
  const block = getBlock(id);
  if (!block) throw notFound('Bloco não encontrado');
  const d = validate(req.body, BLOCK_SPEC, { partial: true });
  if (d.key !== undefined && d.key !== block.key) checkKey(d.key, id);
  db.transaction(() => {
    const cols = Object.keys(d);
    if (cols.length) db.prepare(`UPDATE prompt_blocks SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...cols.map((c) => d[c]), nowLocal(), id);
    if (d.key && d.key !== block.key) {
      for (const table of ['prompt_templates', 'prompt_blocks']) {
        db.prepare(`UPDATE ${table} SET body = replace(body, ?, ?) WHERE instr(body, ?) > 0`).run(token(block.key), token(d.key), token(block.key));
      }
    }
  })();
  res.json(getBlock(id));
});

router.delete('/prompt-blocks/:id', (req, res) => {
  const id = parseId(req.params.id);
  const block = getBlock(id);
  if (!block) throw notFound('Bloco não encontrado');
  const users = usersOf(block.key);
  if (users.length) throw conflict(`O bloco é usado em: ${users.map((u) => u.name).join(', ')}. Remova {{${block.key}}} desses textos antes de excluir.`);
  db.prepare('DELETE FROM prompt_blocks WHERE id = ?').run(id);
  res.status(204).end();
});

router.get('/prompt-templates', (req, res) => res.json(listTemplates()));

router.post('/prompt-templates', (req, res) => {
  const d = validate(req.body, TEMPLATE_SPEC);
  const fields = cleanFields(req.body.fields ?? {});
  const now = nowLocal();
  const info = db.prepare(`
    INSERT INTO prompt_templates (name, site_type, description, body, fields_json, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(d.name, d.site_type || d.name, d.description ?? null, d.body, fields, d.active ?? 1, now, now);
  res.status(201).json(getTemplate(info.lastInsertRowid));
});

router.patch('/prompt-templates/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getTemplate(id)) throw notFound('Modelo não encontrado');
  const d = validate(req.body, TEMPLATE_SPEC, { partial: true });
  const fields = cleanFields(req.body.fields);
  if (fields !== undefined) d.fields_json = fields;
  const cols = Object.keys(d);
  if (cols.length) db.prepare(`UPDATE prompt_templates SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...cols.map((c) => d[c]), nowLocal(), id);
  res.json(getTemplate(id));
});

// Modelos já usados não são excluídos (mantém o histórico e o tipo de site): só desativados
router.delete('/prompt-templates/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!getTemplate(id)) throw notFound('Modelo não encontrado');
  const used = db.prepare('SELECT COUNT(*) FROM generated_prompts WHERE template_id = ?').pluck().get(id);
  if (used) {
    db.prepare('UPDATE prompt_templates SET active = 0, updated_at = ? WHERE id = ?').run(nowLocal(), id);
    return res.json({ deactivated: true, used });
  }
  db.prepare('DELETE FROM prompt_templates WHERE id = ?').run(id);
  res.status(204).end();
});

// Tipos de site conhecidos (modelos + leads), para sugestões
router.get('/site-types', (req, res) => {
  res.json(db.prepare(`
    SELECT site_type FROM prompt_templates WHERE site_type IS NOT NULL AND site_type <> ''
    UNION SELECT site_type FROM leads WHERE site_type IS NOT NULL AND site_type <> ''
    ORDER BY 1 COLLATE NOCASE
  `).pluck().all());
});

router.get('/leads/:id/prompts', (req, res) => res.json(listGenerated(parseId(req.params.id))));

// Salva um prompt gerado: registra na linha do tempo, define o tipo de site do lead
// e a pasta do projeto (se o lead ainda não tiver uma).
router.post('/leads/:id/prompts', (req, res) => {
  const leadId = parseId(req.params.id);
  const lead = leadsRepo.get(leadId);
  if (!lead) throw notFound('Lead não encontrado');
  const d = validate(req.body, {
    template_id: { type: 'int', label: 'Modelo' },
    text: { type: 'text', required: true, max: 200000, label: 'Prompt' },
    folder_path: { type: 'string', max: 500, label: 'Pasta do projeto' },
  });
  const tpl = d.template_id ? getTemplate(d.template_id) : null;
  if (d.template_id && !tpl) throw notFound('Modelo não encontrado');
  const values = req.body.values && typeof req.body.values === 'object' ? req.body.values : {};
  const valuesJson = JSON.stringify(values);
  if (valuesJson.length > 200000) throw badRequest('Valores grandes demais');
  const siteType = tpl ? (tpl.site_type || tpl.name) : null;
  const now = nowLocal();

  const id = db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO generated_prompts (lead_id, template_id, template_name, site_type, values_json, text, folder_path, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(leadId, tpl?.id ?? null, tpl?.name ?? null, siteType, valuesJson, d.text, d.folder_path ?? null, now);
    const ev = events.insert({ lead_id: leadId, type: 'prompt_generated', occurred_at: now,
      meta: { prompt_id: info.lastInsertRowid, template_name: tpl?.name ?? null, site_type: siteType } });
    db.prepare('UPDATE generated_prompts SET event_id = ? WHERE id = ?').run(ev.id, info.lastInsertRowid);
    const changes = {};
    if (siteType) changes.site_type = siteType;
    if (d.folder_path && !lead.folder_path) changes.folder_path = d.folder_path;
    if (Object.keys(changes).length) leadsRepo.update(leadId, changes);
    else leadsRepo.touch(leadId);
    return info.lastInsertRowid;
  })();
  res.status(201).json(parseGenerated(db.prepare('SELECT * FROM generated_prompts WHERE id = ?').get(id)));
});

router.delete('/prompts/:id', (req, res) => {
  const id = parseId(req.params.id);
  const g = db.prepare('SELECT * FROM generated_prompts WHERE id = ?').get(id);
  if (!g) throw notFound('Prompt não encontrado');
  db.transaction(() => {
    db.prepare('DELETE FROM generated_prompts WHERE id = ?').run(id);
    if (g.event_id) db.prepare('DELETE FROM lead_events WHERE id = ?').run(g.event_id);
  })();
  res.status(204).end();
});

module.exports = { name: 'prompts', mount: '/api', router };
