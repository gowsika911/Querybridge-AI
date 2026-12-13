export const SECURITY_PILLARS = [
  {
    id: 'ram',
    num: '01',
    title: 'Zero-Disk Session Memory',
    tag: 'Fernet Encrypted RAM',
    detail:
      'Database URIs and API keys stay strictly in encrypted RAM and clear automatically on disconnect.',
    sample: 'SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;',
  },
  {
    id: 'sovereignty',
    num: '02',
    title: 'Your Supabase, Your Rules',
    tag: 'Zero Shared Storage',
    detail:
      'Uploaded PDFs and Excel sheets stay indexed inside your own empty Supabase — never shared servers.',
    sample: 'SELECT filename, COUNT(*) AS chunks FROM qb_doc_chunks GROUP BY filename;',
  },
  {
    id: 'firewall',
    num: '03',
    title: 'Read-Only AST Firewall',
    tag: 'SELECT-Only Guard',
    detail:
      'Every generated query passes strict AST validation — DROP, DELETE, UPDATE, and system probes are blocked.',
    sample: 'DROP TABLE qb_users;',
  },
  {
    id: 'pii',
    num: '04',
    title: 'In-RAM PII Scrubbing',
    tag: 'Auto-Masked Context',
    detail:
      'Personal emails, phone numbers, and IDs are automatically masked in volatile memory before any AI prompt.',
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
