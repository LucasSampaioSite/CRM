-- Pastas dos projetos: cópia no Drive (link ou caminho, opcional) e data em que
-- foi marcada como salva no Drive (dispensa o alerta "Pasta local pode ser apagada").
ALTER TABLE leads ADD COLUMN drive_path TEXT;
ALTER TABLE leads ADD COLUMN drive_saved_at TEXT;

-- Pasta base antiga ("Projetos", relativa e inutilizável): passa a valer o padrão,
-- [Documentos do usuário]\Projetos.
DELETE FROM settings WHERE key = 'projects_dir' AND value IN ('Projetos', '');
