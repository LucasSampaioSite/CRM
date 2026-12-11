# CRM de Leads

Mini-CRM pessoal para controlar leads de venda de sites. Roda localmente (Node + Express + SQLite).

## Como usar

1. Dê dois cliques no atalho **CRM de Leads** da área de trabalho (ele chama `iniciar-crm.vbs`). O CRM sobe **sem janela**, em segundo plano, e abre o navegador em `http://localhost:3210`. Na primeira vez, instala as dependências.
2. Fechar o navegador não desliga o CRM. Para desligar: **Configurações → Desligar o CRM** (ou dois cliques em `parar-crm.vbs`).

Se o CRM já estiver aberto, clicar no atalho de novo só abre o navegador.

- Saída do servidor (erros, avisos): `logs/crm.log`. Se o CRM não subir, esse arquivo abre sozinho no Bloco de Notas.
- `iniciar-crm.bat` faz o mesmo **com** a janela de comando, útil para ver erros na hora.
- Para recriar o atalho: botão direito em `iniciar-crm.vbs` → *Mostrar mais opções* → *Enviar para* → *Área de trabalho (criar atalho)*; nas propriedades, *Alterar ícone* → `crm.ico`.

O servidor reinicia sozinho quando o código do CRM é atualizado (modo *watch*). Se a tela mostrar "servidor desatualizado", feche a janela do CRM e abra de novo pelo atalho; se mostrar "página desatualizada", recarregue com Ctrl+F5.

## Configuração (`.env`)

Copie `.env.example` para `.env` e ajuste:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3210` | Porta local |
| `DB_PATH` | `data/crm.db` | Arquivo do banco |
| `BACKUP_DIR` | `data/backups` | Pasta do backup diário (pode ser OneDrive/Google Drive) |
| `BACKUP_KEEP` | `14` | Quantos backups diários manter |

## Backup

- Automático: um arquivo por dia (`crm-AAAA-MM-DD.db`) enquanto o CRM estiver aberto; mantém os últimos 14.
- Manual: *Configurações → Fazer backup agora*.
- Antes de aplicar uma atualização do banco, é feita uma cópia `crm-AAAA-MM-DD-pre-migracao.db`.
- **Restaurar:** feche o CRM, copie o backup desejado para `data/crm.db` (apague `crm.db-wal` e `crm.db-shm` se existirem) e abra de novo.

## Estrutura

```
server/
  config/app.js       configuração técnica (porta, caminhos, padrões)
  config/domain.js    vocabulário do negócio (status, origens, motivos...) ← adaptar aqui
  db/migrations/      schema em SQL numerado (nunca editar um já aplicado)
  core/               validação, datas, período, erros
  modules/<nome>/     um módulo por domínio: index.js (rotas), service.js, repository.js
public/
  js/views/           uma tela por arquivo
  js/components/      peças reutilizáveis (modal, linha do tempo, formulário do lead...)
  css/tokens.css      cores e tema claro/escuro
```

Para adaptar a outro uso, comece por `server/config/domain.js` e pela lista de nichos em *Configurações*.
