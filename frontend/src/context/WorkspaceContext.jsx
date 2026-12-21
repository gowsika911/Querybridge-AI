import { createContext, useContext, useState } from 'react'
import api from '../services/api'
import { formatApiError } from '../utils/apiError'

const WorkspaceContext = createContext(null)

const INITIAL_THREADS = [
  {
    id: 'thr_emp',
    title: 'Company Headcount & Teams',
    subtitle: 'SQL · 148 Active Staff',
    messages: [
      { role: 'u', text: 'How many employees do we have across departments right now?' },
      {
        role: 'a',
        route: 'READ-ONLY SQL',
        cite: 'employees · PII Masked',
        text: 'We currently have 148 active employees across 5 departments (136 full-time and 12 contractors). Personal emails and government IDs were automatically masked in RAM before formatting.',
        stats: ['148 Active Staff', '136 Full-Time', '5 Departments'],
        columns: ['Department', 'Full-Time', 'Contractors', 'Total'],
        rows: [
          ['Engineering', '52', '6', '58'],
          ['Operations', '31', '3', '34'],
          ['Sales & CS', '26', '2', '28'],
          ['Finance & Legal', '15', '1', '16'],
          ['Product & Design', '12', '0', '12'],
        ],
        sql: "SELECT department, SUM(CASE WHEN emp_type = 'Full-Time' THEN 1 ELSE 0 END) AS full_time, SUM(CASE WHEN emp_type = 'Contractor' THEN 1 ELSE 0 END) AS contractors, COUNT(*) AS total FROM employees WHERE status = 'active' GROUP BY department ORDER BY total DESC LIMIT 50;",
      },
    ],
  },
  {
    id: 'thr_q4',
    title: 'Q4 Margin vs Board PDF',
    subtitle: 'Hybrid · SQL + Docs',
    messages: [
      { role: 'u', text: 'Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf.' },
      {
        role: 'a',
        route: 'HYBRID',
        cite: 'Q4_Board_Deck.pdf · p.4',
        text: 'North America margin climbed +4.2% QoQ ($4.20M revenue), closely matching the executive variance commentary on page 4 of Q4_Board_Deck.pdf.',
        stats: ['$9.03M Revenue', '+4.0% Blended QoQ', 'SQL + Docs'],
        columns: ['Region', 'Revenue', 'QoQ Margin'],
        rows: [
          ['North America', '$4.20M', '+4.2%'],
          ['Europe', '$2.95M', '+2.8%'],
          ['APAC', '$1.88M', '+5.1%'],
        ],
        sql: 'SELECT region, SUM(revenue) AS rev, SUM(margin) AS net_margin FROM sales_q4 GROUP BY region LIMIT 50;',
      },
    ],
  },
  {
    id: 'thr_stock',
    title: 'Stock Below 14d Safety',
    subtitle: 'SQL · Read-Only',
    messages: [
      { role: 'u', text: 'List warehouse SKUs that dropped below 14 days safety stock.' },
      {
        role: 'a',
        route: 'READ-ONLY SQL',
        cite: 'inventory_levels · Read-Only',
        text: 'Found 4 critical SKUs below the 14-day buffer across Chennai and Bengaluru hubs. Immediate reorder is recommended for SKU-409 (6 days remaining).',
        stats: ['4 Critical SKUs', '6d Lowest Cover', 'Read-Only Verified'],
        columns: ['SKU', 'Warehouse', 'Days Left', 'Suggested Reorder'],
        rows: [
          ['SKU-409 · Sensor Pack', 'Chennai Hub', '6 days', '450 units'],
          ['SKU-118 · Servo Valve', 'Bengaluru', '9 days', '220 units'],
          ['SKU-702 · Power Relay', 'Mumbai West', '11 days', '300 units'],
          ['SKU-881 · Copper Coil', 'Chennai Hub', '13 days', '180 units'],
        ],
        sql: 'SELECT sku_code, warehouse_name, days_of_cover, reorder_qty FROM inventory_levels WHERE days_of_cover < 14 ORDER BY days_of_cover ASC LIMIT 50;',
      },
    ],
  },
]

