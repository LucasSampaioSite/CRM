// Integrações com o sistema operacional (Windows).
// Em testes automatizados (CRM_NO_BROWSER definido) nada é aberto de verdade.
const fs = require('fs');
const path = require('path');
const { exec, spawn, execFileSync } = require('child_process');

const simulated = () => !!process.env.CRM_NO_BROWSER;

function openInBrowser(url) {
  if (simulated()) return;
  exec(`start "" "${url}"`, { windowsHide: true }, (err) => {
    if (err) console.error('[sistema] não foi possível abrir o navegador:', err.message);
  });
}

// Abre a pasta no Explorador de Arquivos (sem shell: o caminho vai como argumento)
function openFolder(dir) {
  if (simulated()) return { simulated: true };
  spawn('explorer.exe', [path.resolve(dir)], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
}

// Localiza o executável do VS Code (Code.exe). Chamar o Code.exe direto evita passar
// o caminho por um shell (code.cmd), o que quebraria com caracteres como & ou %.
let codeExe;
function findVSCode() {
  if (codeExe !== undefined) return codeExe;
  const candidates = [];
  try {
    const out = execFileSync('where', ['code.cmd'], { encoding: 'utf8', windowsHide: true });
    for (const line of out.split(/\r?\n/).filter(Boolean)) candidates.push(path.resolve(path.dirname(line), '..', 'Code.exe'));
  } catch { /* "code" não está no PATH */ }
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'));
  if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, 'Microsoft VS Code', 'Code.exe'));
  codeExe = candidates.find((c) => fs.existsSync(c)) || null;
  return codeExe;
}

function openInVSCode(dir) {
  if (simulated()) return { simulated: true };
  const exe = findVSCode();
  if (!exe) return { ok: false, error: 'VS Code não encontrado. Instale o VS Code ou adicione o comando "code" ao PATH.' };
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; // se o CRM foi aberto pelo terminal do VS Code
  spawn(exe, [path.resolve(dir)], { detached: true, stdio: 'ignore', env }).unref();
  return { ok: true };
}

// Pasta Documentos real do usuário (pode estar redirecionada para o OneDrive).
// Pergunta ao Windows; se falhar, usa %USERPROFILE%\Documents.
let docsDir;
function documentsDir() {
  if (docsDir) return docsDir;
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetFolderPath('MyDocuments')"],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim();
    if (out && path.isAbsolute(out)) docsDir = out;
  } catch { /* sem PowerShell */ }
  if (!docsDir) docsDir = path.join(require('os').homedir(), 'Documents');
  return docsDir;
}

module.exports = { openInBrowser, openFolder, openInVSCode, findVSCode, documentsDir };
