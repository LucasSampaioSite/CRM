// Entrega ao frontend o vocabulário do domínio e os padrões da aplicação.
// Também permite desligar o CRM (usado quando ele roda sem janela).
const express = require('express');
const domain = require('../../config/domain');
const config = require('../../config/app');

const router = express.Router();

router.get('/', (req, res) => {
  res.json({
    apiVersion: config.apiVersion,
    domain,
    defaults: config.defaults,
    phase2: { enabled: config.phase2.enabled },
  });
});

// Desliga o CRM. Exige o cabeçalho X-CRM: um site de fora não consegue enviá-lo
// para o localhost sem permissão do servidor (que não é dada).
router.post('/shutdown', (req, res) => {
  if (req.get('X-CRM') !== '1') return res.status(403).json({ error: 'Não permitido' });
  res.json({ ok: true });
  setTimeout(() => {
    // Aberto pelo inicializador: o processo pai é o "watch", que reiniciaria o
    // servidor; encerrá-lo faz o inicializador encerrar também.
    if (process.env.CRM_LAUNCHED === '1') {
      try { process.kill(process.ppid); } catch { /* já encerrado */ }
    }
    try { require('../../db/connection').close(); } catch { /* ignora */ }
    process.exit(0);
  }, 300);
});

module.exports = { name: 'meta', mount: '/api/meta', router };