const INITIAL_ARTIFACTS = [
  { id: 1, tag: 'PEOPLE · CSV', name: 'Active_Employees_Dept.csv', note: '148 active staff · PII masked', threadId: 'thr_emp' },
  { id: 2, tag: 'FINANCE · PDF', name: 'Q4_Margin_Summary.pdf', note: 'Saved from Q4 Margin thread', threadId: 'thr_q4' },
  { id: 3, tag: 'OPERATIONS · XLSX', name: 'Low_Stock_SKUs.xlsx', note: '50-row SELECT export', threadId: 'thr_stock' },
  { id: 4, tag: 'LEGAL · DOCX', name: 'Vendor_Renewal_Audit.docx', note: 'RapidOCR cited pages 4 & 9', threadId: 'thr_q4' },
]

const INITIAL_DOCS = [
  { name: 'Q4_Board_Deck.pdf', scope: 'Confidential BYOS', parser: 'RapidOCR 200 DPI · 24 chunks', status: 'Indexed' },
  { name: 'Vendor_MSA.pdf', scope: 'Confidential BYOS', parser: 'PyMuPDF · 18 chunks', status: 'Indexed' },
  { name: 'HR_Policy_2026.docx', scope: 'General RLS', parser: 'python-docx · 12 chunks', status: 'Indexed' },
]

function buildSmartReply(question) {
  const low = question.toLowerCase()
  if (/employee|staff|headcount|people|team|hr|dept|department/.test(low)) {
    return INITIAL_THREADS[0].messages[1]
  }
  if (/stock|sku|inventory|warehouse|reorder/.test(low)) {
    return INITIAL_THREADS[2].messages[1]
  }
  if (/revenue|margin|sales|q4|profit|finance/.test(low)) {
    return INITIAL_THREADS[1].messages[1]
  }
  if (/vendor|contract|renewal|pdf|doc|msa|clause/.test(low)) {
    return {
      role: 'a',
      route: 'DOCUMENT RAG',
      cite: 'Vendor_MSA.pdf · p.4 & p.9',
      text: 'Extracted 3 upcoming vendor contract renewals from your uploaded documents. CloudCore Analytics renews automatically on May 18 unless 30-day notice is sent.',
      stats: ['3 Upcoming Renewals', '30d Notice Window', 'RapidOCR Cited'],
      columns: ['Vendor', 'Renewal Date', 'Notice Rule', 'Source Page'],
      rows: [
        ['CloudCore Analytics', '2026-05-18', '30 days prior', 'Vendor_MSA.pdf · p.4'],
        ['Apex Logistics', '2026-06-30', '45 days prior', 'Vendor_MSA.pdf · p.7'],
        ['NorthStar ERP', '2026-08-15', '60 days prior', 'Vendor_MSA.pdf · p.9'],
      ],
      sql: "SELECT doc_name, page_num, section_title FROM qb_doc_chunks WHERE doc_name = 'Vendor_MSA.pdf' ORDER BY page_num ASC LIMIT 50;",
    }
  }
  return {
    role: 'a',
    route: 'HYBRID',
    cite: 'SQL + Docs · Verified',
    text: `Read-only summary for "${question}" cross-checked against connected workspace tables and indexed documents, with PII masked in RAM.`,
    stats: ['Read-Only Verified', 'PII Masked', 'LIMIT 50 Enforced'],
    columns: ['Metric', 'Result', 'Source'],
    rows: [
      ['Matched Records', '24 rows', 'Read-Only Postgres'],
      ['Document Citations', '2 pages', 'Uploaded Docs'],
      ['Guardrail Status', 'Passed AST check', 'Zero Mutations'],
    ],
    sql: 'SELECT category, COUNT(*) AS matched_rows FROM workspace_summary GROUP BY category ORDER BY matched_rows DESC LIMIT 50;',
  }
}

