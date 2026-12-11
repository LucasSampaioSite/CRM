// Desempenho dos modelos de mensagem.
//
// Regras (combinadas com o usuário):
// - Resposta: um envio conta como respondido se houver "resposta do cliente" depois
//   dele e antes do próximo envio para o mesmo lead.
// - Fechamento (principal): crédito ao modelo do PRIMEIRO envio do lead.
// - Fechamento (secundário): crédito ao último modelo enviado antes da última resposta
//   do cliente anterior ao fechamento.
// - Taxas: resposta = respondidos / envios; fechamento = fechados / leads em que o
//   modelo foi o primeiro contato.
const db = require('../../db/connection');

const MIN_SAMPLE = 3; // mínimo para entrar no ranking de melhor/pior

function loadData({ range, nicheId }) {
  const sends = db.prepare(`
    SELECT m.id, m.lead_id, m.template_id, m.sent_at, l.niche_id
    FROM messages_sent m JOIN leads l ON l.id = m.lead_id
    ORDER BY m.lead_id, m.sent_at, m.id
  `).all();
  const responses = db.prepare(`SELECT lead_id, occurred_at FROM lead_events WHERE type = 'client_response' ORDER BY occurred_at`).all();
  const deals = db.prepare('SELECT lead_id, closed_at FROM deals').all();

  const byLead = new Map();
  for (const s of sends) {
    if (!byLead.has(s.lead_id)) byLead.set(s.lead_id, { niche_id: s.niche_id, sends: [], responses: [], closed_at: null });
    byLead.get(s.lead_id).sends.push(s);
  }
  for (const r of responses) byLead.get(r.lead_id)?.responses.push(r.occurred_at);
  for (const d of deals) { const l = byLead.get(d.lead_id); if (l) l.closed_at = d.closed_at; }

  const inRange = (iso) => (!range.from || iso >= range.from) && (!range.to || iso <= range.to);
  if (nicheId) for (const [id, l] of byLead) if (l.niche_id !== nicheId) byLead.delete(id);
  return { byLead, inRange };
}

function emptyRow(templateId) {
  return { template_id: templateId, sends: 0, leads: new Set(), responses: 0, first_contact_leads: 0, closings: 0, closings_secondary: 0 };
}

function compute(byLead, inRange) {
  const rows = new Map();
  const row = (tid) => { const k = tid ?? 0; if (!rows.has(k)) rows.set(k, emptyRow(tid)); return rows.get(k); };

  for (const [leadId, l] of byLead) {
    l.sends.forEach((s, i) => {
      if (!inRange(s.sent_at)) return;
      const next = l.sends[i + 1]?.sent_at;
      const responded = l.responses.some((r) => r > s.sent_at && (!next || r <= next));
      const r = row(s.template_id);
      r.sends++;
      r.leads.add(leadId);
      if (responded) r.responses++;
    });

    // Fechamento principal: modelo do primeiro envio
    const first = l.sends[0];
    if (first && inRange(first.sent_at)) {
      const r = row(first.template_id);
      r.first_contact_leads++;
      if (l.closed_at) r.closings++;
    }

    // Fechamento secundário: último modelo antes da última resposta anterior ao fechamento
    if (l.closed_at) {
      const lastResp = [...l.responses].filter((x) => x <= l.closed_at).pop();
      if (lastResp) {
        const before = l.sends.filter((s) => s.sent_at < lastResp).pop();
        if (before && inRange(before.sent_at)) row(before.template_id).closings_secondary++;
      }
    }
  }

  return [...rows.values()].map((r) => ({
    ...r,
    leads: r.leads.size,
    response_rate: r.sends ? r.responses / r.sends : null,
    close_rate: r.first_contact_leads ? r.closings / r.first_contact_leads : null,
  }));
}

// Melhor e pior por taxa de resposta e por taxa de fechamento (com amostra mínima)
function rank(rows) {
  const pick = (key, sampleKey) => {
    const c = rows.filter((r) => r.template_id && r[sampleKey] >= MIN_SAMPLE && r[key] !== null);
    if (c.length < 2) return { best: c[0]?.template_id ?? null, worst: null };
    const sorted = [...c].sort((a, b) => b[key] - a[key] || b[sampleKey] - a[sampleKey]);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    return { best: best.template_id, worst: best[key] === worst[key] ? null : worst.template_id };
  };
  return { response: pick('response_rate', 'sends'), close: pick('close_rate', 'first_contact_leads') };
}

function templateStats({ period = {}, nicheId = null } = {}) {
  const range = { from: period.from, to: period.to };
  const { byLead, inRange } = loadData({ range, nicheId });
  const overall = compute(byLead, inRange);

  // Por nicho
  const niches = db.prepare('SELECT id, name FROM niches').all();
  const byNiche = [];
  const nicheIds = new Set([...byLead.values()].map((l) => l.niche_id));
  for (const nid of nicheIds) {
    const sub = new Map([...byLead].filter(([, l]) => l.niche_id === nid));
    const rows = compute(sub, inRange).filter((r) => r.sends > 0 || r.first_contact_leads > 0);
    if (!rows.length) continue;
    byNiche.push({
      niche_id: nid,
      niche_name: niches.find((n) => n.id === nid)?.name ?? 'Sem nicho',
      rows,
      ranking: rank(rows),
    });
  }
  byNiche.sort((a, b) => a.niche_name.localeCompare(b.niche_name, 'pt-BR'));

  return { min_sample: MIN_SAMPLE, rows: overall, ranking: rank(overall), by_niche: byNiche };
}

module.exports = { templateStats };
