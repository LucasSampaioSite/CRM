// VOCABULÁRIO DO DOMÍNIO
// Para adaptar o CRM a outro uso (ex.: prospecção de uma startup), altere
// principalmente este arquivo. O frontend recebe tudo via GET /api/meta.
//
// As chaves (key) são gravadas no banco: renomeie apenas os rótulos (label)
// se já houver dados cadastrados.

const statuses = [
  { key: 'nao_contatado',        label: 'Não contatado',         short: 'Não contatado', color: 'gray' },
  { key: 'aguardando_resposta',  label: 'Contatado – aguardando resposta', short: 'Aguardando', color: 'blue' },
  { key: 'vai_olhar_demo',       label: 'Vai olhar a demo',      short: 'Vai olhar demo', color: 'amber' },
  { key: 'em_negociacao',        label: 'Em negociação',         short: 'Negociação', color: 'violet' },
  { key: 'fechado',              label: 'Fechado',               short: 'Fechado', color: 'green' },
  { key: 'recusado',             label: 'Recusado',              short: 'Recusado', color: 'red' },
  { key: 'concluido',            label: 'Concluído',             short: 'Concluído', color: 'slate' },
];

const statusKeys = statuses.map((s) => s.key);

// Status que contam como "houve contato" para calcular a data do último contato
const contactStatuses = ['aguardando_resposta', 'vai_olhar_demo', 'em_negociacao', 'fechado', 'recusado'];

// Ao sair de "aguardando resposta" para um destes, registra automaticamente
// um evento "resposta do cliente" (usado nas métricas de tempo e de modelos)
const responseStatuses = ['vai_olhar_demo', 'em_negociacao', 'fechado'];

// Status considerados "em aberto" no funil
const openStatuses = ['nao_contatado', 'aguardando_resposta', 'vai_olhar_demo', 'em_negociacao'];

// Leads nestes status não podem ser excluídos (só arquivados)
const protectedStatuses = ['fechado', 'recusado', 'concluido'];

const sources = [
  { key: 'prospeccao', label: 'Prospecção', detailLabel: null },
  { key: 'indicacao',  label: 'Indicação', detailLabel: 'Indicado por' },
  { key: 'procurou',   label: 'Cliente me procurou', detailLabel: null },
  { key: 'outro',      label: 'Outro', detailLabel: 'Qual?' },
];

const hasSiteOptions = [
  { key: 'nao',           label: 'Não tem site' },
  { key: 'desatualizado', label: 'Sim – desatualizado' },
  { key: 'ok',            label: 'Sim – ok' },
];

// Tipos de evento da linha do tempo
const eventTypes = {
  status_change:    { label: 'Mudança de status', manual: false },
  client_response:  { label: 'Resposta do cliente', manual: true },
  contact:          { label: 'Contato (ligação/conversa)', manual: true },
  note:             { label: 'Anotação', manual: true },
  message_sent:     { label: 'Mensagem enviada', manual: false },
  change_requested: { label: 'Ponto de mudança anotado', manual: false },
  change_delivered: { label: 'Ponto de mudança feito', manual: false },
  demo_published:   { label: 'Demo publicada', manual: false },
  demo_taken_down:  { label: 'Demo tirada do ar', manual: false },
  prompt_generated: { label: 'Prompt gerado', manual: false },
  project_delivered: { label: 'Projeto entregue', manual: false },
  folder_saved_drive: { label: 'Pasta salva no Drive', manual: false },
};

// Tipos de evento que contam como contato (além das mudanças de status acima)
const contactEventTypes = ['message_sent', 'client_response', 'contact'];

const refusalStages = [
  { key: 'antes_demo',  label: 'Antes de ver a demo' },
  { key: 'depois_demo', label: 'Depois de ver a demo' },
];

const refusalReasons = [
  { key: 'preco',         label: 'Preço', suggestRecontact: true },
  { key: 'sem_interesse', label: 'Sem interesse' },
  { key: 'ja_tem',        label: 'Já tem fornecedor ou site' },
  { key: 'sumiu',         label: 'Não respondeu (sumiu)' },
  { key: 'sem_motivo',    label: 'Negou sem apresentar motivo' },
  { key: 'agora_nao',     label: '"Agora não" (sem verba ou tempo)', suggestRecontact: true },
  { key: 'outro',         label: 'Outro' },
];

