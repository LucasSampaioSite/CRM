# CLAUDE.md — CRM de Leads

Mini-CRM **pessoal e local** para controlar leads de **venda de sites**: da prospecção até o pós-venda, passando por demo, negociação, desenvolvimento do projeto, horas, custos e metas. Uma pessoa só usa; roda no próprio PC (Windows) e só escuta em `127.0.0.1`.

Stack: **Node ≥ 20 + Express 5 + SQLite (better-sqlite3)** no servidor; **HTML/CSS/JS puro com ES modules** no navegador (sem build, sem framework). Chart.js e a fonte Inter são servidos localmente de `node_modules`. Upload de imagens com multer.

Toda a interface, os comentários e as mensagens de erro são em **português**. Mantenha assim.

---

## Regras de trabalho (importante)

- **Nunca apague nem altere `data/`** (`crm.db`, `crm.db-wal`, `crm.db-shm`, `backups/`, `uploads/`). É o banco real com dados de clientes.
- Para testar, use outro banco e outra porta: `DB_PATH`/`BACKUP_DIR` apontando para uma pasta temporária e `PORT=3299`; defina `CRM_NO_BROWSER=1` para não abrir navegador/Explorador/VS Code. Sempre derrube o servidor de teste no fim.
- O CRM real roda em segundo plano na porta **3210** (modo watch). Não encerre esse processo; se precisar, peça ao usuário para desligar (Configurações → Desligar o CRM).
- O projeto é feito **em etapas**: ao terminar uma etapa, parar e esperar o usuário testar/aprovar. Não implementar ideias novas sem aval.
- Ao mudar qualquer rota/contrato da API: incrementar `apiVersion` em [server/config/app.js](server/config/app.js) **e** `API_VERSION` em [public/js/app.js](public/js/app.js) (os dois precisam ser iguais; a tela avisa "servidor/página desatualizada" quando diferem).
- Mudança de banco = **nova migração** `server/db/migrations/NNN_nome.sql`. Nunca editar uma migração já aplicada.
- Não há testes automatizados no repositório nem git.

---

## Como rodar

| Forma | O que faz |
|---|---|
| Atalho **CRM de Leads** (área de trabalho) → `iniciar-crm.vbs` | Instala dependências na 1ª vez, roda `node server/launch.js --background` sem janela, abre `http://localhost:3210`. Log em `logs/crm.log` (abre no Bloco de Notas se o servidor não subir). |
| `iniciar-crm.bat` | Mesmo, mas com janela de comando (para ver erros). |
| `parar-crm.vbs` | Desliga o CRM (`POST /api/meta/shutdown` com header `X-CRM: 1`). |
| `npm start` | `node server/index.js` direto. `--open` abre o navegador. |
| `npm run dev` | `node --watch server/index.js`. |

[server/launch.js](server/launch.js): se o CRM já responde em `/api/meta`, só abre o navegador; senão sobe `server/index.js` com `--watch-path=server` (reinicia sozinho quando o código muda) e abre o navegador quando estiver no ar.

### Configuração (`.env`, ver `.env.example`)
O `.env` só é lido quando o servidor sobe. O modo watch só observa `server/`: depois de mudar o `.env`, reinicie o CRM (ou salve qualquer arquivo de `server/`).

`PORT` (3210), `DB_PATH` (`data/crm.db`), `BACKUP_DIR` (`data/backups`; no `.env` do usuário: `G:\Meu Drive\Backups-CRM`, Google Drive), `BACKUP_KEEP` (14), `PROJECTS_DIR` (pasta base dos projetos; se vazio, `[Documentos do usuário]\Projetos`, detectado pelo Windows — hoje `C:\Users\lucas\OneDrive\Documentos\Projetos`; o valor salvo em Configurações tem prioridade), `GOOGLE_PLACES_KEY` / `ANTHROPIC_API_KEY` (fase 2, ainda não usados).

---

## Estrutura

