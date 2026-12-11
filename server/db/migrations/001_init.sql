-- Schema inicial completo. Tabelas das etapas seguintes já ficam criadas.
-- Valores monetários em centavos (INTEGER). Datas em texto ISO local
-- ('YYYY-MM-DDTHH:MM:SS' ou 'YYYY-MM-DD').

CREATE TABLE niches (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active      INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE leads (
  id                    INTEGER PRIMARY KEY,
  business_name         TEXT NOT NULL,
  niche_id              INTEGER REFERENCES niches(id) ON DELETE SET NULL,
  city                  TEXT,
  whatsapp              TEXT,          -- só dígitos, com DDD
  instagram             TEXT,          -- sem @
  source                TEXT NOT NULL DEFAULT 'prospeccao',
  source_detail         TEXT,
  has_site              TEXT NOT NULL DEFAULT 'nao',
  site_url              TEXT,
  proposed_value_cents  INTEGER,
  status                TEXT NOT NULL DEFAULT 'nao_contatado',
  notes                 TEXT,
  -- projeto
  folder_path           TEXT,
  repo_url              TEXT,
  thumbnail_path        TEXT,
  learnings             TEXT,
  learnings_required    INTEGER NOT NULL DEFAULT 0,
  archived              INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_niche  ON leads(niche_id);
CREATE INDEX idx_leads_city   ON leads(city);

-- Linha do tempo: base de todas as métricas de tempo
CREATE TABLE lead_events (
  id           INTEGER PRIMARY KEY,
  lead_id      INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  from_status  TEXT,
  to_status    TEXT,
  occurred_at  TEXT NOT NULL,       -- editável
  created_at   TEXT NOT NULL,
  meta_json    TEXT
);
CREATE INDEX idx_events_lead ON lead_events(lead_id, occurred_at);
CREATE INDEX idx_events_type ON lead_events(type);

CREATE TABLE message_templates (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,
  body        TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE messages_sent (
  id             INTEGER PRIMARY KEY,
  lead_id        INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  template_id    INTEGER REFERENCES message_templates(id) ON DELETE SET NULL,
  template_type  TEXT,
  rendered_text  TEXT,
  sent_at        TEXT NOT NULL,
  event_id       INTEGER REFERENCES lead_events(id) ON DELETE SET NULL
);
CREATE INDEX idx_msg_lead ON messages_sent(lead_id, sent_at);
CREATE INDEX idx_msg_template ON messages_sent(template_id);

CREATE TABLE demos (
  id                     INTEGER PRIMARY KEY,
  lead_id                INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  url                    TEXT NOT NULL,
  published_at           TEXT NOT NULL,
  validity_days          INTEGER NOT NULL DEFAULT 7,
  status                 TEXT NOT NULL DEFAULT 'no_ar',
  taken_down_at          TEXT,
  final_message_sent_at  TEXT,
  created_at             TEXT NOT NULL
);
CREATE INDEX idx_demos_lead ON demos(lead_id);

CREATE TABLE work_sessions (
  id            INTEGER PRIMARY KEY,
  lead_id       INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  ended_at      TEXT,              -- NULL = cronômetro rodando
  duration_min  INTEGER,
  notes         TEXT
);
CREATE INDEX idx_work_lead ON work_sessions(lead_id);

CREATE TABLE deals (
  lead_id            INTEGER PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  closed_at          TEXT NOT NULL,
  final_value_cents  INTEGER NOT NULL,
  payment_method     TEXT,
  installments       INTEGER,
  payment_status     TEXT NOT NULL DEFAULT 'pendente',
  paid_at            TEXT,
  support_days       INTEGER NOT NULL DEFAULT 30,
  delivered_at       TEXT,
  completed_at       TEXT
);

CREATE TABLE change_requests (
  id            INTEGER PRIMARY KEY,
  lead_id       INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  description   TEXT NOT NULL,
  requested_at  TEXT NOT NULL,
  due_date      TEXT,
  done          INTEGER NOT NULL DEFAULT 0,
  delivered_at  TEXT
);
CREATE INDEX idx_changes_lead ON change_requests(lead_id);

CREATE TABLE checklist_template (
  id          INTEGER PRIMARY KEY,
  label       TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE checklist_items (
  id          INTEGER PRIMARY KEY,
  lead_id     INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_checklist_lead ON checklist_items(lead_id);

-- 1:N: se o cliente voltar e recusar de novo, o histórico fica
CREATE TABLE refusals (
  id              INTEGER PRIMARY KEY,
  lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  stage           TEXT,
  reason          TEXT,
  reason_other    TEXT,
  refused_at      TEXT NOT NULL,
  recontact_date  TEXT,
  recontacted_at  TEXT,
  active          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_refusals_lead ON refusals(lead_id);

CREATE TABLE postsale (
  lead_id                  INTEGER PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  testimonial_requested_at TEXT,
  testimonial_text         TEXT,
  testimonial_authorized   INTEGER,
  would_rehire             TEXT,
  rehire_comment           TEXT,
  upsell_date              TEXT,
  upsell_ideas             TEXT,
  upsell_done_at           TEXT
);

CREATE TABLE costs (
  id                 INTEGER PRIMARY KEY,
  lead_id            INTEGER REFERENCES leads(id) ON DELETE CASCADE,  -- NULL = custo geral
  category           TEXT NOT NULL,
  description        TEXT,
  amount_cents       INTEGER NOT NULL,
  date               TEXT NOT NULL,
  recurring_monthly  INTEGER NOT NULL DEFAULT 0,
  recurring_until    TEXT
);
CREATE INDEX idx_costs_lead ON costs(lead_id);

CREATE TABLE monthly_goals (
  month         TEXT PRIMARY KEY,   -- 'YYYY-MM'
  target_cents  INTEGER NOT NULL
);

CREATE TABLE settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);

CREATE TABLE alert_snoozes (
  alert_key      TEXT PRIMARY KEY,
  snoozed_until  TEXT
);

-- Fase 2 (estrutura preparada)
CREATE TABLE prospect_results (
  id             INTEGER PRIMARY KEY,
  place_id       TEXT UNIQUE,
  name           TEXT,
  phone          TEXT,
  rating         REAL,
  has_site       INTEGER,
  site_url       TEXT,
  city           TEXT,
  category       TEXT,
  fetched_at     TEXT,
  added_lead_id  INTEGER REFERENCES leads(id) ON DELETE SET NULL
);

CREATE TABLE site_analyses (
  id           INTEGER PRIMARY KEY,
  lead_id      INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  analyzed_at  TEXT NOT NULL,
  issues_json  TEXT,
  suggestions  TEXT,
  model        TEXT,
  raw_json     TEXT
);
