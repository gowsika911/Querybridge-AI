-- QueryBridge AI v3.2 — Central Multi-Tenant App DB Schema (Zone 1: APP_DB_URL)
-- Run once on your Neon Serverless Postgres (or central Postgres) SQL Editor.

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
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_chat_sessions (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES qb_users(id) ON DELETE CASCADE,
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
    thread_id TEXT NOT NULL REFERENCES qb_chat_sessions(id) ON DELETE CASCADE,
    session_label TEXT NOT NULL DEFAULT 'General Chat',
    route TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    citations_json TEXT NOT NULL DEFAULT '[]',
    tokens_used INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_user_artifacts (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES qb_users(id) ON DELETE CASCADE,
    thread_id TEXT REFERENCES qb_chat_sessions(id) ON DELETE SET NULL,
    folder_name TEXT NOT NULL DEFAULT 'exports',
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'text/plain',
    content_text TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qb_audit_events (
    id SERIAL PRIMARY KEY,
    company_id TEXT NOT NULL,
    user_id TEXT,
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
    filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_hash TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    doc_year INT,
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE (company_id, filename)
);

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
