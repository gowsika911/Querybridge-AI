export const FEATURE_MODES = [
  {
    id: 'hybrid',
    label: 'Hybrid SQL + Docs',
    tag: 'Cross-Source Join',
    prompt: 'Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf',
    engine: 'AST Guard + Vector RAG',
    query: 'SELECT region, SUM(revenue) AS rev, SUM(margin) AS net_margin FROM sales_q4 GROUP BY region LIMIT 50;',
    answer: 'North America margin climbed +4.2% QoQ ($4.20M revenue), matching commentary on Q4_Board_Deck.pdf (Page 4).',
    badge: 'Cited · Page 4 + Live DB',
  },
  {
    id: 'ocr',
    label: 'Scanned PDF OCR',
    tag: 'RapidOCR 200 DPI',
    prompt: 'Extract notice windows and renewal clauses from Vendor_MSA.pdf',
    engine: 'Empty Supabase Vector Store',
    query: '-- Page-indexed semantic + keyword chunk retrieval (no table mutation)',
    answer: 'CloudCore Analytics renews automatically on May 18 unless written notice is sent 30 days prior.',
    badge: 'Cited · Vendor_MSA.pdf p.4',
  },
  {
    id: 'sheets',
    label: 'Excel & CSV SQL',
    tag: 'Columnar DuckDB / PG',
    prompt: 'Flag warehouse SKUs that dropped below 14 days safety stock',
    engine: 'Read-Only Execution',
    query: 'SELECT sku_code, warehouse_name, days_of_cover FROM inventory_levels WHERE days_of_cover < 14 LIMIT 50;',
    answer: '4 critical SKUs flagged across Chennai (6 days left) and Bengaluru hubs with reorder quantities.',
    badge: '4 Rows · Read-Only Verified',
  },
]

export const SECURITY_PILLARS = [
  {
    id: 'ram',
    num: '01',
    title: 'Zero-Disk Session Memory',
    tag: 'Fernet Encrypted RAM',
    detail:
      'Your PostgreSQL URIs and AI API keys stay strictly inside active session memory and are wiped immediately on disconnect or browser reload.',
    sample: 'SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;',
  },
  {
    id: 'sovereignty',
    num: '02',
    title: 'Your Supabase, Your Rules',
    tag: 'Zero Shared Storage',
    detail:
      'Uploaded PDFs, Word files, and spreadsheets are indexed inside your own empty Supabase database — never pooled on third-party servers.',
    sample: 'SELECT filename, COUNT(*) AS chunks FROM qb_doc_chunks GROUP BY filename;',
  },
  {
    id: 'firewall',
    num: '03',
    title: 'Read-Only AST Firewall',
    tag: 'SELECT-Only Guard',
    detail:
      'Every AI-generated SQL statement passes strict AST inspection before execution. Any DROP, DELETE, UPDATE, or system-table probe is blocked instantly.',
    sample: 'DROP TABLE qb_users;',
  },
  {
    id: 'pii',
    num: '04',
    title: 'In-RAM PII Scrubbing',
    tag: 'Auto-Masked Context',
    detail:
      'Personal emails, phone numbers, and tax identifiers are automatically masked in volatile memory before any context leaves to an AI model.',
    sample: 'SELECT department, COUNT(*) AS active_staff FROM employees GROUP BY department;',
  },
]

export function validateSqlStrict(rawSql) {
  const stripped = String(rawSql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*\n?/g, ' ')
    .trim()

  if (!stripped) {
    return { ok: false, msg: 'Rejected — enter a SQL statement to validate.' }
  }

  const normalized = stripped.replace(/;\s*$/, '')
  if (!normalized || normalized.includes(';')) {
    return { ok: false, msg: 'Blocked — multi-statement SQL chains are rejected.' }
  }

  const forbidden = /\b(DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|GRANT|REVOKE|COPY|CREATE|REPLACE|EXEC|EXECUTE|CALL|INTO\s+OUTFILE|PG_SLEEP|DBLINK)\b/i
  const sysTables = /\b(qb_users|qb_companies|qb_chat_sessions|qb_chats|qb_user_artifacts|qb_audit_events|pg_shadow|pg_authid|pg_roles)\b/i

  if (forbidden.test(normalized) || sysTables.test(normalized)) {
    return { ok: false, msg: 'Blocked — write queries and system tables are rejected.' }
  }

  if (!/^\s*(SELECT|WITH)\b/i.test(normalized)) {
    return { ok: false, msg: 'Rejected — only read-only SELECT queries are permitted.' }
  }

  return { ok: true, msg: 'Allowed — read-only SELECT verified (50-row safety limit).' }
}
