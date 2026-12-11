// Alertas: lista calculada e "adiar" por alerta.
const express = require('express');
const { validate } = require('../../core/validate');
const alerts = require('./service');

const router = express.Router();

router.get('/alerts', (req, res) => res.json(alerts.compute()));

router.post('/alerts/snooze', (req, res) => {
  const { key, days } = validate(req.body, {
    key: { type: 'string', required: true, max: 120, label: 'Alerta' },
    days: { type: 'int', min: 1, required: true, label: 'Dias' },
  });
  res.json({ key, snoozed_until: alerts.snooze(key, Math.min(days, 365)) });
});

// Mostrar de novo todos os adiados
router.delete('/alerts/snooze', (req, res) => res.json({ cleared: alerts.clearSnoozes() }));

module.exports = { name: 'alerts', mount: '/api', router };
