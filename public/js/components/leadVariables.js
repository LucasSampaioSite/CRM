// Valores das variáveis de mensagem a partir de um lead.
// Para adicionar uma variável: inclua em domain.templateVariables (servidor) e aqui.
import { fmtMoney, parseLocal } from '../util.js';

const pad = (n) => String(n).padStart(2, '0');
const dayMonth = (iso) => { const d = parseLocal(iso); return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : ''; };

// Se o link ainda não foi enviado, a contagem começa com o envio desta mensagem (hoje)
function expiresIfSentToday(days) {
  if (!days) return '';
  const d = new Date();
  d.setDate(d.getDate() + Number(days));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function leadVariables(lead) {
  const value = lead.final_value_cents ?? lead.proposed_value_cents;
  const demoActive = lead.demo_url && lead.demo_status !== 'tirada';
  return {
    nome_negocio: lead.business_name || '',
    cidade: lead.city || '',
    nicho: lead.niche_name || '',
    valor: value != null ? fmtMoney(value, { compact: true }) : '',
    link_demo: demoActive ? lead.demo_url : '',
    validade_demo: demoActive ? dayMonth(lead.demo_expires_at || expiresIfSentToday(lead.demo_validity_days)) : '',
  };
}

// Dados de exemplo para a prévia no editor de modelos
export const SAMPLE_VARIABLES = {
  nome_negocio: 'Padaria Sol',
  cidade: 'Campinas',
  nicho: 'Padaria',
  valor: 'R$ 900',
  link_demo: 'https://padaria-sol.netlify.app',
  validade_demo: '12/12',
};

export const VARIABLE_LABELS = {
  nome_negocio: 'Nome do negócio',
  cidade: 'Cidade',
  nicho: 'Nicho',
  valor: 'Valor (final ou proposto)',
  link_demo: 'Link da demo',
  validade_demo: 'Validade da demo (dd/mm)',
};
