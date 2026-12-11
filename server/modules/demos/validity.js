// Regra da validade da demo, num lugar só (usada pela aba Demo e pelas listas/funil).
// A contagem começa quando o link é enviado ao cliente:
//   1) data marcada à mão na demo (link_sent_at), se houver; senão
//   2) o que acontecer primeiro, a partir da publicação desta versão da demo:
//      - envio de mensagem do tipo "envio_demo" para o lead;
//      - mudança de status do lead para "Vai olhar a demo".
// Enquanto nada disso acontece, a demo não vence (expires_at = NULL).

const LINK_SENT_TYPE = 'envio_demo';
const LINK_SENT_STATUS = 'vai_olhar_demo';

const messageSql = (a) => `(
    SELECT MIN(ms.sent_at) FROM messages_sent ms
    WHERE ms.lead_id = ${a}.lead_id AND ms.template_type = '${LINK_SENT_TYPE}'
      AND substr(ms.sent_at, 1, 16) >= substr(${a}.published_at, 1, 16)
  )`;

const statusSql = (a) => `(
    SELECT MIN(le.occurred_at) FROM lead_events le
    WHERE le.lead_id = ${a}.lead_id AND le.type = 'status_change' AND le.to_status = '${LINK_SENT_STATUS}'
      AND substr(le.occurred_at, 1, 16) >= substr(${a}.published_at, 1, 16)
  )`;

// Primeiro entre mensagem e status (min() escalar devolve NULL se um lado for NULL)
const autoSql = (a) => `COALESCE(min(${messageSql(a)}, ${statusSql(a)}), ${messageSql(a)}, ${statusSql(a)})`;

// Expressão SQL da data de início, para uma tabela demos com o alias informado
const startSql = (a) => `COALESCE(${a}.link_sent_at, ${autoSql(a)})`;

// De onde veio a data de início: manual | mensagem | status | NULL
const sourceSql = (a) => `CASE
    WHEN ${a}.link_sent_at IS NOT NULL THEN 'manual'
    WHEN ${autoSql(a)} IS NULL THEN NULL
    WHEN ${messageSql(a)} = ${autoSql(a)} THEN 'mensagem'
    ELSE 'status' END`;

const expiresSql = (a) => `date(${startSql(a)}, '+' || ${a}.validity_days || ' days')`;

module.exports = { LINK_SENT_TYPE, LINK_SENT_STATUS, startSql, sourceSql, expiresSql };
