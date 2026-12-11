// Alertas do Dashboard, calculados na hora a partir dos dados (nada é gravado,
// exceto o "adiar"). Cada alerta tem uma chave estável (tipo:lead[:item]) usada
// para adiar até uma data (tabela alert_snoozes).
const fs = require('fs');
const path = require('path');
const db = require('../../db/connection');
const config = require('../../config/app');
const leadsRepo = require('../leads/repository');
const { todayLocal, addDays, nowLocal, parseLocal } = require('../../core/dates');

// Ordem e rótulo dos grupos no painel
const TYPES = [
  { key: 'timer', label: 'Cronômetro esquecido aberto' },
  { key: 'changes', label: 'Pontos de mudança com prazo vencendo ou atrasados' },
  { key: 'demo', label: 'Demos expiradas ou a expirar' },
  { key: 'resend', label: 'Clientes pra reenviar mensagem' },
  { key: 'support', label: 'Suporte encerrado: mover para Concluído' },
  { key: 'payment', label: 'Pagamentos pendentes' },
  { key: 'recontact', label: 'Recontatos chegando' },
  { key: 'testimonial', label: 'Depoimentos a pedir' },
  { key: 'upsell', label: 'Venda extra chegando' },
  { key: 'learnings', label: 'Aprendizados não preenchidos' },
  { key: 'folder', label: 'Pasta local pode ser apagada' },
];

const TIMER_FORGOTTEN_HOURS = 4;
const RECONTACT_AHEAD_DAYS = 3;
const UPSELL_AHEAD_DAYS = 7;
// Dias depois do fim do suporte para sugerir apagar a pasta local (se já estiver no Drive)
const FOLDER_AFTER_SUPPORT_DAYS = 30;

const daysBetween = (a, b) => Math.round((parseLocal(b.slice(0, 10)) - parseLocal(a.slice(0, 10))) / 86400000);

function folderExists(p) {
  try { return path.isAbsolute(p) && fs.statSync(p).isDirectory(); } catch { return false; }
}

