import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import api from '../services/api'
import { formatApiError } from '../utils/apiError'

const WorkspaceContext = createContext(null)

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

function formatRouteLabel(route) {
  if (route === 'VECTOR' || route === 'DOCUMENT RAG') return 'Document Search'
  if (route === 'SQL' || route === 'READ-ONLY SQL') return 'Read-Only SQL'
  if (route === 'ERROR') return 'Error'
  return 'SQL + Docs'
}

function formatGroupedCitations(citationsList = []) {
  const grouped = new Map()
  for (const c of citationsList || []) {
    const fname = String(c.filename || 'document')
    const pg = Number(c.page_number)
    if (!grouped.has(fname)) grouped.set(fname, new Set())
    if (Number.isFinite(pg) && pg > 0) grouped.get(fname).add(pg)
  }
  return Array.from(grouped.entries())
    .map(([fname, pages]) => {
      const sorted = Array.from(pages).sort((a, b) => a - b)
      return sorted.length ? `${fname} · ${sorted.map((p) => `p.${p}`).join(', ')}` : fname
    })
    .join(' | ')
}

function buildStatChips({ route, rowCount = 0, citationCount = 0, tokensUsed = 0 }) {
  const chips = [formatRouteLabel(route)]
  if (rowCount > 0) chips.push(`${rowCount} rows`)
  if (citationCount > 0) chips.push(`${citationCount} source${citationCount > 1 ? 's' : ''}`)
  if (Number(tokensUsed) > 0) chips.push(`${tokensUsed} tokens`)
  return chips
}

