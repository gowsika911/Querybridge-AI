export const DEPT_TABS = [
  'Finance & Ops',
  'Engineering',
  'Legal & HR',
  'Sales & Growth',
  'Research',
]

export const DEPTS = [
  [
    {
      k: 'FN',
      t: 'Revenue & Margin Insights',
      d: 'Compare live sales tables alongside board presentation PDFs.',
      route: 'SQL + Docs',
      q: 'Compare Q4 regional margin in our database against the Q4 board deck.',
      sql: 'SELECT region, SUM(margin) FROM sales_q4 GROUP BY region LIMIT 50;',
      cite: 'Q4_Board_Deck.pdf · Page 4',
    },
    {
      k: 'AU',
      t: 'Invoice & Cost Audit',
      d: 'Cross-check vendor contract clauses against invoice spreadsheets.',
      route: 'Docs + Sheets',
      q: 'Match payment terms in vendor agreements with invoice_ledger.xlsx.',
      sql: 'SELECT vendor_id, SUM(tax_amt) FROM invoice_ledger GROUP BY vendor_id LIMIT 50;',
      cite: 'Vendor_Agreement_2026.pdf · Page 7',
    },
    {
      k: 'OP',
      t: 'Inventory Health Check',
      d: 'Spot low-stock items across warehouses before shortages hit.',
      route: 'Live Database',
      q: 'List warehouse products below our 14-day safety stock threshold.',
      sql: 'SELECT sku, stock_days FROM inventory WHERE stock_days < 14 LIMIT 50;',
      cite: 'Read-Only Warehouse DB',
    },
  ],
  [
    {
      k: 'DB',
      t: 'Database Overview',
      d: 'Inspect table sizes and query metrics without write permissions.',
      route: 'Read-Only SQL',
      q: 'Show the top 10 largest operational tables and current row counts.',
      sql: 'SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 50;',
      cite: 'Read-Only Connection',
    },
    {
      k: 'DE',
      t: 'Document Index Health',
      d: 'Verify uploaded technical files are indexed and ready for search.',
      route: 'Vector Search',
      q: 'Check indexed section counts across uploaded engineering specs.',
      sql: 'SELECT filename, COUNT(*) AS sections FROM qb_chunks GROUP BY filename LIMIT 50;',
      cite: 'Workspace Document Store',
    },
    {
      k: 'SC',
      t: 'Query Activity Audit',
      d: 'Review blocked write attempts and response times in one view.',
      route: 'Audit Trail',
      q: 'Summarize blocked SQL statements across team workspaces this week.',
      sql: 'SELECT event_type, status, latency_ms FROM qb_audit_events LIMIT 50;',
      cite: 'Workspace Activity Log',
    },
  ],
  [
    {
      k: 'GC',
      t: 'Contract Clause Lookup',
      d: 'Search scanned PDFs and pull exact termination or renewal terms.',
      route: 'OCR + Citations',
      q: 'Extract notice periods and renewal clauses across all vendor contracts.',
      sql: '-- Semantic + keyword search across scanned PDF pages',
      cite: 'MSA_Apex.pdf · Page 11',
    },
    {
      k: 'PR',
      t: 'Privacy & PII Screening',
      d: 'Mask phone numbers, emails, and IDs before AI processing runs.',
      route: 'Privacy Guard',
      q: 'Verify customer emails and phone numbers are masked before prompts.',
      sql: '-- Sensitive fields masked automatically: [EMAIL_1], [PHONE_1]',
      cite: 'Session Privacy Filter',
    },
    {
      k: 'HR',
      t: 'People & Policy Insights',
      d: 'Combine team roster spreadsheets with company policy handbooks.',
      route: 'SQL + Docs',
      q: 'Compare department tenure averages alongside our remote work policy.',
      sql: 'SELECT dept, ROUND(AVG(tenure_mo), 1) FROM hr_roster GROUP BY dept LIMIT 50;',
      cite: 'Employee_Handbook.pdf · Page 3',
    },
  ],
  [
    {
      k: 'SL',
      t: 'Pipeline & Deal Tracking',
      d: 'Flag stalled enterprise deals and export clean Excel summaries.',
      route: 'Live Database',
      q: 'Show active deals waiting over 21 days grouped by account owner.',
      sql: 'SELECT owner, COUNT(*) AS stalled FROM crm_deals WHERE age_days > 21 GROUP BY owner LIMIT 50;',
      cite: 'Export ready · Excel (.xlsx)',
    },
    {
      k: 'PM',
      t: 'Customer Feedback Themes',
      d: 'Cluster top product requests from interview notes and CSV exports.',
      route: 'Docs + Sheets',
      q: 'Group top user feature requests from Q4 customer interviews.',
      sql: 'SELECT theme, COUNT(*) AS requests FROM user_feedback GROUP BY theme LIMIT 50;',
      cite: 'Q4_Interviews.docx · Page 2',
    },
    {
      k: 'FD',
      t: 'Weekly Growth Pulse',
      d: 'Track net revenue growth and retention metrics in a single chat.',
      route: 'Read-Only SQL',
      q: 'Compare weekly net revenue expansion versus churned accounts.',
      sql: 'SELECT week, net_mrr, churn_pct FROM saas_kpis ORDER BY week DESC LIMIT 50;',
      cite: 'Read-Only Analytics DB',
    },
  ],
  [
    {
      k: 'CL',
      t: 'Study Cohort Matching',
      d: 'Compare trial eligibility tables directly against study protocols.',
      route: 'SQL + Docs',
      q: 'Check cohort counts against inclusion criteria in protocol_v4.pdf.',
      sql: 'SELECT cohort_id, eligible_count FROM trial_results LIMIT 50;',
      cite: 'protocol_v4.pdf · Page 6',
    },
    {
      k: 'RS',
      t: 'Literature Synthesis',
      d: 'Compare methods and benchmark results across uploaded research PDFs.',
      route: 'Document AI',
      q: 'Summarize accuracy benchmarks reported across our uploaded papers.',
      sql: '-- Multi-document comparison with page-level citations',
      cite: 'Research_Paper_04.pdf · Page 8',
    },
    {
      k: 'EN',
      t: 'Operations Telemetry',
      d: 'Correlate hourly sensor readings with maintenance & incident reports.',
      route: 'SQL + Docs',
      q: 'Match peak substation loads against October maintenance reports.',
      sql: 'SELECT substation, MAX(load_mw) FROM grid_telemetry GROUP BY substation LIMIT 50;',
      cite: 'Maintenance_Oct.pdf · Page 2',
    },
  ],
]