```
iniciar-crm.vbs / .bat, parar-crm.vbs, crm.ico   inicialização no Windows
server/
  index.js            aplica migrações (backup antes, se houver pendentes), registra módulos, sobe o Express
  launch.js           inicializador (watch, log, abrir navegador)
  config/app.js       configuração técnica: porta, caminhos, apiVersion, padrões (validade demo 7d, suporte 30d...)
  config/domain.js    VOCABULÁRIO DO NEGÓCIO: status, origens, motivos de recusa, tipos de mensagem,
                      tipos de evento, tipos de horas, categorias de custo... (vai ao front via GET /api/meta)
  core/               validate.js (validação declarativa), errors.js (HttpError + handler), projectFolder.js (nome padrão da pasta do projeto), dates.js
                      (datas locais ISO sem fuso), period.js (filtro de período), contact.js (telefone/e-mail/Instagram)
  db/connection.js    better-sqlite3, WAL, foreign_keys ON
  db/migrate.js       aplica migrations/NNN_*.sql em ordem (tabela schema_migrations)
  db/migrations/      001 schema completo, 002 seed, 003 e-mail do lead, 004 modelos de mensagem,
                      005 demos.link_sent_at, 006 gerador de prompts, 007 leads.drive_path/drive_saved_at, 008 leads.address
  lib/system.js       abrir navegador, pasta no Explorador, pasta no VS Code, pasta Documentos real (Windows)
  modules/<nome>/     um módulo por domínio: index.js exporta { name, mount, router, start? };
                      service.js / repository.js quando há regra ou SQL maior
public/
  index.html          casca da SPA
  js/app.js           bootstrap, menu lateral, roteamento por hash (#/leads/12 etc.)
  js/api.js           wrapper de fetch para /api
  js/state.js         metadados do domínio (de /api/meta) e tema claro/escuro
  js/views/           uma tela por arquivo; leadTabs/ e projectTabs/ são as abas
  js/components/      peças reutilizáveis (modal, linha do tempo, formulário do lead, gráficos, cronômetro...)
  js/lib/template.js  motor de modelos de texto (mensagens e prompts)
  css/tokens.css      cores/tema; base, layout, components
data/                 banco, backups, uploads (miniaturas) — NÃO MEXER
logs/crm.log          saída do servidor em segundo plano
```

Para adicionar um módulo: criar `server/modules/<nome>/index.js` e incluí-lo na lista `modules` em [server/index.js](server/index.js).

### Convenções
- Dinheiro em **centavos** (INTEGER). Datas em texto ISO **local** `YYYY-MM-DDTHH:MM:SS` ou `YYYY-MM-DD` (use `core/dates.js`, nunca `toISOString`).
- Chaves (`key`) do domínio são gravadas no banco: só renomeie os `label`.
- Toda mudança de status passa por `changeStatus()` em [server/modules/leads/service.js](server/modules/leads/service.js), que grava evento na linha do tempo e roda ganchos de outros módulos (deals, refusals...) na mesma transação.
- WhatsApp é guardado só com dígitos + DDD (10/11 dígitos); Instagram sem `@`.
- Leads em `fechado`, `recusado`, `concluido` não podem ser excluídos (só arquivados).

---

## Modelo de negócio

**Status do lead (funil):** Não contatado → Contatado–aguardando resposta → Vai olhar a demo → Em negociação → **Fechado** → **Concluído**; ou **Recusado** a qualquer momento.
- Sair de "aguardando resposta" para demo/negociação/fechado registra automaticamente "resposta do cliente".
- **Fechado** pede valor final, forma de pagamento, parcelas, dias de suporte (tabela `deals`).
- **Recusado** pede etapa (antes/depois da demo), motivo e data de recontato (sugere +3 meses para "preço" e "agora não"). Histórico 1:N em `refusals` — o cliente pode voltar.
- Fechado/Recusado pedem preencher os **aprendizados**.

**Linha do tempo** (`lead_events`): base de todas as métricas de tempo. Datas editáveis (para registrar depois do acontecido).

**Demo** (`demos`): link publicado (Netlify etc.), várias versões por lead. Validade de 7 dias contada a partir do **envio do link** — regra única em [server/modules/demos/validity.js](server/modules/demos/validity.js): data manual (`link_sent_at`) tem prioridade; senão vale o primeiro entre mensagem do tipo `envio_demo` e mudança de status para "Vai olhar a demo", após a publicação. Sem isso, a demo não vence.

**Mensagens**: modelos com variáveis; o texto final é montado no navegador e o envio é registrado (abrir no WhatsApp registra automaticamente). Sintaxe ([public/js/lib/template.js](public/js/lib/template.js)):
`{variavel}`, `{?var}…{/var}` (só se tiver valor), `{!var}…{/var}` (só se vazio). Variáveis: `nome_negocio, cidade, link_demo, valor, nicho, validade_demo` (para adicionar: `domain.templateVariables` + [public/js/components/leadVariables.js](public/js/components/leadVariables.js)).
Desempenho por modelo ([server/modules/messages/stats.js](server/modules/messages/stats.js)): taxa de resposta e de fechamento (crédito ao modelo do primeiro envio).

