// Gerador de prompts: regras compartilhadas entre a tela de geração, o editor de
// modelos e a aba do lead (campos fixos, valores a partir do lead, pasta do projeto,
// montagem do texto final).
import { fmtPhone, igLink, externalUrl } from '../util.js';
import { domain } from '../state.js';
import { extractVariables, expandBlocks, renderTemplate, extractBlockKeys } from '../lib/template.js';

export const fixedFields = () => domain().promptFixedFields;
export const fixedKeys = () => fixedFields().map((f) => f.key);
export const blockMap = (blocks) => Object.fromEntries(blocks.map((b) => [b.key, b.body]));

// Campos do formulário que todo modelo tem, mas que não estão no texto final como variável
// (controle de "sim/não" de site e de funcionalidade extra)
export const TOGGLES = ['tem_site', 'tem_extra'];

// Variáveis próprias do modelo (viram campos do formulário): tudo que não é campo fixo
export function customVariables(body, blocks) {
  const { text } = expandBlocks(body, blockMap(blocks));
  const fixed = fixedKeys();
  return extractVariables(text).filter((v) => !fixed.includes(v));
}

export const humanize = (name) => {
  const s = name.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function labelFor(name, tpl) {
  return fixedFields().find((f) => f.key === name)?.label || tpl?.fields?.[name]?.label || humanize(name);
}

// ---------- Pasta do projeto: [base]\[Nicho]\[AAAA-MM]_[nome-do-negocio] ----------
// MESMA REGRA do servidor (server/core/projectFolder.js, usada no "Criar pasta"). Mude os dois juntos.
// Sem acentos, sem espaços e sem caracteres especiais (viram hífen); o nicho mantém
// maiúsculas/minúsculas e o nome do negócio fica em minúsculas.
const clean = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const slug = (s) => clean(s).toLowerCase();

export function projectFolder(base, { nicho, nome }, date = new Date()) {
  const root = String(base || 'Projetos').trim().replace(/[\\/]+$/, '');
  const sep = root.includes('/') && !root.includes('\\') ? '/' : '\\';
  const ym = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  return [root, clean(nicho) || 'Sem-nicho', `${ym}_${slug(nome) || 'sem-nome'}`].join(sep);
}

// ---------- Valores iniciais ----------
export function leadDefaults(lead) {
  return {
    nome_negocio: lead?.business_name || '',
    nicho: lead?.niche_name || '',
    cidade: lead?.city || '',
    endereco: lead?.address || '',
    whatsapp: lead?.whatsapp ? fmtPhone(lead.whatsapp) : '',
    instagram: lead?.instagram ? igLink(lead.instagram) : '',
    tem_site: lead?.has_site && lead.has_site !== 'nao' ? 'sim' : 'nao',
    site_atual: lead?.site_url ? externalUrl(lead.site_url) : '',
    cores: '',
    logo: '',
    fotos: '',
    estilo: '',
    tem_extra: 'nao',
    funcionalidade_extra: '',
    observacoes: '',
  };
}

// Campos que vêm do último prompt do lead (não existem no cadastro do lead).
// logo e fotos não: vêm dos arquivos em [pasta do projeto]/fotos (ver imageValues).
export const CARRY_OVER = ['cores', 'estilo', 'tem_extra', 'funcionalidade_extra', 'observacoes'];

// Valores usados no texto: aplica os "sim/não" e converte campos sim/não do modelo
export function renderValues(form, tpl) {
  const v = { ...form };
  if (v.tem_site !== 'sim') v.site_atual = '';
  if (v.tem_extra !== 'sim') v.funcionalidade_extra = '';
  for (const [k, f] of Object.entries(tpl?.fields || {})) {
    if (f.type === 'bool') v[k] = form[k] === 'sim' ? 'sim' : '';
  }
  v.tipo_site = tpl?.site_type || tpl?.name || '';
  for (const t of TOGGLES) delete v[t];
  return v;
}

// Monta o prompt final. Obrigatórios: nome do negócio + campos marcados no modelo.
// Opcionais vazios somem do texto; obrigatórios vazios aparecem como [nome].
export function buildPrompt(tpl, blocks, form) {
  const { text: expanded, unknown } = expandBlocks(tpl.body, blockMap(blocks));
  const values = renderValues(form, tpl);
  const required = new Set(['nome_negocio',
    ...Object.entries(tpl.fields || {}).filter(([, f]) => f.required && f.type !== 'bool').map(([k]) => k)]);
  const used = extractVariables(expanded);
  const { text } = renderTemplate(expanded, values, { optional: (n) => !required.has(n) });
  const missingRequired = [...required].filter((n) => used.includes(n) && !String(values[n] ?? '').trim());
  return { text, missingRequired, unknownBlocks: unknown };
}

// ---------- Imagens: {logo} e {fotos} ----------
// Caminhos relativos à pasta do projeto. Antes de salvar, mostra o que vai ficar:
// logo novo -> fotos/logo.[ext]; fotos = as que já estão na pasta + as novas.
// existing: { logo, fotos_count } (GET /leads/:id/folder/images)
export const imageExt = (file) => {
  const m = String(file?.name || '').toLowerCase().match(/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/);
  if (m) return `.${m[1]}`;
  return { 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/bmp': '.bmp', 'image/avif': '.avif' }[file?.type] || '.png';
};
export const fotosText = (n) => (n ? `fotos/ (${n} ${n === 1 ? 'imagem' : 'imagens'})` : '');
export function imageValues({ logoFile, fotoFiles = [], existing }) {
  return {
    logo: logoFile ? `fotos/logo${imageExt(logoFile)}` : (existing?.logo || ''),
    fotos: fotosText((existing?.fotos_count || 0) + fotoFiles.length),
  };
}

// Dados de exemplo para a prévia no editor
export function sampleValues(tpl, base) {
  const v = {
    nome_negocio: 'Padaria Sol', nicho: 'Padaria', cidade: 'Campinas', endereco: 'Rua das Flores, 120 - Centro', whatsapp: '(19) 99999-1234',
    cores: 'amarelo e marrom', logo: 'fotos/logo.png', fotos: 'fotos/ (3 imagens)', estilo: 'aconchegante e artesanal',
    instagram: 'https://instagram.com/padariasol', tem_site: 'nao', site_atual: '',
    tem_extra: 'nao', funcionalidade_extra: '', observacoes: '',
  };
  v.pasta_projeto = projectFolder(base, { nicho: v.nicho, nome: v.nome_negocio, cidade: v.cidade });
  for (const [k, f] of Object.entries(tpl.fields || {})) v[k] = f.default || (f.type === 'bool' ? '' : `‹${f.label || k}›`);
  return v;
}

// Blocos citados no texto que não existem
export const unknownBlocks = (body, blocks) => extractBlockKeys(body).filter((k) => !blocks.some((b) => b.key === k));
