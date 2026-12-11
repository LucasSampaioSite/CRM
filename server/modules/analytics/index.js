// Dashboard: indicadores do funil (analytics) + resumo financeiro do período.
const express = require('express');
const { resolvePeriod } = require('../../core/period');
const analytics = require('./service');
const fin = require('../finance/service');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  const range = resolvePeriod(req.query);
  res.json({
    period: range,
    ...analytics.dashboard(range),
    finance: {
      period: fin.totals(range),
      all: fin.totals({}),
      month: fin.totals(resolvePeriod({ period: 'month' })),
      by_niche: fin.groupProjects(fin.projects(range), (p) => p.niche_name, (p) => p.niche_name || 'Sem nicho'),
      hours: fin.hoursStats(range),
    },
    goal: fin.goalProgress(),
  });
});

module.exports = { name: 'analytics', mount: '/api', router };
