// Área "Projetos" (desenvolvimento), separada do comercial.
// Um lead tem projeto a partir do primeiro contato (aguardando resposta, vai olhar a
// demo, em negociação, fechado, concluído) ou quando já houve trabalho de
// desenvolvimento: pasta, demo, horas, pontos de mudança ou prompt gerado.
// Fases: demo, desenvolvimento, suporte, concluido, recusado (ver phaseOf).
// Também atende a tela "Concluídos" (pós-venda: depoimento, venda extra).
const express = require('express');
const db = require('../../db/connection');
const leadsRepo = require('../leads/repository');
const { todayLocal } = require('../../core/dates');

const EXTRA = db.prepare(`
  SELECT
    (SELECT COUNT(*) FROM change_requests c WHERE c.lead_id = @id AND c.done = 0) AS pending_changes,
    (SELECT COUNT(*) FROM change_requests c WHERE c.lead_id = @id) AS total_changes,
    (SELECT COUNT(*) FROM change_requests c WHERE c.lead_id = @id AND c.done = 0 AND c.due_date < @today) AS overdue_changes,
    (SELECT MIN(c.due_date) FROM change_requests c WHERE c.lead_id = @id AND c.done = 0 AND c.due_date IS NOT NULL) AS next_change_due,
    (SELECT COUNT(*) FROM checklist_items i WHERE i.lead_id = @id) AS checklist_total,
    (SELECT COUNT(*) FROM checklist_items i WHERE i.lead_id = @id AND i.done = 1) AS checklist_done,
    (SELECT COALESCE(SUM(w.duration_min), 0) FROM work_sessions w WHERE w.lead_id = @id AND w.ended_at IS NOT NULL) AS hours_min,
    (SELECT MAX(w.started_at) FROM work_sessions w WHERE w.lead_id = @id) AS last_work_at,
    (SELECT COUNT(*) FROM lead_events e WHERE e.lead_id = @id AND e.type = 'prompt_generated') AS prompts_count,
    d.delivered_at, d.completed_at, d.payment_method, d.installments,
    p.testimonial_requested_at, p.testimonial_text, p.testimonial_authorized,
    p.would_rehire, p.rehire_comment, p.upsell_date, p.upsell_ideas, p.upsell_done_at
  FROM (SELECT @id AS id) x
  LEFT JOIN deals d ON d.lead_id = x.id
  LEFT JOIN postsale p ON p.lead_id = x.id
`);

// Fases (na ordem do fluxo):
//  demo            contatado (aguardando resposta) ou vai olhar a demo: a demo está sendo produzida
//  desenvolvimento em negociação, ou fechado e ainda não entregue
//  suporte         entregue e com o suporte correndo (padrão 30 dias a partir da entrega),
//                  esteja o lead Fechado ou já marcado como Concluído. Fechado com o
//                  suporte vencido continua aqui até ser movido para Concluído.
//  concluido       Concluído e com o suporte encerrado (ou sem entrega registrada)
//  recusado
function phaseOf(l, today = todayLocal()) {
  if (l.status === 'recusado') return 'recusado';
  const inSupport = !!l.delivered_at && !!l.support_until && l.support_until >= today;
  if (l.status === 'concluido') return inSupport ? 'suporte' : 'concluido';
  if (l.status === 'fechado') return l.delivered_at ? 'suporte' : 'desenvolvimento';
  if (l.status === 'em_negociacao') return 'desenvolvimento';
  return 'demo';
}

const enrich = (leads) => {
  const today = todayLocal();
  return leads.map((l) => {
    const p = { ...l, ...EXTRA.get({ id: l.id, today }) };
    return { ...p, phase: phaseOf(p, today) };
  });
};

// Status que já são projeto por si só: a partir do primeiro contato a demo começa a ser produzida
const PROJECT_STATUSES = ['aguardando_resposta', 'vai_olhar_demo', 'em_negociacao', 'fechado', 'concluido'];

const hasProject = (l) => PROJECT_STATUSES.includes(l.status)
  || l.folder_path || l.demo_id || l.hours_min || l.last_work_at || l.total_changes || l.prompts_count;

const router = express.Router();

// Todos os projetos (com fase), mais recentes primeiro dentro de cada fase
router.get('/projects', (req, res) => {
  const items = enrich(leadsRepo.list({ includeArchived: req.query.archived === '1' })).filter(hasProject);
  const order = { demo: 0, desenvolvimento: 1, suporte: 2, concluido: 3, recusado: 4 };
  items.sort((a, b) => order[a.phase] - order[b.phase]
    || (a.phase === 'suporte' ? (a.support_until || '').localeCompare(b.support_until || '') : 0)
    || (b.last_work_at || b.updated_at || '').localeCompare(a.last_work_at || a.updated_at || ''));
  res.json(items);
});

router.get('/projects/in-progress', (req, res) => {
  const items = enrich(leadsRepo.list({ status: 'fechado', includeArchived: req.query.archived === '1' }));
  items.sort((a, b) => (a.support_until || '').localeCompare(b.support_until || ''));
  res.json(items);
});

// Concluídos: quem fecharia de novo (sim, talvez) primeiro; depois pela data da venda extra
router.get('/projects/completed', (req, res) => {
  const rank = { sim: 0, talvez: 1 };
  const items = enrich(leadsRepo.list({ status: 'concluido', includeArchived: req.query.archived === '1' }));
  items.sort((a, b) => (rank[a.would_rehire] ?? 2) - (rank[b.would_rehire] ?? 2)
    || (a.upsell_date || '9999').localeCompare(b.upsell_date || '9999'));
  res.json(items);
});

// Resumo de um projeto (cabeçalho e painel lateral da tela do projeto)
router.get('/projects/:id', (req, res) => {
  const lead = leadsRepo.get(Number(req.params.id));
  if (!lead) return res.status(404).json({ error: 'Projeto não encontrado' });
  res.json(enrich([lead])[0]);
});

module.exports = { name: 'projects', mount: '/api', router };
