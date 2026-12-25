-- QueryBridge AI v3.2 — Central Unified Neon Serverless Postgres Schema (Zone 1: APP_DB_URL)
-- Run once on your Neon Serverless Postgres SQL Editor (and kept idempotently synced by backend).

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS qb_companies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'standard',
    monthly_token_limit INT NOT NULL DEFAULT 1000000,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_users (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL REFERENCES qb_companies(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT '',
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_chat_sessions (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES qb_users(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT 'New Chat',
    db_fingerprint TEXT,
    is_db_connected BOOLEAN NOT NULL DEFAULT TRUE,
    last_active_at TIMESTAMP DEFAULT NOW(),
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_chats (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    thread_id TEXT NOT NULL REFERENCES qb_chat_sessions(id) ON DELETE CASCADE,
    session_label TEXT NOT NULL DEFAULT 'General Chat',
    route TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    attached_files_json TEXT NOT NULL DEFAULT '[]',
    citations_json TEXT NOT NULL DEFAULT '[]',
    tokens_used INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_user_artifacts (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES qb_users(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    thread_id TEXT REFERENCES qb_chat_sessions(id) ON DELETE SET NULL,
    folder_name TEXT NOT NULL DEFAULT 'exports',
    filename TEXT NOT NULL,
    file_format TEXT NOT NULL DEFAULT 'TXT',
    mime_type TEXT NOT NULL DEFAULT 'text/plain',
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    file_size_label TEXT NOT NULL DEFAULT '0 B',
    has_raw_file BOOLEAN NOT NULL DEFAULT FALSE,
    file_data BYTEA,
    content_text TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_audit_events (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    route TEXT,
    storage_scope TEXT,
    status TEXT NOT NULL,
    latency_ms INT NOT NULL DEFAULT 0,
    tokens_used INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_documents (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL DEFAULT 'anonymous',
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_format TEXT NOT NULL DEFAULT '',
    file_hash TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    doc_year INT,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    file_size_label TEXT NOT NULL DEFAULT '0 B',
    row_count INT,
    ocr_pages INT NOT NULL DEFAULT 0,
    has_raw_file BOOLEAN NOT NULL DEFAULT FALSE,
    file_data BYTEA,
    full_text_preview TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS qb_documents_company_user_fn_idx
    ON qb_documents (company_id, user_id, filename);

CREATE TABLE IF NOT EXISTS qb_chunks (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    doc_id INT NOT NULL REFERENCES qb_documents(id) ON DELETE CASCADE,
    page_number INT NOT NULL DEFAULT 1,
    chunk_index INT NOT NULL,
    content TEXT NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
    embedding vector(384)
);

CREATE INDEX IF NOT EXISTS qb_chunks_vec_idx ON qb_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS qb_chunks_tsv_idx ON qb_chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS qb_events_company_idx ON qb_audit_events (company_id, created_at DESC);

ALTER TABLE qb_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE qb_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE qb_user_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE qb_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE qb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE qb_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_sessions ON qb_chat_sessions;
CREATE POLICY tenant_sessions ON qb_chat_sessions USING (company_id = current_setting('app.current_company_id', true));

DROP POLICY IF EXISTS tenant_chats ON qb_chats;
CREATE POLICY tenant_chats ON qb_chats USING (company_id = current_setting('app.current_company_id', true));

DROP POLICY IF EXISTS tenant_artifacts ON qb_user_artifacts;
CREATE POLICY tenant_artifacts ON qb_user_artifacts USING (company_id = current_setting('app.current_company_id', true));

DROP POLICY IF EXISTS tenant_events ON qb_audit_events;
CREATE POLICY tenant_events ON qb_audit_events USING (company_id = current_setting('app.current_company_id', true));

DROP POLICY IF EXISTS tenant_docs ON qb_documents;
CREATE POLICY tenant_docs ON qb_documents USING (company_id = current_setting('app.current_company_id', true));

DROP POLICY IF EXISTS tenant_chunks ON qb_chunks;
CREATE POLICY tenant_chunks ON qb_chunks USING (company_id = current_setting('app.current_company_id', true));

-- Human-readable views for Neon Console inspection
CREATE OR REPLACE VIEW v_users_overview AS
SELECT
    u.id AS user_id,
    COALESCE(NULLIF(u.full_name, ''), split_part(u.email, '@', 1)) AS user_name,
    u.email AS user_email,
    u.company_id,
    u.role,
    u.password_hash,
    (SELECT COUNT(*) FROM qb_chat_sessions s WHERE s.user_id = u.id) AS total_chats,
    (SELECT COUNT(*) FROM qb_chats c WHERE c.user_id = u.id) AS total_messages,
    (SELECT COUNT(*) FROM qb_documents d WHERE d.user_id = u.id) AS uploaded_documents,
    (SELECT COUNT(*) FROM qb_user_artifacts a WHERE a.user_id = u.id) AS generated_documents,
    u.created_at
FROM qb_users u
ORDER BY u.created_at DESC;

CREATE OR REPLACE VIEW v_conversations_readable AS
SELECT
    c.id AS message_id,
    COALESCE(NULLIF(c.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
    COALESCE(NULLIF(c.user_email, ''), u.email, '') AS user_email,
    c.company_id,
    c.thread_id,
    COALESCE(s.title, c.session_label) AS chat_title,
    c.route,
    c.question,
    c.answer,
    c.attached_files_json,
    c.citations_json,
    c.tokens_used,
    c.created_at
FROM qb_chats c
LEFT JOIN qb_users u ON u.id = c.user_id
LEFT JOIN qb_chat_sessions s ON s.id = c.thread_id
ORDER BY c.id DESC;

CREATE OR REPLACE VIEW v_uploaded_documents_readable AS
SELECT
    d.id AS doc_id,
    COALESCE(NULLIF(d.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
    COALESCE(NULLIF(d.user_email, ''), u.email, '') AS user_email,
    d.company_id,
    d.filename,
    COALESCE(NULLIF(d.file_format, ''), UPPER(d.file_type)) AS file_format,
    d.file_size_bytes,
    COALESCE(NULLIF(d.file_size_label, ''), d.file_size_bytes::TEXT || ' B') AS file_size_label,
    d.has_raw_file,
    d.r2_object_key,
    d.row_count,
    d.ocr_pages,
    (SELECT COUNT(*) FROM qb_chunks ch WHERE ch.doc_id = d.id) AS vector_chunks,
    d.full_text_preview,
    d.updated_at
FROM qb_documents d
LEFT JOIN qb_users u ON u.id = d.user_id
ORDER BY d.updated_at DESC;

CREATE OR REPLACE VIEW v_generated_documents_readable AS
SELECT
    a.id AS artifact_id,
    COALESCE(NULLIF(a.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
    COALESCE(NULLIF(a.user_email, ''), u.email, '') AS user_email,
    a.company_id,
    a.thread_id,
    COALESCE(s.title, a.folder_name) AS source_chat,
    a.filename,
    a.file_format,
    a.mime_type,
    a.file_size_bytes,
    a.file_size_label,
    a.has_raw_file,
    a.r2_object_key,
    LEFT(a.content_text, 400) AS answer_preview,
    a.created_at
FROM qb_user_artifacts a
LEFT JOIN qb_users u ON u.id = a.user_id
LEFT JOIN qb_chat_sessions s ON s.id = a.thread_id
ORDER BY a.id DESC;