export function WorkspaceProvider({ children }) {
  const [dbUri, setDbUri] = useState('')
  const [liveDbUri, setLiveDbUri] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [provider, setProvider] = useState(() => {
    try {
      return localStorage.getItem('qb_llm_provider') || 'gemini'
    } catch {
      return 'gemini'
    }
  })
  const [llmModel, setLlmModel] = useState('')
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      return ''
    }
  })
  const [connected, setConnected] = useState(false)
  const [lockedThread, setLockedThread] = useState(true)
  const [supabaseGateOpen, setSupabaseGateOpen] = useState(false)
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [workspaceError, setWorkspaceError] = useState('')

  const [threads, setThreads] = useState([])
  const [activeThreadId, setActiveThreadId] = useState('')
  const [artifacts, setArtifacts] = useState([])
  const [documents, setDocuments] = useState([])

  function mapHydratedThreads(rawThreads = []) {
    return (rawThreads || []).map((thr) => ({
      id: thr.id,
      title: thr.title || 'Saved Chat',
      subtitle: thr.is_db_connected ? 'Synced · App DB' : 'History · Reconnect DB to reply',
      messages: (thr.messages || []).map((m) =>
        m.role === 'u'
          ? { role: 'u', text: m.text }
          : {
              role: 'a',
              route: m.route || 'HYBRID',
              cite:
                Array.isArray(m.citations) && m.citations.length
                  ? formatGroupedCitations(m.citations)
                  : 'Saved History',
              text: m.text,
              stats: buildStatChips({
                route: m.route,
                citationCount: Array.isArray(m.citations) ? m.citations.length : 0,
                tokensUsed: m.tokens_used,
              }),
            }
      ),
    }))
  }

  function mapHydratedArtifacts(rawArtifacts = []) {
    return (rawArtifacts || []).map((a) => ({
      id: a.id,
      tag: 'SAVED EXPORT',
      name: a.filename,
      note: `Folder: ${a.folder_name || 'exports'}`,
      threadId: a.thread_id || '',
    }))
  }

  const refreshSavedWorkspace = useCallback(async () => {
    const token = sessionStorage.getItem('access_token')
    if (!token) return
    try {
      const res = await api.get('/api/chats')
      const data = res.data || {}
      if (Array.isArray(data.threads)) {
        setThreads(mapHydratedThreads(data.threads))
      }
      if (Array.isArray(data.artifacts)) {
        setArtifacts(mapHydratedArtifacts(data.artifacts))
      }
    } catch {
      // Ignore unauthenticated or transient load errors on initial boot
    }
  }, [])

  useEffect(() => {
    let active = true
    const token = sessionStorage.getItem('access_token')
    if (!token) return undefined
    api
      .get('/api/chats')
      .then((res) => {
        if (!active) return
        const data = res.data || {}
        if (Array.isArray(data.threads)) {
          setThreads(mapHydratedThreads(data.threads))
        }
        if (Array.isArray(data.artifacts)) {
          setArtifacts(mapHydratedArtifacts(data.artifacts))
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const hasSupabase = Boolean(dbUri.trim())
  const hasLiveDb = Boolean(liveDbUri.trim())
  const activeThread = threads.find((t) => t.id === activeThreadId) || null
  const messages = activeThread ? activeThread.messages : []

  function getUserEmail() {
    try {
      const raw = sessionStorage.getItem('user')
      if (raw) return JSON.parse(raw).email || ''
    } catch {
      // ignore storage errors
    }
    return ''
  }

  function connectSession({
    nextDbUri = '',
    nextLiveDbUri = '',
    nextProvider = 'gemini',
    nextLlmModel = '',
    nextApiKey = '',
    nextSessionToken = '',
    backendDocs,
    backendTables,
  }) {
    setDbUri(nextDbUri)
    setLiveDbUri(nextLiveDbUri)
    setSessionToken(nextSessionToken)
    setProvider(nextProvider)
    setLlmModel(nextLlmModel)
    setApiKey(nextApiKey)
    try {
      localStorage.setItem('qb_llm_provider', nextProvider)
    } catch {
      // ignore storage errors
    }
    setWorkspaceError('')
    setConnected(
      Boolean(
        nextDbUri.trim() ||
          nextLiveDbUri.trim() ||
          nextSessionToken.trim() ||
          nextApiKey.trim()
      )
    )
    setLockedThread(false)
    setSupabaseGateOpen(false)
    if (Array.isArray(backendDocs) || Array.isArray(backendTables)) {
      setDocuments(mapBackendFiles(backendDocs || [], backendTables || []))
    }
    refreshSavedWorkspace()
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
    setLlmModel('')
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
    if (!question.trim() || !connected || (!dbUri && !sessionToken && !apiKey)) {
      setLockedThread(true)
      setSupabaseGateOpen(true)
      return
    }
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

    let reply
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
          llm_model: llmModel || null,
          api_key: apiKey || null,
        },
        { headers }
      )
      if (res.data?.answer) {
        const backendTid = res.data.thread_id
        if (backendTid && backendTid !== targetId) {
          setThreads((prev) =>
            prev.map((t) => (t.id === targetId ? { ...t, id: backendTid } : t))
          )
          setActiveThreadId(backendTid)
          targetId = backendTid
        }
        const hasSqlRows = Boolean(res.data.rows?.length)
        const chunks = !hasSqlRows && Array.isArray(res.data.chunks) ? res.data.chunks : []
        const citationsList = Array.isArray(res.data.citations) ? res.data.citations : []
        const citeSummary = formatGroupedCitations(citationsList)
        const statChips = buildStatChips({
          route: res.data.route,
          rowCount: hasSqlRows ? res.data.rows.length : 0,
          citationCount: citationsList.length,
          tokensUsed: res.data.tokens_used,
        })
        reply = {
          role: 'a',
          route: res.data.route || 'HYBRID',
          cite: citeSummary || (hasSupabase || hasLiveDb ? 'Connected Workspace' : 'AI Session'),
          text: res.data.answer,
          stats: statChips,
          columns: hasSqlRows ? Object.keys(res.data.rows[0]) : undefined,
          rows: hasSqlRows ? res.data.rows.map((r) => Object.values(r).map(String)) : undefined,
          excerpts: chunks.length
            ? chunks.map((c) => ({
                file: String(c.filename || 'document'),
                page: `p.${c.page_number ?? 1}`,
                text: String(c.content || '').trim().slice(0, 240),
              }))
            : undefined,
          sql: res.data.sql_used || undefined,
        }
      }
    } catch (err) {
      reply = {
        role: 'a',
        route: 'ERROR',
        cite: err?.response ? `HTTP ${err.response.status}` : 'Network Error',
        text: formatApiError(err, 'Failed to query backend chat endpoint.'),
      }
    }

    if (reply) {
      setThreads((prev) =>
        prev.map((t) => (t.id === targetId ? { ...t, messages: [...t.messages, reply] } : t))
      )
    }
  }

  async function uploadFile(file, scope = 'confidential') {
    if (!file) return false
    if (!connected || (!dbUri && !sessionToken)) {
      setWorkspaceError('Connect your workspace in Setup before attaching files.')
      return false
    }
    setWorkspaceError('')

    let uploadedEntry = {
      name: file.name,
      scope: dbUri ? (scope === 'confidential' ? 'Confidential BYOS' : 'General RLS') : 'Session RAM',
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
          const rowPart = data.row_count != null ? `${data.row_count} rows · ` : ''
          uploadedEntry = {
            name: data.filename || file.name,
            scope:
              data.storage === 'session_ram'
                ? 'Session RAM'
                : data.category === 'confidential'
                  ? 'Confidential BYOS'
                  : data.category || 'General RLS',
            parser: `${ocrNote} · ${rowPart}${data.chunk_count ?? 0} chunks`,
            status: 'Indexed',
          }
        }
      } catch (err) {
        if (err?.response) {
          setWorkspaceError(formatApiError(err, `Failed to upload ${file.name}.`))
          setUploadingFile(false)
          return false
        }
        setWorkspaceError(`Could not reach backend to upload ${file.name}.`)
        setUploadingFile(false)
        return false
      } finally {
        setUploadingFile(false)
      }
    }

    setDocuments((prev) => [uploadedEntry, ...prev.filter((d) => d.name !== uploadedEntry.name)])
    return true
  }

  async function saveArtifact(name, contentText = '') {
    const token = sessionStorage.getItem('access_token')
    const latestReply =
      contentText ||
      [...messages].reverse().find((m) => m.role === 'a')?.text ||
      'Exported QueryBridge report'
    if (token) {
      try {
        const res = await api.post('/api/artifacts', {
          filename: name,
          content_text: latestReply,
          folder_name: 'exports',
          mime_type: 'text/plain',
          thread_id: activeThreadId || null,
        })
        const saved = res.data
        if (saved?.id) {
          setArtifacts((prev) => [
            {
              id: saved.id,
              tag: 'SAVED EXPORT',
              name: saved.filename || name,
              note: `Folder: ${saved.folder_name || 'exports'}`,
              threadId: saved.thread_id || activeThreadId || '',
            },
            ...prev,
          ])
          return
        }
      } catch {
        // Fall through to client state entry if backend unavailable
      }
    }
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

  async function deleteThread(id) {
    const token = sessionStorage.getItem('access_token')
    if (token && id) {
      try {
        await api.delete(`/api/chats/${encodeURIComponent(id)}`)
      } catch {
        // Remove locally even if thread had not persisted remotely yet
      }
    }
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

  async function removeArtifact(id) {
    const token = sessionStorage.getItem('access_token')
    if (token && typeof id === 'number') {
      try {
        await api.delete(`/api/artifacts/${encodeURIComponent(id)}`)
      } catch {
        // Ignore transient delete error
      }
    }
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
    setLlmModel('')
    let savedKey = ''
    try {
      savedKey = localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      savedKey = ''
    }
    setApiKey(savedKey)
    setConnected(false)
    setLockedThread(true)
    setThreads([])
    setActiveThreadId('')
    setArtifacts([])
    setDocuments([])
    setSupabaseGateOpen(false)
    setFilesDrawerOpen(false)
  }

  return (
    <WorkspaceContext.Provider
      value={{
        dbUri,
        liveDbUri,
        hasSupabase,
        hasLiveDb,
        provider,
        llmModel,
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
