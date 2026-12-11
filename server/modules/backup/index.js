const express = require('express');
const service = require('./service');

const router = express.Router();

router.get('/', (req, res) => res.json(service.status()));

router.post('/run', (req, res) => {
  const result = service.runBackup('manual');
  res.status(result.ok ? 200 : 500).json({ ...service.status(), result });
});

module.exports = {
  name: 'backup',
  mount: '/api/backup',
  router,
  start: () => service.startScheduler(),
};