function compute() {
  const today = todayLocal();
  const leads = leadsRepo.list({});
  const byId = new Map(leads.map((l) => [l.id, l]));
  const out = [];
  // Desenvolvimento (horas, pontos de mudança, aprendizados) abre o Projeto; o resto, o lead
  const href = (a) => (a.project ? `#/projetos/${a.lead_id}${a.project === true ? '' : `?tab=${a.project}`}` : `#/leads/${a.lead_id}?tab=${a.tab || 'overview'}`);
  const add = (a) => out.push({ severity: 'warn', ...a, href: href(a), business_name: a.lead_id ? byId.get(a.lead_id)?.business_name : null });

  // Cronômetro aberto há muito tempo
  const timer = db.prepare(`SELECT w.id, w.lead_id, w.started_at FROM work_sessions w JOIN leads l ON l.id = w.lead_id WHERE w.ended_at IS NULL`).all();
  for (const t of timer) {
    const hours = (parseLocal(nowLocal()) - parseLocal(t.started_at)) / 3600000;
    if (hours >= TIMER_FORGOTTEN_HOURS) {
      add({ key: `timer:${t.lead_id}:${t.id}`, type: 'timer', lead_id: t.lead_id, severity: 'danger', detail: `Rodando há ${Math.floor(hours)} h (desde ${t.started_at.slice(0, 16).replace('T', ' ')})`, project: 'hours' });
    }
  }

  for (const l of leads) {
    // Reenviar mensagem: aguardando resposta há mais de N dias
    if (l.status === 'aguardando_resposta' && l.last_contact_at) {
      const d = daysBetween(l.last_contact_at, today);
      if (d > config.defaults.resendAfterDays) add({ key: `resend:${l.id}`, type: 'resend', lead_id: l.id, detail: `Sem resposta há ${d} dias`, tab: 'messages' });
    }
    // Demo expirada (sem última mensagem) ou expirando em até 1 dia
    if (l.demo_id && l.demo_status !== 'tirada' && l.demo_expires_at && !['fechado', 'concluido', 'recusado'].includes(l.status)) {
      const left = daysBetween(today, l.demo_expires_at);
      const finalSent = db.prepare('SELECT final_message_sent_at FROM demos WHERE id = ?').pluck().get(l.demo_id);
      if (left < 0 && !finalSent) add({ key: `demo:${l.id}:${l.demo_id}`, type: 'demo', lead_id: l.id, severity: 'danger', detail: `Expirou há ${-left} dia(s): envie a última mensagem ou tire do ar`, tab: 'demo' });
      else if (left >= 0 && left <= 1) add({ key: `demo:${l.id}:${l.demo_id}`, type: 'demo', lead_id: l.id, detail: left === 0 ? 'Expira hoje' : 'Expira amanhã', tab: 'demo' });
    }
    // Suporte encerrado
    if (l.status === 'fechado' && l.support_until && l.support_until < today) {
      add({ key: `support:${l.id}`, type: 'support', lead_id: l.id, detail: `Suporte terminou em ${l.support_until.split('-').reverse().join('/')}`, action: 'conclude', tab: 'deal' });
    }
    // Pagamento pendente
    if (['fechado', 'concluido'].includes(l.status) && l.payment_status === 'pendente') {
      add({ key: `payment:${l.id}`, type: 'payment', lead_id: l.id, detail: 'Pagamento pendente', value_cents: l.final_value_cents, tab: 'deal' });
    }
    // Recontato futuro chegando
    if (l.status === 'recusado' && l.recontact_date && l.recontact_date <= addDays(today, RECONTACT_AHEAD_DAYS)) {
      const d = daysBetween(today, l.recontact_date);
      add({ key: `recontact:${l.id}`, type: 'recontact', lead_id: l.id, severity: d < 0 ? 'danger' : 'warn', detail: d < 0 ? `Era para ${-d} dia(s) atrás` : d === 0 ? 'Hoje' : `Em ${d} dia(s)`, tab: 'refusal' });
    }
    // Pasta local pode ser apagada: N dias após o fim do suporte, pasta ainda existe e
    // não foi marcada como salva no Drive. Só avisa: o CRM nunca apaga a pasta.
    if (['fechado', 'concluido'].includes(l.status) && l.support_until && l.folder_path && !l.drive_saved_at) {
      const d = daysBetween(l.support_until, today);
      if (d >= FOLDER_AFTER_SUPPORT_DAYS && folderExists(l.folder_path)) {
        add({ key: `folder:${l.id}`, type: 'folder', lead_id: l.id, severity: 'info', action: 'folder', project: true,
          detail: `Projeto ${l.business_name} encerrado há ${d} dias. Se já estiver salvo no Drive, a pasta local pode ser apagada.` });
      }
    }
    // Aprendizados pendentes
    if (l.learnings_required) add({ key: `learnings:${l.id}`, type: 'learnings', lead_id: l.id, severity: 'info', detail: 'Registre o que o cliente gostou, criticou e o que replicar', project: true });
  }

  // Pontos de mudança com prazo em até 2 dias ou atrasados
  const changes = db.prepare(`
    SELECT c.id, c.lead_id, c.description, c.due_date FROM change_requests c JOIN leads l ON l.id = c.lead_id
    WHERE c.done = 0 AND c.due_date IS NOT NULL AND c.due_date <= ? AND l.archived = 0
  `).all(addDays(today, 2));
  for (const c of changes) {
    const d = daysBetween(today, c.due_date);
    add({ key: `changes:${c.lead_id}:${c.id}`, type: 'changes', lead_id: c.lead_id, severity: d < 0 ? 'danger' : 'warn', detail: `${d < 0 ? `Atrasada ${-d} dia(s)` : d === 0 ? 'Vence hoje' : `Vence em ${d} dia(s)`}: ${c.description}`, project: 'changes' });
  }

  // Pós-venda: depoimento e venda extra
  const ps = db.prepare('SELECT * FROM postsale').all();
  const psBy = new Map(ps.map((p) => [p.lead_id, p]));
  for (const l of leads) {
    const p = psBy.get(l.id) || {};
    const supportOver = l.support_until && l.support_until < today;
    // Concluído ainda dentro do suporte espera o suporte acabar (como o fechado)
    const readyForTestimonial = (['concluido', 'fechado'].includes(l.status) && supportOver) || (l.status === 'concluido' && !l.support_until);
    if (readyForTestimonial && !p.testimonial_requested_at && !p.testimonial_text) {
      add({ key: `testimonial:${l.id}`, type: 'testimonial', lead_id: l.id, severity: 'info', detail: 'Suporte encerrado: bom momento para pedir o depoimento', tab: 'postsale' });
    }
    if (l.status === 'concluido' && p.upsell_date && !p.upsell_done_at && p.upsell_date <= addDays(today, UPSELL_AHEAD_DAYS)) {
      const d = daysBetween(today, p.upsell_date);
      const rehire = p.would_rehire === 'sim' ? ' · fecharia de novo' : p.would_rehire === 'talvez' ? ' · talvez feche de novo' : '';
      add({ key: `upsell:${l.id}`, type: 'upsell', lead_id: l.id, severity: 'info', detail: `${d < 0 ? `Desde ${-d} dia(s)` : d === 0 ? 'Hoje' : `Em ${d} dia(s)`}${rehire}`, tab: 'postsale', priority: p.would_rehire === 'sim' ? 0 : p.would_rehire === 'talvez' ? 1 : 2 });
    }
  }

  // Remove os adiados
  const snoozed = new Map(db.prepare('SELECT alert_key, snoozed_until FROM alert_snoozes WHERE snoozed_until >= ?').all(today).map((r) => [r.alert_key, r.snoozed_until]));
  const visible = out.filter((a) => !snoozed.has(a.key));
  const sev = { danger: 0, warn: 1, info: 2 };
  visible.sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || sev[a.severity] - sev[b.severity]);

  const groups = TYPES.map((t) => ({ ...t, items: visible.filter((a) => a.type === t.key) })).filter((g) => g.items.length);
  return { total: visible.length, snoozed: snoozed.size, groups };
}

function snooze(key, days) {
  const until = addDays(todayLocal(), days - 1);
  db.prepare('INSERT INTO alert_snoozes (alert_key, snoozed_until) VALUES (?, ?) ON CONFLICT(alert_key) DO UPDATE SET snoozed_until = excluded.snoozed_until').run(key, until);
  // Limpeza de adiamentos vencidos
  db.prepare('DELETE FROM alert_snoozes WHERE snoozed_until < ?').run(todayLocal());
  return until;
}

const clearSnoozes = () => db.prepare('DELETE FROM alert_snoozes').run().changes;

module.exports = { compute, snooze, clearSnoozes, TYPES };