**Gerador de prompts**: modelos por tipo de site + blocos reutilizáveis `{{chave_do_bloco}}`, campos fixos (`domain.promptFixedFields`: nome, nicho, cidade, endereço, whatsapp, cores, logo, fotos, estilo, pasta do projeto...) e campos extras (texto curto/longo, opções, sim/não). Prompt gerado vira evento na linha do tempo. Tela em [public/js/views/prompts.js](public/js/views/prompts.js); regras em [public/js/components/promptLib.js](public/js/components/promptLib.js).
- **Endereço** `{endereco}`: vem de `leads.address` (campo opcional do cadastro). Se editado no gerador, pergunta (ao sair do campo) se deve atualizar o lead.
- **Logo** `{logo}` e **Fotos** `{fotos}`: campos de imagem ([public/js/components/imageField.js](public/js/components/imageField.js): colar com Ctrl+V no campo com foco ou sob o mouse, arrastar e soltar, ou escolher; miniaturas com remover). Só com lead selecionado. As imagens ficam no navegador e são gravadas ao **"Copiar e salvar no lead"** (`POST /leads/:id/folder/images`, antes de registrar o prompt) em `[pasta do projeto]\fotos\` — cria a pasta do projeto e `fotos\` se faltarem e vincula a pasta ao lead.
  - Logo: `fotos/logo.[extensão original]`; se já houver um logo diferente, o antigo vira `logo-anterior-NN.[ext]` (nada é apagado; o mesmo arquivo reenviado não muda nada). `{logo}` = `fotos/logo.png` (caminho relativo); sem logo novo, usa o que já está na pasta.
  - Fotos: `fotos/foto-01.[ext]`, `foto-02`... a partir do próximo número livre (nunca sobrescreve). `{fotos}` = `fotos/ (N imagens)` com N = fotos na pasta (já existentes + novas); vazia se não houver.
  - `logo` e `fotos` não vêm do último prompt (`CARRY_OVER`): vêm dos arquivos (`GET /leads/:id/folder/images`).
  - Os modelos já cadastrados só usam `{endereco}` e `{fotos}` se o texto deles incluir essas variáveis.

**Projeto** (área separada do comercial): um lead "tem projeto" a partir do primeiro contato (Aguardando resposta em diante: a demo começa a ser produzida), ou se já teve pasta, demo, horas, pontos de mudança ou prompt (regra `hasProject` em [server/modules/projects/index.js](server/modules/projects/index.js)). Fases (`phaseOf`, na ordem): **Demo** (aguardando resposta, vai olhar a demo) → **Em desenvolvimento** (em negociação; fechado ainda não entregue) → **Suporte** (entregue e com o suporte correndo, esteja o lead Fechado ou já Concluído; um Fechado com suporte vencido continua aqui até ser movido para Concluído, com botão "Mover para Concluído") → **Concluído** (status Concluído e suporte encerrado, ou sem entrega registrada); ou **Recusado**. O usuário costuma mudar o status para Concluído antes de marcar a entrega, por isso a fase olha a entrega e a data, não só o status.
**Suporte conta a partir da ENTREGA** (`deals.delivered_at` + `support_days`, padrão 30); sem entrega, usa `completed_at`; se nenhum, `support_until` é NULL ("começa na entrega"). Expressão única `SUPPORT_UNTIL_SQL` em [server/modules/leads/repository.js](server/modules/leads/repository.js) (usada também por deals). Os alertas de suporte encerrado, depoimento e pasta local dependem dela. Inclui pasta local (criar/abrir no Explorador/VS Code), cópia no Drive, repositório, miniatura, aprendizados, **pontos de mudança** (com prazo opcional), **checklist de entrega** (modelo padrão editável), marcar como entregue, **horas** (cronômetro — só um rodando no CRM todo — ou registro manual, por tipo: demo, negociação, desenvolvimento, alterações, suporte; valem em **qualquer status**, inclusive "Não contatado", pois às vezes a demo é montada antes do primeiro contato; tipo sugerido por status em `TYPE_BY_STATUS`, [public/js/views/projectTabs/hoursTab.js](public/js/views/projectTabs/hoursTab.js)) e prompts gerados.

**Pastas dos projetos**:
- Pasta base = configuração `projects_dir` (Configurações; vazio = padrão `Documentos\Projetos`, ver `config.projectsDir`).
- Padrão: `[pasta base]\[Nicho]\[AAAA-MM]_[nome-do-negocio]` — sem acentos, espaços ou caracteres especiais (viram hífen); o nicho mantém maiúsculas (`Salao-de-Beleza`), o nome fica minúsculo (`2026-12_padaria-sao-joao`); sem nicho → `Sem-nicho`; AAAA-MM = mês em que a pasta é calculada.
- A regra existe em DOIS lugares que precisam ficar iguais: [server/core/projectFolder.js](server/core/projectFolder.js) ("Criar pasta") e `projectFolder()` em [public/js/components/promptLib.js](public/js/components/promptLib.js) (variável `{pasta_projeto}` do gerador de prompts).
- "Criar pasta" (`POST /leads/:id/folder/create`): usa a pasta já informada no lead ou, se não houver, a padrão; cria a do nicho se faltar; se a pasta já existir, **não mexe nela**, só vincula ao lead (`existed: true`).
- Cópia no Drive: `leads.drive_path` (link ou caminho, opcional) e `leads.drive_saved_at`. "Já salvei no Drive" (`POST /leads/:id/folder/drive-saved`, diálogo em [public/js/components/driveDialog.js](public/js/components/driveDialog.js)) grava a data, registra o evento `folder_saved_drive` na linha do tempo e dispensa o alerta; `DELETE` desfaz (apaga o último evento desse tipo).
- **O CRM nunca apaga pastas locais**, só avisa.

**Pós-venda**: depoimento (pedido, texto, autorização), "fecharia mais projetos?" (sim/talvez/não), venda extra (data sugerida +3 meses ao concluir, ideias).

**Financeiro** ([server/modules/finance/service.js](server/modules/finance/service.js)): faturamento pela data de fechamento; custos avulsos ou recorrentes mensais (por projeto ou gerais); lucro; ticket médio; valor da hora = lucro ÷ horas (todas, inclusive de leads perdidos); meta mensal (herda a do último mês com meta) com "faltam N projetos" (meta restante ÷ ticket médio).

**Dashboard / analytics** ([server/modules/analytics/service.js](server/modules/analytics/service.js)): coorte = leads criados no período; funil com taxa de passagem (pular etapa conta como ter passado); conversão = fechados ÷ contatados, por nicho/cidade/origem/tipo de site; recusas por motivo/etapa; tempos médios (resposta, fechamento, tempo em cada etapa); melhor modelo de mensagem.

**Alertas** ([server/modules/alerts/service.js](server/modules/alerts/service.js)), calculados na hora, com "adiar" (`alert_snoozes`): cronômetro esquecido (>4h), pontos de mudança com prazo, demos expiradas/a expirar, reenviar mensagem (3 dias sem resposta), suporte encerrado → mover para Concluído, pagamento pendente, recontato chegando, depoimento a pedir, venda extra chegando, aprendizados não preenchidos, **pasta local pode ser apagada** (fechado/concluído com pasta existente no disco e sem `drive_saved_at`, a partir de 30 dias após o fim do suporte = `delivered_at + support_days + 30`; texto "Projeto [nome] encerrado há N dias. Se já estiver salvo no Drive, a pasta local pode ser apagada."; botões Abrir pasta / Já salvei no Drive / Adiar).

**Backup** ([server/modules/backup/service.js](server/modules/backup/service.js)): automático 1×/dia (`crm-AAAA-MM-DD.db`, via `VACUUM INTO`, grava `.tmp` e renomeia), mantém 14; manual em Configurações; `crm-AAAA-MM-DD-pre-migracao.db` antes de migrações (guarda os 3 últimos). Restaurar: desligar o CRM, copiar o backup para `data/crm.db`, apagar `-wal`/`-shm`, abrir de novo.

---

## Telas (menu lateral) e como usar

| Rota | Tela | Uso |
|---|---|---|
| `#/dashboard` | Dashboard | Painel de alertas (agrupado, com Adiar e atalho para a aba certa), resumo, meta do mês, financeiro, funil, tempos, conversões, recusas, modelos. Filtro de período (mês, 30 dias, tudo, personalizado). |
| `#/leads` | Leads | Lista com busca, filtros, abas por status, ordenação; botão de novo lead. |
| `#/leads/:id` | Lead (comercial) | Abas: Visão geral (formulário), Linha do tempo, Demo, Mensagens (escolher modelo → copiar/abrir no WhatsApp), Fechamento (deal + custos + resultado), Pós-venda. Cabeçalho: botão de mudar status, "Iniciar/Parar cronômetro" (qualquer status) e "Horas" (vai para Projeto → Horas). |
| `#/funil` | Funil (kanban) | Uma coluna por status; arrastar o card, soltar na barra de destinos, ou "Mover para…". "Ajustar à tela". |
| `#/projetos`, `#/projetos/:id` | Projetos | Abas por fase (Demo, Em desenvolvimento, Suporte, Concluídos, Recusados, Todos). Desenvolvimento: Visão geral (pasta — Criar pasta/Abrir/VS Code —, cópia no Drive e "Já salvei no Drive", repositório, miniatura, aprendizados), Pontos de mudança, Checklist e entrega, Horas, Prompts. |
| `#/concluidos` | Concluídos | Clientes concluídos, depoimentos e oportunidades de venda extra ("sim/talvez" primeiro). |
| `#/recusados` | Recusados | Arquivo de recusas com motivo, etapa, recontato e aprendizados. |
| `#/mensagens` | Mensagens | Cadastro de modelos (editor com prévia ao vivo) e desempenho por modelo/nicho. |
| `#/prompts` | Prompts | Gerar prompt (formulário + prévia; endereço, logo e fotos com colar/arrastar/escolher), modelos por tipo de site, blocos reutilizáveis. |
| `#/financeiro` | Financeiro | Indicadores, meta mensal e histórico meta × realizado, resultado por projeto, nicho/tipo de site, horas, custos. |
| `#/config` | Configurações | Nichos (editar/ordenar), backup, pasta base dos projetos, checklist padrão, tema claro/escuro, **Desligar o CRM**. |

