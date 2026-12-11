-- Dados iniciais (editáveis pela interface)

INSERT INTO niches (name, sort_order, created_at) VALUES
  ('Clínica',          1, datetime('now','localtime')),
  ('Odontologia',      2, datetime('now','localtime')),
  ('Floricultura',     3, datetime('now','localtime')),
  ('Padaria',          4, datetime('now','localtime')),
  ('Vidraçaria',       5, datetime('now','localtime')),
  ('Restaurante',      6, datetime('now','localtime')),
  ('Salão de beleza',  7, datetime('now','localtime')),
  ('Academia',         8, datetime('now','localtime')),
  ('Pet shop',         9, datetime('now','localtime')),
  ('Oficina mecânica',10, datetime('now','localtime')),
  ('Advocacia',       11, datetime('now','localtime')),
  ('Contabilidade',   12, datetime('now','localtime'));

INSERT INTO checklist_template (label, sort_order) VALUES
  ('Domínio configurado', 1),
  ('Teste no celular', 2),
  ('Botão de WhatsApp funcionando', 3),
  ('Ferramenta/calculadora testada', 4),
  ('Título e descrição para o Google', 5),
  ('Pagamento confirmado', 6),
  ('Acessos transferidos ao cliente', 7);
