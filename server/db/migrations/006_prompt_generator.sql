-- Gerador de prompts: blocos reutilizáveis, modelos por tipo de site, prompts gerados
-- e tipo de site do lead. Os modelos e blocos abaixo são exemplos (edite à vontade).

CREATE TABLE prompt_blocks (
  id          INTEGER PRIMARY KEY,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE prompt_templates (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  site_type    TEXT,
  description  TEXT,
  body         TEXT NOT NULL,
  fields_json  TEXT NOT NULL DEFAULT '{}',
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE generated_prompts (
  id             INTEGER PRIMARY KEY,
  lead_id        INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  template_id    INTEGER REFERENCES prompt_templates(id) ON DELETE SET NULL,
  template_name  TEXT,
  site_type      TEXT,
  values_json    TEXT NOT NULL DEFAULT '{}',
  text           TEXT NOT NULL,
  folder_path    TEXT,
  created_at     TEXT NOT NULL,
  event_id       INTEGER REFERENCES lead_events(id) ON DELETE SET NULL
);
CREATE INDEX idx_gen_prompts_lead ON generated_prompts(lead_id, created_at);

ALTER TABLE leads ADD COLUMN site_type TEXT;

INSERT INTO prompt_blocks (key, name, body, created_at, updated_at) VALUES
('contexto_do_negocio', 'Contexto do negócio', '## Sobre o negócio
- Nome: {nome_negocio}
- Segmento: {nicho}
- Cidade: {cidade}
- WhatsApp para contato: {whatsapp}
{?observacoes}- Observações: {observacoes}
{/observacoes}
## Identidade visual
{?cores}- Cores: {cores}
{/cores}{?logo}- Logo: arquivo em {logo}
{/logo}{?estilo}- Estilo desejado: {estilo}
{/estilo}{?instagram}- Analise o perfil do Instagram {instagram} e extraia a identidade visual: paleta de cores, estilo, tipo de foto e tom dos textos. Use isso como referência principal do visual e da linguagem.
{/instagram}{!cores}{!instagram}- Não há identidade visual definida: proponha uma paleta e um estilo adequados ao segmento e à cidade.
{/instagram}{/cores}
{?site_atual}## Site atual
O negócio já tem site: {site_atual}
Antes de começar, analise esse site e liste o que vale manter, o que deve melhorar e o que está desatualizado.
{/site_atual}
{?funcionalidade_extra}## Funcionalidade extra
Além do básico, o site precisa de: {funcionalidade_extra}
{/funcionalidade_extra}', datetime('now','localtime'), datetime('now','localtime')),
('requisitos_de_qualidade', 'Requisitos de qualidade', '## Requisitos de qualidade
- Mobile first: perfeito no celular, depois no desktop.
- Carregamento rápido: imagens otimizadas e nada de bibliotecas desnecessárias.
- Botão de WhatsApp sempre visível (link wa.me com mensagem pronta).
- SEO básico: title, meta description, títulos em hierarquia e texto alternativo nas imagens.
- Acessibilidade: bom contraste e áreas de toque confortáveis.
- Textos em português do Brasil, claros e no tom do negócio.', datetime('now','localtime'), datetime('now','localtime')),
('evitar', 'Evitar', '## Evitar
- Lorem ipsum e frases vagas ("o melhor da cidade", "qualidade e excelência").
- Inventar dados que não foram informados (preços, endereço, depoimentos, prêmios).
- Excesso de animações, carrosséis automáticos e pop-ups.
- Muitas fontes e cores: no máximo 2 fontes e uma paleta curta.
- Visual genérico de template: o site deve parecer feito para este negócio.', datetime('now','localtime'), datetime('now','localtime')),
('entrega', 'Entrega', '## Entrega
- Crie o projeto na pasta: {pasta_projeto}
- HTML, CSS e JavaScript puros, prontos para publicar no Netlify (sem etapa de build).
- Organize em index.html, css/, js/ e img/.
- Ao final, liste o que precisa ser trocado por conteúdo real (fotos, textos, logo).', datetime('now','localtime'), datetime('now','localtime'));

INSERT INTO prompt_templates (name, site_type, description, body, fields_json, created_at, updated_at) VALUES
('Site institucional', 'Site institucional', 'Apresenta o negócio, gera confiança e leva o visitante ao WhatsApp.', 'Você é um web designer e desenvolvedor front-end experiente. Crie um site institucional de uma página para o negócio abaixo.

{{contexto_do_negocio}}

## Objetivo
Apresentar o negócio, transmitir confiança e levar o visitante a chamar no WhatsApp.

## Seções
{secoes}

{?diferenciais}## Diferenciais
{diferenciais}
{/diferenciais}
{{requisitos_de_qualidade}}

{{evitar}}

{{entrega}}', '{"secoes":{"label":"Seções do site","type":"long","required":true,"default":"Topo com chamada principal\nSobre o negócio\nServiços\nDepoimentos\nLocalização e horário\nContato"},"diferenciais":{"label":"Diferenciais do negócio","type":"long","required":false,"default":""}}', datetime('now','localtime'), datetime('now','localtime')),
('Landing page de vendas', 'Landing page de vendas', 'Uma página focada em vender um produto ou serviço específico.', 'Você é um especialista em landing pages de conversão. Crie uma landing page de vendas para o negócio abaixo.

{{contexto_do_negocio}}

## O que vender
- Produto/serviço: {produto}
{?publico_alvo}- Público-alvo: {publico_alvo}
{/publico_alvo}{?preco}- Preço/condição: {preco}
{/preco}
## Oferta
{oferta}

## Estrutura
Chamada forte no topo, benefícios, prova social, quebra de objeções, perguntas frequentes e chamada final para {acao}.

{{requisitos_de_qualidade}}

{{evitar}}

{{entrega}}', '{"produto":{"label":"Produto ou serviço","type":"short","required":true,"default":""},"oferta":{"label":"Oferta / argumento principal","type":"long","required":true,"default":""},"publico_alvo":{"label":"Público-alvo","type":"short","required":false,"default":""},"preco":{"label":"Preço ou condição","type":"short","required":false,"default":""},"acao":{"label":"Ação desejada","type":"options","required":true,"options":["chamar no WhatsApp","agendar um horário","fazer o pedido"],"default":"chamar no WhatsApp"}}', datetime('now','localtime'), datetime('now','localtime')),
('Landing page de divulgação', 'Landing page de divulgação', 'Divulga uma campanha, evento, novidade ou promoção.', 'Você é um web designer experiente. Crie uma landing page de divulgação para o negócio abaixo.

{{contexto_do_negocio}}

## O que divulgar
{campanha}
{?periodo}
Período: {periodo}
{/periodo}
## Objetivo
Fazer o visitante {acao}.

{{requisitos_de_qualidade}}

{{evitar}}

{{entrega}}', '{"campanha":{"label":"Campanha, evento ou novidade","type":"long","required":true,"default":""},"periodo":{"label":"Período / data","type":"short","required":false,"default":""},"acao":{"label":"Ação desejada","type":"options","required":true,"options":["chamar no WhatsApp","fazer uma reserva","visitar o local","seguir no Instagram"],"default":"chamar no WhatsApp"}}', datetime('now','localtime'), datetime('now','localtime')),
('Catálogo / cardápio', 'Catálogo / cardápio', 'Lista de produtos, serviços ou cardápio com pedido pelo WhatsApp.', 'Você é um web designer experiente. Crie um site no formato {formato} para o negócio abaixo.

{{contexto_do_negocio}}

## Conteúdo
Categorias e itens:
{categorias}

{?mostrar_precos}Mostre os preços de cada item.
{/mostrar_precos}{!mostrar_precos}Não mostre preços; use "consulte" com botão para o WhatsApp.
{/mostrar_precos}{?pedido_whatsapp}Cada item deve ter um botão que abre o WhatsApp com a mensagem do pedido já preenchida.
{/pedido_whatsapp}
{{requisitos_de_qualidade}}

{{evitar}}

{{entrega}}', '{"formato":{"label":"Formato","type":"options","required":true,"options":["cardápio","catálogo de produtos","lista de serviços"],"default":"cardápio"},"categorias":{"label":"Categorias e itens","type":"long","required":true,"default":""},"mostrar_precos":{"label":"Mostrar preços?","type":"bool","required":false,"default":"sim"},"pedido_whatsapp":{"label":"Pedido pelo WhatsApp em cada item?","type":"bool","required":false,"default":"sim"}}', datetime('now','localtime'), datetime('now','localtime'));