Um indicador do cronômetro aparece na barra superior em qualquer tela enquanto houver sessão de horas rodando.

---

## API (todas sob `/api`, JSON)

- `meta`: `GET /meta` (vocabulário + apiVersion), `POST /meta/shutdown` (header `X-CRM: 1`)
- `niches`: `GET/POST /niches`, `PATCH/DELETE /niches/:id`, `PUT /niches/order`
- `leads`: `GET /leads`, `GET /leads/cities`, `GET/PATCH/DELETE /leads/:id`, `POST /leads`, `POST /leads/:id/status`
- `timeline`: `GET/POST /leads/:id/events`, `PATCH/DELETE /events/:id`
- `deals`: `GET/PATCH /leads/:id/deal`
- `refusals`: `GET /refusals`, `GET /leads/:id/refusals`, `PATCH /refusals/:id`
- `demos`: `GET/POST /leads/:id/demos`, `PATCH/DELETE /demos/:id`, `POST /demos/:id/take-down|restore`
- `messages`: `/message-templates` (CRUD), `GET/POST /leads/:id/messages`, `DELETE /messages/:id`, `GET /message-stats`
- `prompts`: `/prompt-blocks`, `/prompt-templates` (CRUD), `GET /site-types`, `GET/POST /leads/:id/prompts`, `DELETE /prompts/:id`
- `project`: `/leads/:id/folder` (GET — traz `suggested` quando não há pasta —, `create`, `open`, `vscode`), `POST/DELETE /leads/:id/folder/drive-saved`, `GET/POST /leads/:id/folder/images` (logo/fotos em fotos/; multipart `logo`, `fotos[]`, `folder_path`), `POST/DELETE /leads/:id/thumbnail`
- `work`: `GET/POST /leads/:id/work`, `GET /work/running`, `POST /leads/:id/work/start`, `POST /work/:id/stop`, `PATCH/DELETE /work/:id`
- `delivery`: `/leads/:id/changes`, `/changes/:id`, `/leads/:id/checklist`, `/checklist/:id`, `GET/PUT /checklist-template`, `POST/DELETE /leads/:id/deliver`
- `postsale`: `GET/PUT /leads/:id/postsale`
- `projects`: `GET /projects`, `/projects/in-progress`, `/projects/completed`, `/projects/:id`
- `finance`: `GET /finance`, `/costs` (CRUD), `GET /goals`, `PUT/DELETE /goals/:month`, `GET /leads/:id/finance`
- `analytics`: `GET /dashboard`
- `alerts`: `GET /alerts`, `POST/DELETE /alerts/snooze`
- `settings`: `GET/PATCH /settings` (chaves conhecidas: `projects_dir`; valor vazio = padrão)
- `backup`: `GET /backup`, `POST /backup/run`

---

## Fase 2 (preparada, não implementada)
Tabelas `prospect_results` (busca de negócios via Google Places) e `site_analyses` (análise de site com IA) já existem no schema; `config.phase2.enabled = false`.

Para adaptar o CRM a outro uso, comece por [server/config/domain.js](server/config/domain.js) e pela lista de nichos em Configurações.
