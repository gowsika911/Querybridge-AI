import { createContext, useContext, useState } from 'react'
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

export function WorkspaceProvider({ children }) {
  const [dbUri, setDbUri] = useState('')
  const [liveDbUri, setLiveDbUri] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [provider, setProvider] = useState('gemini')
  const [llmModel, setLlmModel] = useState('')
  const [apiKey, setApiKey] = useState('')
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
        subtitle: 'Active · Zone 2 + 3',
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
        const hasSqlRows = Boolean(res.data.rows?.length)
        const chunks = !hasSqlRows && Array.isArray(res.data.chunks) ? res.data.chunks : []
        reply = {
          role: 'a',
          route: res.data.route || 'HYBRID',
          cite:
            res.data.citations?.map((c) => `${c.filename} · p.${c.page_number}`).join(', ') ||
            (hasSupabase || hasLiveDb ? 'Zone 2 + 3 Live' : 'BYOK AI Session'),
          text: res.data.answer,
          stats: [`${res.data.tokens_used ?? 0} tokens`, res.data.route || 'HYBRID'],
          columns: hasSqlRows
            ? Object.keys(res.data.rows[0])
            : chunks.length
              ? ['Source File', 'Page', 'Score', 'Excerpt']
              : undefined,
          rows: hasSqlRows
            ? res.data.rows.map((r) => Object.values(r).map(String))
            : chunks.length
              ? chunks.map((c) => [
                  String(c.filename || 'document'),
                  `p.${c.page_number ?? 1}`,
                  typeof c.rrf_score === 'number' ? c.rrf_score.toFixed(4) : 'match',
                  String(c.content || '').slice(0, 140),
                ])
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
    setLlmModel('')
    setApiKey('')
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