const templateTypes = [
  { key: 'primeiro_contato', label: 'Primeiro contato' },
  { key: 'envio_demo',       label: 'Envio da demo' },
  { key: 'reenvio',          label: 'Reenvio' },
  { key: 'valores',          label: 'Envio de valores' },
  { key: 'pos_venda',        label: 'Pós-venda' },
  { key: 'recontato',        label: 'Recontato' },
  { key: 'venda_extra',      label: 'Venda extra' },
];

const templateVariables = ['nome_negocio', 'cidade', 'link_demo', 'valor', 'nicho', 'validade_demo'];

// Gerador de prompts: tipos de campo e campos fixos (presentes em todo formulário)
const promptFieldTypes = [
  { key: 'short',   label: 'Texto curto' },
  { key: 'long',    label: 'Texto longo' },
  { key: 'options', label: 'Lista de opções' },
  { key: 'bool',    label: 'Sim / não' },
];

const promptFixedFields = [
  { key: 'nome_negocio',         label: 'Nome do negócio' },
  { key: 'nicho',                label: 'Nicho' },
  { key: 'cidade',               label: 'Cidade' },
  { key: 'endereco',             label: 'Endereço' },
  { key: 'whatsapp',             label: 'WhatsApp' },
  { key: 'cores',                label: 'Cores' },
  // logo e fotos: preenchidos sozinhos com o caminho relativo das imagens salvas
  // em [pasta do projeto]\fotos (ex.: "fotos/logo.png", "fotos/ (3 imagens)")
  { key: 'logo',                 label: 'Logo (imagem em fotos/)' },
  { key: 'fotos',                label: 'Fotos (imagens em fotos/)' },
  { key: 'estilo',               label: 'Estilo desejado' },
  { key: 'instagram',            label: 'Instagram (link)' },
  { key: 'site_atual',           label: 'Site atual (link, se tiver)' },
  { key: 'funcionalidade_extra', label: 'Funcionalidade extra (se tiver)' },
  { key: 'observacoes',          label: 'Observações' },
  { key: 'pasta_projeto',        label: 'Pasta do projeto' },
  { key: 'tipo_site',            label: 'Tipo de site' },
];

const demoStatuses = [
  { key: 'aguardando_envio', label: 'Link não enviado' },
  { key: 'no_ar',    label: 'No ar' },
  { key: 'expirada', label: 'Expirada' },
  { key: 'tirada',   label: 'Tirada do ar' },
];

const workTypes = [
  { key: 'demo',            label: 'Demo' },
  { key: 'negociacao',      label: 'Negociação' },
  { key: 'desenvolvimento', label: 'Desenvolvimento' },
  { key: 'alteracoes',      label: 'Alterações' },
  { key: 'suporte',         label: 'Suporte' },
];

const costCategories = [
  { key: 'dominio',    label: 'Domínio' },
  { key: 'taxa',       label: 'Taxa do cartão/link' },
  { key: 'ferramenta', label: 'Ferramenta' },
  { key: 'outro',      label: 'Outro' },
];

const paymentMethods = [
  { key: 'pix',    label: 'À vista (Pix)' },
  { key: 'cartao', label: 'Parcelado (cartão)' },
  { key: 'outro',  label: 'Outro' },
];

const paymentStatuses = [
  { key: 'pendente', label: 'Pendente' },
  { key: 'pago',     label: 'Pago' },
];

// Etapa da recusa sugerida conforme o status de onde o lead saiu (editável)
const refusalStageByStatus = {
  nao_contatado: 'antes_demo',
  aguardando_resposta: 'antes_demo',
  vai_olhar_demo: 'antes_demo',
  em_negociacao: 'depois_demo',
};

const rehireOptions = [
  { key: 'sim',    label: 'Sim' },
  { key: 'talvez', label: 'Talvez' },
  { key: 'nao',    label: 'Não' },
];

module.exports = {
  entity: { singular: 'lead', plural: 'leads' },
  statuses,
  statusKeys,
  contactStatuses,
  responseStatuses,
  openStatuses,
  protectedStatuses,
  sources,
  hasSiteOptions,
  eventTypes,
  contactEventTypes,
  refusalStages,
  refusalReasons,
  templateTypes,
  templateVariables,
  demoStatuses,
  promptFieldTypes,
  promptFixedFields,
  workTypes,
  costCategories,
  paymentMethods,
  paymentStatuses,
  refusalStageByStatus,
  rehireOptions,
};
