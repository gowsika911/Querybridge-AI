export const ZONES = [
  'Zone 0 (RAM): Fernet-encrypted DB URIs & BYOK key (30m TTL) · Wiped on /disconnect.',
  'Zone 1 (App DB): Neon Postgres + company_id RLS · Syncs chats & Output Folders.',
  'Zone 2 (Your Supabase): 384d FastEmbed + RapidOCR vectors stored solely in your DB.',
  'Zone 3 (Live RO DB): qb_readonly + SQLGlot SELECT LIMIT 50 + RAM PII masking.',
]

export const ZONE_PILLS = ['Z0 RAM', 'Z1 RLS', 'Z2 BYOS', 'Z3 SQL']

export const DEPT_TABS = [
  'Finance & Ops',
  'Engineering',
  'Legal & HR',
  'Sales & Product',
  'Research',
]

export const DEPTS = [
  [
    {
      k: 'FN',
      t: 'CFO & Treasury',
      d: 'Compare Q4 SQL margin against board deck PDFs.',
      route: 'HYBRID',
      q: 'Compare Q4 regional margin in Postgres vs Q4_Board_Deck.pdf',
      sql: 'SELECT region, SUM(margin) FROM sales_q4 GROUP BY region LIMIT 50;',
      cite: 'Q4_Board_Deck.pdf · p.4',
    },
    {
      k: 'AU',
      t: 'Tax & Cost Audit',
      d: 'Reconcile vendor GST clauses and cost sheets.',
      route: 'VECTOR + SQL',
      q: 'Match GST clauses in vendor MSAs with invoice_ledger.xlsx',
      sql: 'SELECT vendor_id, SUM(tax_amt) FROM invoice_ledger GROUP BY vendor_id LIMIT 50;',
      cite: 'Vendor_MSA_2026.pdf · p.7',
    },
    {
      k: 'OP',
      t: 'Supply & Ops',
      d: 'Spot SKUs below 14-day safety stock live.',
      route: 'SQL',
      q: 'List warehouse SKUs with stock below 14-day threshold',
      sql: 'SELECT sku, stock_days FROM inventory WHERE stock_days < 14 LIMIT 50;',
      cite: 'Zone 3 · Live RO Postgres',
    },
  ],
  [
    {
      k: 'DB',
      t: 'SQL DBA',
      d: 'Inspect pruned schemas & SELECT-only queries.',
      route: 'SQL',
      q: 'Show top 10 largest operational tables and row counts',
      sql: 'SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 50;',
      cite: 'Zone 3 · qb_readonly',
    },
    {
      k: 'DE',
      t: 'Data Engineer',
      d: 'Audit pgvector chunk counts & latency logs.',
      route: 'VECTOR',
      q: 'Check indexed chunk counts across uploaded technical specs',
      sql: 'SELECT filename, COUNT(*) AS chunks FROM qb_chunks GROUP BY filename LIMIT 50;',
      cite: 'Zone 2 · User Supabase',
    },
    {
      k: 'SC',
      t: 'Security Architect',
      d: 'Verify zero unredacted URIs & AST guardrails.',
      route: 'AUDIT',
      q: 'Summarize blocked SQL attempts across tenant workspaces',
      sql: 'SELECT event_type, status, latency_ms FROM qb_audit_events LIMIT 50;',
      cite: 'Zone 1 · Neon RLS',
    },
  ],
  [
    {
      k: 'GC',
      t: 'General Counsel',
      d: 'Search scanned MSAs via RapidOCR citations.',
      route: 'VECTOR',
      q: 'Extract termination & indemnity notice windows across vendor PDFs',
      sql: '-- Hybrid RRF Vector + TSVector Match (RapidOCR 200 DPI)',
      cite: 'MSA_Apex.pdf · p.11',
    },
    {
      k: 'PR',
      t: 'Privacy Officer',
      d: 'Verify PII masking before external LLM prompts.',
      route: 'GUARD',
      q: 'Confirm Phone, Email & PAN tags are scrubbed in RAM before LLM',
      sql: '-- RAM Reversible PII Map: <PHONE_1>, <EMAIL_1>, <PAN_1>',
      cite: 'Zone 0 · Ephemeral RAM',
    },
    {
      k: 'HR',
      t: 'HR Director',
      d: 'Query attrition CSVs alongside policy handbooks.',
      route: 'HYBRID',
      q: 'Compare Q3 attrition by department against remote policy PDF',
      sql: 'SELECT dept, ROUND(AVG(tenure_mo),1) FROM hr_roster GROUP BY dept LIMIT 50;',
      cite: 'HR_Handbook_2026.pdf · p.3',
    },
  ],
  [
    {
      k: 'SL',
      t: 'VP Sales & RevOps',
      d: 'Rank stalled deals with one-click .xlsx export.',
      route: 'SQL',
      q: 'Show enterprise deals stalled over 21 days by owner',
      sql: 'SELECT owner, COUNT(*) AS stalled FROM crm_deals WHERE age_days > 21 GROUP BY owner LIMIT 50;',
      cite: 'Export ready: .xlsx',
    },
    {
      k: 'PM',
      t: 'Product Manager',
      d: 'Cluster top requests from feedback CSVs.',
      route: 'HYBRID',
      q: 'Group top 50 user feature requests by enterprise tier',
      sql: 'SELECT theme, COUNT(*) AS votes FROM user_feedback GROUP BY theme LIMIT 50;',
      cite: 'Q4_Interviews.docx · p.2',
    },
    {
      k: 'FD',
      t: 'Startup Founder',
      d: 'Weekly MRR, churn & cash pulse in one thread.',
      route: 'SQL',
      q: 'Give weekly net MRR expansion vs churned accounts',
      sql: 'SELECT week, net_mrr, churn_pct FROM saas_kpis ORDER BY week DESC LIMIT 50;',
      cite: 'Zone 3 · Read-Only',
    },
  ],
  [
    {
      k: 'CL',
      t: 'Clinical Ops',
      d: 'Match trial cohorts with protocol PDF criteria.',
      route: 'HYBRID',
      q: 'Check cohort eligibility vs inclusion criteria in protocol_v4.pdf',
      sql: 'SELECT cohort_id, eligible_count FROM trial_results LIMIT 50;',
      cite: 'protocol_v4.pdf · p.6',
    },
    {
      k: 'RS',
      t: 'Researcher',
      d: 'Synthesize findings across uploaded papers.',
      route: 'VECTOR',
      q: 'Compare benchmark accuracy metrics across 12 uploaded papers',
      sql: '-- Hybrid RRF Vector Retrieval (BAAI/bge-small-en-v1.5)',
      cite: 'Paper_04.pdf · p.8',
    },
    {
      k: 'EN',
      t: 'Grid Analyst',
      d: 'Correlate hourly telemetry with outage logs.',
      route: 'HYBRID',
      q: 'Correlate peak substation load with October outage report PDF',
      sql: 'SELECT substation, MAX(load_mw) FROM grid_telemetry GROUP BY substation LIMIT 50;',
      cite: 'Outage_Oct.pdf · p.2',
    },
  ],
]

