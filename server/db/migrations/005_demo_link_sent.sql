-- Validade da demo passa a contar a partir do envio do link (mensagem "Envio da demo").
ALTER TABLE demos ADD COLUMN link_sent_at TEXT;

-- Demos já cadastradas mantêm a contagem que tinham (a partir da publicação)
UPDATE demos SET link_sent_at = published_at;

INSERT INTO message_templates (name, type, body, created_at, updated_at) VALUES
('Envio da demo (padrão)', 'envio_demo',
'Olá! Como combinado, segue a prévia do site da {nome_negocio}:
{link_demo}

{?validade_demo}Ela fica no ar até {validade_demo}. {/validade_demo}Dá uma olhada com calma e me conta o que achou!',
datetime('now','localtime'), datetime('now','localtime'));
