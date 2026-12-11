const express = require('express');
const repo = require('./repository');
const service = require('./service');
const { parseId } = require('../../core/validate');
const { resolvePeriod } = require('../../core/period');

const router = express.Router();

function filtersFrom(query) {
  return {
    q: query.q?.trim() || null,
    status: query.status || null,
    niche_id: query.niche_id || null,
    city: query.city || null,
    source: query.source || null,
    includeArchived: query.archived === '1',
    range: resolvePeriod(query),
  };
}

router.get('/', (req, res) => {
  const filters = filtersFrom(req.query);
  res.json({ items: repo.list(filters), countsByStatus: repo.countByStatus(filters) });
});

router.get('/cities', (req, res) => res.json(repo.distinctCities()));

router.get('/:id', (req, res) => res.json(service.getOrFail(parseId(req.params.id))));

router.post('/', (req, res) => res.status(201).json(service.create(req.body)));

router.patch('/:id', (req, res) => res.json(service.update(parseId(req.params.id), req.body)));

router.post('/:id/status', (req, res) => res.json(service.changeStatus(parseId(req.params.id), req.body)));

router.delete('/:id', (req, res) => {
  service.remove(parseId(req.params.id));
  res.status(204).end();
});

module.exports = { name: 'leads', mount: '/api/leads', router };