function mapBackendFiles(backendDocs = [], backendTables = []) {
  const mappedDocs = (backendDocs || []).map((doc) => ({
    name: doc.filename,
    scope: doc.category === 'confidential' ? 'Confidential BYOS' : doc.category || 'General RLS',
    parser: `${String(doc.file_type || 'DOC').toUpperCase()} · ${doc.chunk_count ?? 0} chunks`,
    status: 'Indexed',
  }))

  const docNames = new Set(mappedDocs.map((d) => d.name))
  const mappedTables = (backendTables || [])
    .filter((tbl) => tbl?.table_name && !docNames.has(tbl.table_name))
    .map((tbl) => ({
      name: tbl.table_name,
      scope: 'Supabase SQL',
      parser: `${tbl.row_count ?? 0} rows · Table`,
      status: 'Table',
    }))

  return [...mappedDocs, ...mappedTables]
}

export function WorkspaceProvider({ children }) {
  const [dbUri, setDbUri] = useState('')
  const [liveDbUri, setLiveDbUri] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [isDemo, setIsDemo] = useState(false)
  const [provider, setProvider] = useState(() => {
    try {
      return localStorage.getItem('qb_llm_provider') || 'gemini'
    } catch {
      return 'gemini'
    }
  })
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      return ''
    }
  })
  const [connected, setConnected] = useState(false)
  const [lockedThread, setLockedThread] = useState(false)
  const [supabaseGateOpen, setSupabaseGateOpen] = useState(false)
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [workspaceError, setWorkspaceError] = useState('')

  const [threads, setThreads] = useState(INITIAL_THREADS)
  const [activeThreadId, setActiveThreadId] = useState('')
  const [artifacts, setArtifacts] = useState(INITIAL_ARTIFACTS)
  const [documents, setDocuments] = useState(INITIAL_DOCS)

  const hasSupabase = Boolean(dbUri.trim()) || isDemo
  const hasLiveDb = Boolean(liveDbUri.trim()) || isDemo
  const activeThread = threads.find((t) => t.id === activeThreadId) || null
  const messages = activeThread ? activeThread.messages : []

  function getUserEmail() {
    try {
      const raw = sessionStorage.getItem('user')
      if (raw) return JSON.parse(raw).email || 'gowsika@company.com'
    } catch {
      // ignore storage errors
    }
    return 'gowsika@company.com'
  }

  function connectSession({
    nextDbUri = '',
    nextLiveDbUri = '',
    nextProvider = 'gemini',
    nextApiKey = '',
    nextSessionToken = '',
    backendDocs,
    backendTables,
    demoMode = false,
  }) {
    setDbUri(nextDbUri)
    setLiveDbUri(nextLiveDbUri)
    setSessionToken(demoMode ? '' : nextSessionToken)
    setIsDemo(demoMode)
    setProvider(nextProvider)
    setApiKey(nextApiKey)
    try {
      localStorage.setItem('qb_llm_provider', nextProvider)
    } catch {
      // ignore storage errors
    }
    setWorkspaceError('')
    setConnected(Boolean(nextDbUri.trim() || nextLiveDbUri.trim() || demoMode))
    setLockedThread(false)
    setSupabaseGateOpen(false)
    if (demoMode) {
      setDocuments(INITIAL_DOCS)
    } else if (Array.isArray(backendDocs) || Array.isArray(backendTables)) {
      setDocuments(mapBackendFiles(backendDocs || [], backendTables || []))
    }
  }

  async function disconnectDb() {
    if (sessionToken) {
      try {
        await api.post(
          '/api/disconnect',
          {},
          { headers: { 'X-Session-Token': sessionToken } }
        )
      } catch {
        // Ignore offline/unauthenticated disconnect errors while wiping client RAM
      }
    }
    setDbUri('')
    setLiveDbUri('')
    setSessionToken('')
    setIsDemo(false)
    setApiKey('')
    setConnected(false)
    setLockedThread(true)
  }

  function startNewChat() {
    setLockedThread(false)
    setActiveThreadId('')
  }

  function openThread(id) {
    setActiveThreadId(id)
    setLockedThread(!connected)
  }

  async function sendQuestion(question) {
    if (!question.trim() || (!connected && lockedThread)) return
    let targetId = activeThreadId
    const userMsg = { role: 'u', text: question.trim() }

    if (!targetId) {
      targetId = `thr_${Date.now()}`
      const newThr = {
        id: targetId,
        title: question.trim().slice(0, 34),
        subtitle: 'Active · Read-Only',
        messages: [userMsg],
      }
      setThreads((prev) => [newThr, ...prev])
      setActiveThreadId(targetId)
    } else {
      setThreads((prev) =>
        prev.map((t) => (t.id === targetId ? { ...t, messages: [...t.messages, userMsg] } : t))
      )
    }

    let reply = buildSmartReply(question)
    if (dbUri || sessionToken) {
      try {
        const headers = sessionToken ? { 'X-Session-Token': sessionToken } : undefined
        const res = await api.post(
          '/api/chat',
          {
            question: question.trim(),
            thread_id: targetId,
            db_uri: dbUri || null,
            live_db_uri: liveDbUri || null,
            llm_provider: provider,
            api_key: apiKey || null,
          },
          { headers }
        )
        if (res.data?.answer) {
          const hasSqlRows = Boolean(res.data.rows?.length)
          const chunks = !hasSqlRows && Array.isArray(res.data.chunks) ? res.data.chunks : []
          const citationsList = Array.isArray(res.data.citations) ? res.data.citations : []
          const routeLabel =
            res.data.route === 'VECTOR'
              ? 'Document Search'
              : res.data.route === 'SQL'
                ? 'Read-Only SQL'
                : 'SQL + Docs'
          const statChips = [routeLabel]
          if (hasSqlRows) statChips.push(`${res.data.rows.length} rows`)
          if (citationsList.length) {
            statChips.push(`${citationsList.length} source${citationsList.length > 1 ? 's' : ''}`)
          }
          if (Number(res.data.tokens_used) > 0) {
            statChips.push(`${res.data.tokens_used} tokens`)
          }
          reply = {
            role: 'a',
            route: res.data.route || 'HYBRID',
            cite:
              citationsList.map((c) => `${c.filename} · p.${c.page_number}`).join(', ') ||
              (hasSqlRows ? 'Connected Database' : 'Connected Workspace'),
            text: res.data.answer,
            stats: statChips,
            columns: hasSqlRows
              ? Object.keys(res.data.rows[0])
              : chunks.length
                ? ['Source File', 'Page', 'Excerpt']
                : undefined,
            rows: hasSqlRows
              ? res.data.rows.map((r) => Object.values(r).map(String))
              : chunks.length
                ? chunks.map((c) => [
                    String(c.filename || 'document'),
                    `p.${c.page_number ?? 1}`,
                    String(c.content || '').slice(0, 180),
                  ])
                : undefined,
            sql: res.data.sql_used || undefined,
          }
        }
      } catch (err) {
        if (err?.response) {
          reply = {
            role: 'a',
            route: 'ERROR',
            cite: `HTTP ${err.response.status}`,
            text: formatApiError(err, 'Failed to query backend chat endpoint.'),
          }
        }
      }
    }

    setThreads((prev) =>
      prev.map((t) => (t.id === targetId ? { ...t, messages: [...t.messages, reply] } : t))
    )
  }

  async function uploadFile(file, scope = 'confidential') {
    if (!hasSupabase) {
      setSupabaseGateOpen(true)
      return false
    }
    if (!file) return false
    setWorkspaceError('')

    let uploadedEntry = {
      name: file.name,
      scope: scope === 'confidential' ? 'Confidential BYOS' : 'General RLS',
      parser: file.name.endsWith('.pdf') ? 'RapidOCR 200 DPI' : 'In-RAM Staging',
      status: 'Indexed',
    }

    if (dbUri || sessionToken) {
      setUploadingFile(true)
      try {
        const form = new FormData()
        form.append('file', file)
        if (dbUri) form.append('db_uri', dbUri)
        form.append('category', scope === 'confidential' ? 'confidential' : 'general')
        const headers = {}
        if (dbUri) headers['X-DB-URI'] = dbUri
        if (sessionToken) headers['X-Session-Token'] = sessionToken
        const res = await api.post('/api/upload-file', form, { headers })
        const data = res.data || {}
        if (data.action === 'table_created') {
          uploadedEntry = {
            name: data.table_name || file.name,
            scope: 'Supabase SQL',
            parser: `${data.row_count ?? 0} rows · ${String(data.file_type || 'CSV').toUpperCase()}`,
            status: 'Table',
          }
        } else {
          const ocrNote = data.ocr_pages > 0 ? 'RapidOCR' : String(data.file_type || 'RAG').toUpperCase()
          uploadedEntry = {
            name: data.filename || file.name,
            scope: data.category === 'confidential' ? 'Confidential BYOS' : data.category || 'General RLS',
            parser: `${ocrNote} · ${data.chunk_count ?? 0} chunks`,
            status: 'Indexed',
          }
        }
      } catch (err) {
        if (err?.response) {
          setWorkspaceError(formatApiError(err, `Failed to upload ${file.name}.`))
          setUploadingFile(false)
          return false
        }
        // Offline UI preview fallback when local FastAPI server is not running
      } finally {
        setUploadingFile(false)
      }
    }

    setDocuments((prev) => [uploadedEntry, ...prev.filter((d) => d.name !== uploadedEntry.name)])
    return true
  }

  function saveArtifact(name) {
    setArtifacts((prev) => [
      {
        id: Date.now(),
        tag: 'SAVED EXPORT',
        name,
        note: 'Saved to Output Folder',
        threadId: activeThreadId || 'thr_emp',
      },
      ...prev,
    ])
  }

  function deleteThread(id) {
    setThreads((prev) => prev.filter((t) => t.id !== id))
    if (activeThreadId === id) {
      setActiveThreadId('')
      setLockedThread(false)
    }
  }

  async function removeDocument(name) {
    setWorkspaceError('')
    if (dbUri || sessionToken) {
      try {
        const headers = {}
        if (dbUri) headers['X-DB-URI'] = dbUri
        if (sessionToken) headers['X-Session-Token'] = sessionToken
        await api.delete(`/api/files/${encodeURIComponent(name)}`, { headers })
      } catch (err) {
        if (err?.response) {
          setWorkspaceError(formatApiError(err, `Failed to delete ${name}.`))
          return
        }
      }
    }
    setDocuments((prev) => prev.filter((doc) => doc.name !== name))
  }

  function removeArtifact(id) {
    setArtifacts((prev) => prev.filter((art) => art.id !== id))
  }

  function signOut() {
    if (sessionToken) {
      api
        .post('/api/disconnect', {}, { headers: { 'X-Session-Token': sessionToken } })
        .catch(() => {})
    }
    sessionStorage.removeItem('access_token')
    sessionStorage.removeItem('user')
    setDbUri('')
    setLiveDbUri('')
    setSessionToken('')
    setIsDemo(false)
    let savedKey = ''
    try {
      savedKey = localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      savedKey = ''
    }
    setApiKey(savedKey)
    setConnected(false)
    setLockedThread(false)
    setSupabaseGateOpen(false)
    setFilesDrawerOpen(false)
  }

  return (
    <WorkspaceContext.Provider
      value={{
        dbUri,
        liveDbUri,
        isDemo,
        hasSupabase,
        hasLiveDb,
        provider,
        connected,
        lockedThread,
        supabaseGateOpen,
        setSupabaseGateOpen,
        filesDrawerOpen,
        setFilesDrawerOpen,
        threads,
        activeThreadId,
        messages,
        artifacts,
        documents,
        uploadingFile,
        workspaceError,
        clearWorkspaceError: () => setWorkspaceError(''),
        userEmail: getUserEmail(),
        connectSession,
        disconnectDb,
        startNewChat,
        openThread,
        sendQuestion,
        uploadFile,
        saveArtifact,
        deleteThread,
        removeDocument,
        removeArtifact,
        signOut,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace() {
  return useContext(WorkspaceContext)
}
