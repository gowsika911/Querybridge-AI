export const USE_CASES = [
  {
    id: 'finance',
    title: 'Finance & Ops',
    tag: 'SQL + Spreadsheets',
    desc: 'Reconcile live Postgres revenue tables with quarterly Excel ledgers and board PDFs.',
  },
  {
    id: 'legal',
    title: 'Legal & Compliance',
    tag: 'Scanned PDF OCR',
    desc: 'Extract contract renewal windows and termination clauses with exact page citations.',
  },
  {
    id: 'engineering',
    title: 'Engineering & Data',
    tag: 'Read-Only AST',
    desc: 'Explore table schemas and live metrics safely with zero risk of write mutations.',
  },
  {
    id: 'research',
    title: 'Sales & Research',
    tag: 'Vector + Citations',
    desc: 'Synthesize customer interview notes and study reports directly in natural language.',
  },
]

export const SECURITY_PILLARS = [
  {
    id: 'ram',
    num: '01',
    title: 'Zero-Disk Session Memory',
    tag: 'Fernet Encrypted RAM',
    detail:
      'Database URIs and API keys stay strictly in encrypted RAM and clear automatically on disconnect.',
  },
  {
    id: 'sovereignty',
    num: '02',
    title: 'Your Supabase, Your Rules',
    tag: 'Zero Shared Storage',
    detail:
      'Uploaded PDFs and Excel sheets stay indexed inside your own empty Supabase — never shared servers.',
  },
  {
    id: 'firewall',
    num: '03',
    title: 'Read-Only AST Firewall',
    tag: 'SELECT-Only Guard',
    detail:
      'Every generated query passes strict AST validation — DROP, DELETE, UPDATE, and system probes are blocked.',
  },
  {
    id: 'pii',
    num: '04',
    title: 'In-RAM PII Scrubbing',
    tag: 'Auto-Masked Context',
    detail:
      'Personal emails, phone numbers, and IDs are automatically masked in volatile memory before any AI prompt.',
  },
]
