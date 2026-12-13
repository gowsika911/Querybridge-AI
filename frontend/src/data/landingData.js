export const DEPT_TABS = [
  'Finance',
  'Engineering',
  'Legal & HR',
  'Sales',
  'Research',
]

export const DEPTS = [
  [
    {
      k: '01',
      t: 'Revenue & Margin Insights',
      d: 'Compare live sales tables directly against quarterly board presentation PDFs.',
      route: 'SQL + Docs',
      q: 'Compare Q4 regional margin in our database against the Q4 board deck.',
      sql: 'SELECT region, SUM(margin) FROM sales_q4 GROUP BY region LIMIT 50;',
      cite: 'Q4_Board_Deck.pdf · Page 4',
    },
    {
      k: '02',
      t: 'Invoice & Cost Reconciliation',
      d: 'Cross-check supplier agreement terms with invoice spreadsheets in seconds.',
      route: 'Docs + Sheets',
      q: 'Match payment terms in vendor agreements with invoice_ledger.xlsx.',
      sql: 'SELECT vendor_id, SUM(tax_amt) FROM invoice_ledger GROUP BY vendor_id LIMIT 50;',
      cite: 'Vendor_Agreement_2026.pdf · Page 7',
    },
    {
      k: '03',
      t: 'Inventory Health Check',
      d: 'Flag warehouse SKUs dropping below safety stock before shortages happen.',
      route: 'Live Database',
      q: 'List warehouse products below our 14-day safety stock threshold.',
      sql: 'SELECT sku, stock_days FROM inventory WHERE stock_days < 14 LIMIT 50;',
      cite: 'Read-Only Warehouse DB',
    },
  ],
  [
    {
      k: '01',
      t: 'Schema & Table Overview',
      d: 'Inspect database sizes and live row counts with strict read-only permissions.',
      route: 'Read-Only SQL',
      q: 'Show the top 10 largest operational tables and current row counts.',
      sql: 'SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 50;',
      cite: 'Read-Only Connection',
    },
    {
      k: '02',
      t: 'Document Index Health',
      d: 'Verify uploaded technical specifications are parsed and searchable.',
      route: 'Vector Search',
      q: 'Check indexed section counts across uploaded engineering specs.',
      sql: 'SELECT filename, COUNT(*) AS sections FROM qb_chunks GROUP BY filename LIMIT 50;',
      cite: 'Workspace Document Store',
    },
    {
      k: '03',
      t: 'Saved Output & Export Insights',
      d: 'Review blocked write attempts and export verified tables cleanly in chat.',
      route: 'Read-Only Guard',
      q: 'Summarize verified sales rows and highlight any blocked write patterns.',
      sql: '-- AST Guardrail verified: SELECT only · LIMIT 50 enforced',
      cite: 'Chat Output Folder · CSV',
    },
  ],
  [
    {
      k: '01',
      t: 'Contract Clause Lookup',
      d: 'Search scanned PDFs and pull exact termination or renewal windows.',
      route: 'OCR + Citations',
      q: 'Extract notice periods and renewal clauses across all vendor contracts.',
      sql: '-- Semantic + keyword search across scanned PDF pages',
      cite: 'MSA_Apex.pdf · Page 11',
    },
    {
      k: '02',
      t: 'Privacy & PII Screening',
      d: 'Automatically mask phone numbers, emails, and IDs before AI processing.',
      route: 'Privacy Guard',
      q: 'Verify customer emails and phone numbers are masked before prompts.',
      sql: '-- Sensitive fields masked automatically: [EMAIL_1], [PHONE_1]',
      cite: 'Session Privacy Filter',
    },
    {
      k: '03',
      t: 'People & Policy Insights',
      d: 'Combine team roster tables with company handbook policies in one thread.',
      route: 'SQL + Docs',
      q: 'Compare department tenure averages alongside our remote work policy.',
      sql: 'SELECT dept, ROUND(AVG(tenure_mo), 1) FROM hr_roster GROUP BY dept LIMIT 50;',
      cite: 'Employee_Handbook.pdf · Page 3',
    },
  ],
  [
    {
      k: '01',
      t: 'Pipeline & Deal Tracking',
      d: 'Highlight stalled enterprise deals and export clean Excel summaries.',
      route: 'Live Database',
      q: 'Show active deals waiting over 21 days grouped by account owner.',
      sql: 'SELECT owner, COUNT(*) AS stalled FROM crm_deals WHERE age_days > 21 GROUP BY owner LIMIT 50;',
      cite: 'Export ready · Excel (.xlsx)',
    },
    {
      k: '02',
      t: 'Customer Feedback Themes',
      d: 'Cluster product feature requests from interview notes and CSV sheets.',
      route: 'Docs + Sheets',
      q: 'Group top user feature requests from Q4 customer interviews.',
      sql: 'SELECT theme, COUNT(*) AS requests FROM user_feedback GROUP BY theme LIMIT 50;',
      cite: 'Q4_Interviews.docx · Page 2',
    },
    {
      k: '03',
      t: 'Weekly Growth Pulse',
      d: 'Track net revenue expansion and retention metrics in plain English.',
      route: 'Read-Only SQL',
      q: 'Compare weekly net revenue expansion versus churned accounts.',
      sql: 'SELECT week, net_mrr, churn_pct FROM saas_kpis ORDER BY week DESC LIMIT 50;',
      cite: 'Read-Only Analytics DB',
    },
  ],
  [
    {
      k: '01',
      t: 'Study Cohort Matching',
      d: 'Compare trial eligibility tables directly against study protocol PDFs.',
      route: 'SQL + Docs',
      q: 'Check cohort counts against inclusion criteria in protocol_v4.pdf.',
      sql: 'SELECT cohort_id, eligible_count FROM trial_results LIMIT 50;',
      cite: 'protocol_v4.pdf · Page 6',
    },
    {
      k: '02',
      t: 'Literature Synthesis',
      d: 'Compare methods and benchmark results across uploaded research papers.',
      route: 'Document AI',
      q: 'Summarize accuracy benchmarks reported across our uploaded papers.',
      sql: '-- Multi-document comparison with page-level citations',
      cite: 'Research_Paper_04.pdf · Page 8',
    },
    {
      k: '03',
      t: 'Operations Telemetry',
      d: 'Correlate hourly sensor tables with October maintenance and incident logs.',
      route: 'SQL + Docs',
      q: 'Match peak substation loads against October maintenance reports.',
      sql: 'SELECT substation, MAX(load_mw) FROM grid_telemetry GROUP BY substation LIMIT 50;',
      cite: 'Maintenance_Oct.pdf · Page 2',
    },
  ],
]

export const SECURITY_ZONES = [
  {
    tag: '01',
    meta: 'Memory-Only',
    title: 'Ephemeral Credentials',
    desc: 'Database links and API keys live only in active encrypted memory and clear immediately on disconnect.',
    sample: 'SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;',
  },
  {
    tag: '02',
    meta: 'Per Workspace',
    title: 'Tenant Isolation',
    desc: 'Every organization keeps strict boundary isolation across conversations, saved exports, and audit logs.',
    sample: 'SELECT * FROM qb_users;',
  },
  {
    tag: '03',
    meta: 'Your Storage',
    title: 'Customer-Owned Data',
    desc: 'Uploaded spreadsheets and scanned PDFs stay indexed inside your own database rather than shared pools.',
    sample: 'SELECT filename, COUNT(*) FROM qb_chunks GROUP BY filename;',
  },
  {
    tag: '04',
    meta: 'AST + PII Mask',
    title: 'Read-Only Query Guard',
    desc: 'Every generated SQL statement is strictly verified as SELECT-only while personal fields are masked.',
    sample: 'DROP TABLE qb_users;',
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
