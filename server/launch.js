// Inicializador do CRM (usado pelo atalho "CRM de Leads" e pelo iniciar-crm.bat).
// - Se o CRM já estiver rodando, só abre o navegador.
// - Senão, sobe o servidor em modo "watch": ele reinicia sozinho sempre que
//   o código em server/ for atualizado (evita rodar uma versão antiga).
// - Abre o navegador uma única vez, quando o servidor estiver no ar.
// Com --background (atalho sem janela), a saída vai para logs/crm.log e, se o
// servidor não subir, o log é aberto no Bloco de Notas.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const config = require('./config/app');
const { openInBrowser } = require('./lib/system');

const url = `http://localhost:${config.port}`;
const background = process.argv.includes('--background');
const logFile = path.join(config.root, 'logs', 'crm.log');

function ping() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${config.port}/api/meta`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Sem janela: grava a saída num arquivo (recomeça se passar de 1 MB)
function openLog() {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const big = fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024;
  const fd = fs.openSync(logFile, big ? 'w' : 'a');
  fs.writeSync(fd, `\n=== CRM iniciado em ${new Date().toLocaleString('pt-BR')} ===\n`);
  return fd;
}

function showLog() {
  spawn('notepad.exe', [logFile], { detached: true, stdio: 'ignore' }).unref();
}

(async () => {
  if (await ping()) {
    console.log('O CRM já está aberto. Abrindo o navegador...');
    openInBrowser(url);
    await wait(1000);
    process.exit(0);
  }

  const log = background ? openLog() : null;
  const child = spawn(
    process.execPath,
    ['--watch-path=server', '--watch-preserve-output', 'server/index.js'],
    {
      cwd: config.root,
      stdio: background ? ['ignore', log, log] : 'inherit',
      env: { ...process.env, CRM_LAUNCHED: '1' },
      windowsHide: true,
    },
  );
  child.on('exit', (code) => process.exit(code ?? 0));

  for (let i = 0; i < 80; i++) {
    await wait(250);
    if (await ping()) { openInBrowser(url); return; }
  }
  if (background) {
    fs.writeSync(log, `Não foi possível confirmar que o servidor subiu. Abra ${url} manualmente.\n`);
    showLog();
  } else {
    console.log(`Não foi possível confirmar que o servidor subiu. Abra ${url} manualmente.`);
  }
})();