export const SECURITY_ZONES = [
  {
    tag: '01 · EPHEMERAL',
    meta: 'No Disk Storage',
    title: 'Memory-Only Credentials',
    desc: 'Database links and API keys stay encrypted in active session memory and clear on disconnect.',
    sample: 'SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;',
  },
  {
    tag: '02 · ISOLATED',
    meta: 'Per Workspace',
    title: 'Multi-Tenant Boundaries',
    desc: 'Every team workspace enforces strict company-level isolation for chats, history, and folders.',
    sample: 'SELECT * FROM qb_users;',
  },
  {
    tag: '03 · PRIVATE',
    meta: 'Your Storage',
    title: 'Customer-Owned Vectors',
    desc: 'Uploaded spreadsheets and PDFs are indexed inside your own database rather than shared pools.',
    sample: 'SELECT filename, COUNT(*) FROM qb_chunks GROUP BY filename;',
  },
  {
    tag: '04 · PROTECTED',
    meta: 'Read-Only + Masking',
    title: 'Strict Query Guardrail',
    desc: 'Every generated SQL query is validated as SELECT-only and personal fields are masked before AI calls.',
    sample: 'DROP TABLE qb_users;',
  },
]

export function validateSqlStrict(rawSql) {
  const stripped = String(rawSql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*\n?/g, ' ')
    .trim()

  if (!stripped) {
    return { ok: false, msg: 'Rejected — please enter a SQL query to test.' }
  }

  const normalized = stripped.replace(/;\s*$/, '')
  if (!normalized || normalized.includes(';')) {
    return { ok: false, msg: 'Blocked — multi-statement SQL chains are not allowed.' }
  }

  const forbidden = /\b(DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|GRANT|REVOKE|COPY|CREATE|REPLACE|EXEC|EXECUTE|CALL|INTO\s+OUTFILE|PG_SLEEP|DBLINK)\b/i
  const sysTables = /\b(qb_users|qb_companies|qb_chat_sessions|qb_chats|qb_user_artifacts|qb_audit_events|pg_shadow|pg_authid|pg_roles)\b/i

  if (forbidden.test(normalized) || sysTables.test(normalized)) {
    return { ok: false, msg: 'Blocked — write operations and protected system tables are rejected.' }
  }

  if (!/^\s*(SELECT|WITH)\b/i.test(normalized)) {
    return { ok: false, msg: 'Rejected — only read-only SELECT queries are permitted.' }
  }

  return { ok: true, msg: 'Allowed — verified read-only SELECT query (50-row safety limit applied).' }
}
