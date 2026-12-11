// Regras de negócio dos leads. Toda mudança de status passa por changeStatus(),
// que grava o evento na linha do tempo.
const db = require('../../db/connection');
const domain = require('../../config/domain');
const repo = require('./repository');
const events = require('../timeline/repository');
const { validate } = require('../../core/validate');
const { nowLocal } = require('../../core/dates');
const { notFound, badRequest, conflict } = require('../../core/errors');
const { normalizePhone, normalizeEmail, normalizeInstagram } = require('../../core/contact');

const keys = (list) => list.map((o) => o.key);

const SPEC = {
  business_name: { type: 'string', required: true, max: 200, label: 'Nome do negócio' },
  niche_id: { type: 'int', label: 'Nicho' },
  city: { type: 'string', max: 120, label: 'Cidade' },
  address: { type: 'string', max: 300, label: 'Endereço' },
  whatsapp: { type: 'string', max: 40, label: 'WhatsApp' },
  instagram: { type: 'string', max: 200, label: 'Instagram' },
  email: { type: 'string', max: 200, label: 'E-mail' },
  source: { type: 'enum', values: keys(domain.sources), label: 'Origem' },
  source_detail: { type: 'string', max: 200, label: 'Detalhe da origem' },
  has_site: { type: 'enum', values: keys(domain.hasSiteOptions), label: 'Tem site?' },
  site_url: { type: 'string', max: 500, label: 'Link do site' },
  proposed_value_cents: { type: 'int', min: 0, label: 'Valor proposto' },
  notes: { type: 'text', label: 'Observações' },
  folder_path: { type: 'string', max: 500, label: 'Pasta do projeto' },
  site_type: { type: 'string', max: 120, label: 'Tipo de site' },
  repo_url: { type: 'string', max: 500, label: 'Repositório' },
  drive_path: { type: 'string', max: 500, label: 'Cópia no Drive' },
  learnings: { type: 'text', label: 'Aprendizados' },
  archived: { type: 'bool' },
};

// Normalizações de contato
function normalize(data) {
  if (data.whatsapp !== undefined) data.whatsapp = normalizePhone(data.whatsapp);
  if (data.email !== undefined) data.email = normalizeEmail(data.email);
  if (data.instagram !== undefined) data.instagram = normalizeInstagram(data.instagram);
  if (data.city) data.city = data.city.replace(/\s+/g, ' ');
  if (data.source && !domain.sources.find((s) => s.key === data.source)?.detailLabel) {
    data.source_detail = null;
  }
  if (data.has_site === 'nao') data.site_url = null;
  if (data.learnings !== undefined && data.learnings) data.learnings_required = 0;
  return data;
}

// "Outro" nicho digitado no cadastro: reaproveita se já existir (mesmo nome,
// sem diferenciar maiúsculas) ou cria um novo na lista de nichos.
function resolveNewNiche(body) {
  const name = typeof body?.new_niche === 'string' ? body.new_niche.trim().replace(/\s+/g, ' ') : '';
  if (!name) return body;
  if (name.length > 80) throw badRequest('Nome do nicho: máximo de 80 caracteres');
  let niche = db.prepare('SELECT id, active FROM niches WHERE name = ? COLLATE NOCASE').get(name);
  if (niche && !niche.active) db.prepare('UPDATE niches SET active = 1 WHERE id = ?').run(niche.id);
  if (!niche) {
    const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) FROM niches').pluck().get();
    const info = db.prepare('INSERT INTO niches (name, sort_order, created_at) VALUES (?, ?, ?)').run(name, max + 1, nowLocal());
    niche = { id: info.lastInsertRowid };
  }
  return { ...body, niche_id: Number(niche.id) };
}

function getOrFail(id) {
  const lead = repo.get(id);
  if (!lead) throw notFound('Lead não encontrado');
  return lead;
}

const create = db.transaction((rawBody) => {
  const body = resolveNewNiche(rawBody);
  const data = normalize(validate(body, SPEC));
  // No cadastro só é possível começar em um status "em aberto"; fechar/recusar
  // passa pela mudança de status, que coleta os dados necessários.
  const status = body.status || 'nao_contatado';
  if (!domain.openStatuses.includes(status)) {
    throw badRequest('Cadastre o lead em um status em aberto e depois altere para Fechado/Recusado.');
  }
  const createdAt = body.created_at ? validate(body, { created_at: { type: 'datetime' } }).created_at : undefined;
  const id = repo.insert({ ...data, status, created_at: createdAt });
  // Entrada no funil
  events.insert({ lead_id: id, type: 'status_change', from_status: null, to_status: status, occurred_at: createdAt });
  return repo.get(id);
});

const update = db.transaction((id, rawBody) => {
  getOrFail(id);
  const body = resolveNewNiche(rawBody);
  const data = normalize(validate(body, SPEC, { partial: true }));
  repo.update(id, data);
  return repo.get(id);
});

// Ganchos de mudança de status: outros módulos (deals, refusals...) registram aqui
// o que fazer ao entrar/sair de um status. Rodam dentro da mesma transação;
// lançar erro desfaz a mudança inteira.
// hook({ lead, from, to, body, occurredAt })
const statusHooks = [];
function onStatusChange(hook) { statusHooks.push(hook); }

// Status em que o lead é "encerrado" e os aprendizados devem ser preenchidos
const LEARNING_STATUSES = ['fechado', 'recusado'];

const changeStatus = db.transaction((id, body) => {
  const lead = getOrFail(id);
  const { status, occurred_at, learnings } = validate(body, {
    status: { type: 'enum', values: domain.statusKeys, required: true, label: 'Status' },
    occurred_at: { type: 'datetime', label: 'Data' },
    learnings: { type: 'text', label: 'Aprendizados' },
  });
  if (status === lead.status) throw badRequest('O lead já está neste status');
  const occurredAt = occurred_at || nowLocal();

  for (const hook of statusHooks) hook({ lead, from: lead.status, to: status, body, occurredAt });

  // Resposta do cliente implícita ao avançar a partir de "aguardando resposta"
  if (lead.status === 'aguardando_resposta' && domain.responseStatuses.includes(status)) {
    events.insert({ lead_id: id, type: 'client_response', occurred_at: occurredAt, meta: { auto: true } });
  }
  events.insert({ lead_id: id, type: 'status_change', from_status: lead.status, to_status: status, occurred_at: occurredAt });

  const changes = { status };
  if (LEARNING_STATUSES.includes(status)) {
    if (learnings) { changes.learnings = learnings; changes.learnings_required = 0; }
    else if (!lead.learnings) changes.learnings_required = 1;
  }
  repo.update(id, changes);
  return repo.get(id);
});

function remove(id) {
  const lead = getOrFail(id);
  if (domain.protectedStatuses.includes(lead.status)) {
    throw conflict('Leads fechados, recusados ou concluídos não podem ser excluídos. Use "Arquivar".');
  }
  repo.remove(id);
  for (const fn of removeHooks) fn(lead);
}

// Limpezas ao excluir um lead (ex.: arquivo da miniatura)
const removeHooks = [];
const onRemove = (fn) => removeHooks.push(fn);

module.exports = { create, update, changeStatus, remove, getOrFail, onStatusChange, onRemove };