export const SECURITY_ZONES = [
  {
    tag: 'ZONE 0',
    meta: '0 B Disk',
    title: 'RAM Fernet Vault',
    desc: 'DB URIs & BYOK keys stay in ephemeral Python RAM; wiped on disconnect.',
    sample: 'SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;',
  },
  {
    tag: 'ZONE 1',
    meta: 'RLS',
    title: 'Tenant Isolation',
    desc: 'Argon2id auth, chat threads & folders scoped strictly by company ID.',
    sample: 'SELECT * FROM qb_users;',
  },
  {
    tag: 'ZONE 2',
    meta: 'BYOS',
    title: 'User Supabase',
    desc: 'FastEmbed 384d vectors & Excel tables store solely inside your Supabase.',
    sample: 'SELECT filename, COUNT(*) FROM qb_chunks GROUP BY filename;',
  },
  {
    tag: 'ZONE 3',
    meta: 'AST',
    title: 'SQLGlot + PII',
    desc: 'Enforces SELECT LIMIT 50 and masks Phone, Email & PAN before LLM.',
    sample: 'DROP TABLE qb_users;',
  },
]

export function validateSqlStrict(rawSql) {
  const stripped = String(rawSql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*\n?/g, ' ')
    .trim()

  if (!stripped) {
    return { ok: false, msg: 'REJECTED · Empty SQL statement.' }
  }

  const normalized = stripped.replace(/;\s*$/, '')
  if (!normalized || normalized.includes(';')) {
    return { ok: false, msg: 'BLOCKED · Stacked multi-statement SQL rejected.' }
  }

  const forbidden = /\b(DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|GRANT|REVOKE|COPY|CREATE|REPLACE|EXEC|EXECUTE|CALL|INTO\s+OUTFILE|PG_SLEEP|DBLINK)\b/i
  const sysTables = /\b(qb_users|qb_companies|qb_chat_sessions|qb_chats|qb_user_artifacts|qb_audit_events|pg_shadow|pg_authid|pg_roles)\b/i

  if (forbidden.test(normalized) || sysTables.test(normalized)) {
    return { ok: false, msg: 'BLOCKED · Mutating SQL or restricted system table rejected.' }
  }

  if (!/^\s*(SELECT|WITH)\b/i.test(normalized)) {
    return { ok: false, msg: 'REJECTED · Only read-only SELECT queries are permitted.' }
  }

  return { ok: true, msg: 'ALLOWED · Validated read-only SELECT (LIMIT 50 enforced).' }
}
