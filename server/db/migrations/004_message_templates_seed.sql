-- Modelos de mensagem de exemplo (edite ou exclua à vontade na tela Mensagens)
INSERT INTO message_templates (name, type, body, created_at, updated_at) VALUES
('Demo pronta (exemplo)', 'primeiro_contato',
'Olá! Tudo bem? Vi o perfil da {nome_negocio} aqui em {cidade} e preparei uma prévia de site para vocês, sem compromisso:
{link_demo}

{?validade_demo}A prévia fica no ar até {validade_demo}. {/validade_demo}Posso te contar como funciona?',
datetime('now','localtime'), datetime('now','localtime')),

('Reenvio curto (exemplo)', 'reenvio',
'Oi! Conseguiu dar uma olhada na prévia do site da {nome_negocio}?
{link_demo}',
datetime('now','localtime'), datetime('now','localtime')),

('Envio de valores (exemplo)', 'valores',
'Que bom que gostou! O site completo da {nome_negocio} fica em {valor}, com domínio configurado, botão de WhatsApp e 30 dias de suporte. Posso seguir?',
datetime('now','localtime'), datetime('now','localtime')),

('Recontato (exemplo)', 'recontato',
'Olá! Há um tempo conversamos sobre um site para a {nome_negocio}. Faz sentido retomarmos agora?',
datetime('now','localtime'), datetime('now','localtime'));
