import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import api from '../services/api'
import { formatApiError } from '../utils/apiError'

const WorkspaceContext = createContext(null)

function readStoredSessionMeta() {
  try {
    const raw = sessionStorage.getItem('qb_session_meta')
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function formatFileSize(bytes) {
  const b = Number(bytes || 0)
  if (!b || b <= 0) return ''
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`
  return `${(b / (1024 * 1024)).toFixed(1)} MB`
}

function formatUploadDate(iso) {
  if (!iso) return 'Stored'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return 'Stored'
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function mapBackendFiles(backendDocs = [], backendTables = []) {
  const mappedDocs = (backendDocs || []).map((doc) => ({
    name: doc.filename,
    fileType: String(doc.file_type || 'doc').toLowerCase(),
    fileSizeBytes: Number(doc.file_size_bytes || 0),
    sizeLabel: formatFileSize(doc.file_size_bytes),
    uploadedAt: doc.uploaded_at || '',
    uploadedDateLabel: formatUploadDate(doc.uploaded_at),
    storage: doc.storage || 'app_db',
    scope:
      doc.storage === 'app_db'
        ? 'Stored Forever'
        : doc.category === 'confidential'
          ? 'Confidential BYOS'
          : doc.category || 'General RLS',
    parser: `${String(doc.file_type || 'DOC').toUpperCase()} · ${doc.chunk_count ?? 0} chunks`,
    status: doc.storage === 'app_db' ? 'Stored Forever' : 'Indexed',
  }))

  const docNames = new Set(mappedDocs.map((d) => d.name))
  const mappedTables = (backendTables || [])
    .filter((tbl) => tbl?.table_name && !docNames.has(tbl.table_name))
    .map((tbl) => ({
      name: tbl.table_name,
      fileType: 'sql',
      fileSizeBytes: 0,
      sizeLabel: '',
      uploadedAt: '',
      uploadedDateLabel: '',
      storage: 'connected_db',
      scope: 'Postgres SQL',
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
  const initialMeta = readStoredSessionMeta()
  const [dbUri, setDbUri] = useState('')
  const [liveDbUri, setLiveDbUri] = useState('')
  const [sessionToken, setSessionToken] = useState(() => initialMeta.sessionToken || '')
  const [provider, setProvider] = useState(() => {
    if (initialMeta.provider) return initialMeta.provider
    try {
      return localStorage.getItem('qb_llm_provider') || 'gemini'
    } catch {
      return 'gemini'
    }
  })
  const [availableModels, setAvailableModels] = useState(() =>
    Array.isArray(initialMeta.availableModels)
      ? initialMeta.availableModels.filter((m) => m?.status !== 'busy')
      : []
  )
  const [llmModel, setLlmModel] = useState(() => {
    const cleanModels = Array.isArray(initialMeta.availableModels)
      ? initialMeta.availableModels.filter((m) => m?.status !== 'busy')
      : []
    const cur = initialMeta.llmModel || ''
    if (!cur) return cleanModels[0]?.id || ''
    if (cleanModels.length > 0 && !cleanModels.some((m) => m.id === cur)) {
      return cleanModels[0].id
    }
    return cur
  })
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      return ''
    }
  })
  const [connected, setConnected] = useState(() =>
    Boolean(initialMeta.connected && (initialMeta.sessionToken || apiKey))
  )
  const [lockedThread, setLockedThread] = useState(() =>
    !(initialMeta.connected && (initialMeta.sessionToken || apiKey))
  )
  const [isSending, setIsSending] = useState(false)
  const chatAbortRef = useRef(null)
  const [supabaseGateOpen, setSupabaseGateOpen] = useState(false)
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [workspaceError, setWorkspaceError] = useState('')

  const [threads, setThreads] = useState([])
  const [activeThreadId, setActiveThreadId] = useState('')
  const [artifacts, setArtifacts] = useState([])
  const [documents, setDocuments] = useState([])
  const [attachedFiles, setAttachedFiles] = useState([])
  const [syncedUser, setSyncedUser] = useState(() => {
    try {
      const raw = sessionStorage.getItem('user')
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })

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
    return (rawArtifacts || []).map((a) => {
      const fmt = a.file_format || String(a.filename || '').split('.').pop()?.toUpperCase() || 'TXT'
      const sz = a.file_size_label || ''
      return {
        id: a.id,
        tag: 'SAVED EXPORT',
        name: a.filename,
        fileFormat: fmt,
        fileSizeLabel: sz,
        note: sz ? `${fmt} · ${sz}` : `Format: ${fmt}`,
        threadId: a.thread_id || '',
      }
    })
  }

  const refreshSavedWorkspace = useCallback(async (overrideToken = '', overrideUri = '') => {
    const token = sessionStorage.getItem('access_token')
    if (!token && !overrideToken && !overrideUri) return
    if (token) {
      try {
        const res = await api.get('/api/chats')
        const data = res.data || {}
        if (Array.isArray(data.threads)) {
          setThreads(mapHydratedThreads(data.threads))
        }
        if (Array.isArray(data.artifacts)) {
          setArtifacts(mapHydratedArtifacts(data.artifacts))
        }
        if (data.user) {
          setSyncedUser((prev) => ({ ...(prev || {}), ...data.user }))
        }
      } catch {
        // Ignore unauthenticated or transient load errors on initial boot
      }
    }
    try {
      const headers = {}
      if (overrideUri) headers['X-DB-URI'] = overrideUri
      if (overrideToken) headers['X-Session-Token'] = overrideToken
      const filesRes = await api.get('/api/files', { headers })
      const fdata = filesRes.data || {}
      if (Array.isArray(fdata.documents) || Array.isArray(fdata.tables)) {
        setDocuments(mapBackendFiles(fdata.documents || [], fdata.tables || []))
      }
    } catch {
      // Ignore transient files fetch failure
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
        if (data.user) {
          setSyncedUser((prev) => ({ ...(prev || {}), ...data.user }))
        }
      })
      .catch(() => {})
    api
      .get('/api/files')
      .then((res) => {
        if (!active) return
        const fdata = res.data || {}
        if (Array.isArray(fdata.documents) || Array.isArray(fdata.tables)) {
          setDocuments(mapBackendFiles(fdata.documents || [], fdata.tables || []))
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
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.email) return parsed.email
      }
    } catch {
      // ignore storage errors
    }
    return syncedUser?.email || ''
  }

  function getUserName() {
    try {
      const raw = sessionStorage.getItem('user')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.name) return parsed.name
      }
    } catch {
      // ignore storage errors
    }
    return syncedUser?.name || ''
  }

  function connectSession({
    nextDbUri = '',
    nextLiveDbUri = '',
    nextProvider = 'gemini',
    nextLlmModel = '',
    nextAvailableModels = [],
    nextApiKey = '',
    nextSessionToken = '',
    backendDocs,
    backendTables,
  }) {
    const modelsList = Array.isArray(nextAvailableModels) ? nextAvailableModels : []
    const isNowConnected = Boolean(
      nextDbUri.trim() ||
        nextLiveDbUri.trim() ||
        nextSessionToken.trim() ||
        nextApiKey.trim()
    )
    setDbUri(nextDbUri)
    setLiveDbUri(nextLiveDbUri)
    setSessionToken(nextSessionToken)
    setProvider(nextProvider)
    setLlmModel(nextLlmModel)
    setAvailableModels(modelsList)
    setApiKey(nextApiKey)
    try {
      localStorage.setItem('qb_llm_provider', nextProvider)
      sessionStorage.setItem(
        'qb_session_meta',
        JSON.stringify({
          sessionToken: nextSessionToken,
          provider: nextProvider,
          llmModel: nextLlmModel,
          availableModels: modelsList,
          connected: isNowConnected,
        })
      )
    } catch {
      // ignore storage errors
    }
    setWorkspaceError('')
    setConnected(isNowConnected)
    setLockedThread(false)
    setSupabaseGateOpen(false)
    if (Array.isArray(backendDocs) || Array.isArray(backendTables)) {
      setDocuments(mapBackendFiles(backendDocs || [], backendTables || []))
    }
    refreshSavedWorkspace(nextSessionToken, nextDbUri)
  }

  async function disconnectDb() {
    chatAbortRef.current?.abort()
    setIsSending(false)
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
    try {
      sessionStorage.removeItem('qb_session_meta')
    } catch {
      // ignore storage errors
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
    chatAbortRef.current?.abort()
    setIsSending(false)
    setLockedThread(false)
    setActiveThreadId('')
  }

  function openThread(id) {
    chatAbortRef.current?.abort()
    setIsSending(false)
    setActiveThreadId(id)
    setLockedThread(!connected)
  }

  async function sendQuestion(question, outputFormat = null) {
    if (isSending) return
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

    const controller = new AbortController()
    chatAbortRef.current = controller
    setIsSending(true)

    const buildChatPayload = (activeTok) => ({
      question: question.trim(),
      thread_id: targetId,
      db_uri: activeTok ? null : dbUri || null,
      live_db_uri: activeTok ? null : liveDbUri || null,
      llm_provider: provider,
      llm_model: llmModel || null,
      api_key: activeTok ? null : apiKey || null,
      attached_filenames: attachedFiles.length ? attachedFiles.map((f) => f.name) : null,
      output_format: outputFormat && outputFormat !== 'auto' ? outputFormat : null,
    })

    const postChatWithToken = async (activeTok) => {
      const headers = activeTok ? { 'X-Session-Token': activeTok } : undefined
      return api.post('/api/chat', buildChatPayload(activeTok), {
        headers,
        signal: controller.signal,
      })
    }

    const streamChatWithToken = async (activeTok) => {
      const baseUrl = String(api.defaults.baseURL || '').replace(/\/$/, '')
      const headers = { 'Content-Type': 'application/json' }
      const jwt = sessionStorage.getItem('access_token')
      if (jwt) headers.Authorization = `Bearer ${jwt}`
      if (activeTok) headers['X-Session-Token'] = activeTok

      return fetch(`${baseUrl}/api/chat/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildChatPayload(activeTok)),
        signal: controller.signal,
      })
    }

    const clearStaleSession = () => {
      setSessionToken('')
      setConnected(false)
      setLockedThread(true)
      try {
        sessionStorage.removeItem('qb_session_meta')
      } catch {
        // ignore storage errors
      }
    }

    const tryAutoReconnect = async () => {
      const activeKey = (apiKey || '').trim()
      if (!activeKey && !dbUri && !liveDbUri) return ''
      try {
        const connRes = await api.post(
          '/api/connect-supabase',
          {
            db_uri: dbUri || null,
            live_db_uri: liveDbUri || null,
            llm_provider: provider,
            llm_model: llmModel || null,
            api_key: activeKey || null,
          },
          { signal: controller.signal }
        )
        const freshTok = connRes.data?.session_token || ''
        if (freshTok) {
          setSessionToken(freshTok)
          setConnected(true)
          setLockedThread(false)
          try {
            sessionStorage.setItem(
              'qb_session_meta',
              JSON.stringify({
                sessionToken: freshTok,
                provider,
                llmModel,
                availableModels,
                connected: true,
              })
            )
          } catch {
            // ignore storage errors
          }
        }
        return freshTok
      } catch {
        return ''
      }
    }

    const buildReplyFromPayload = (data) => {
      const hasSqlRows = Boolean(data.rows?.length)
      const chunks = !hasSqlRows && Array.isArray(data.chunks) ? data.chunks : []
      const citationsList = Array.isArray(data.citations) ? data.citations : []
      const citeSummary = formatGroupedCitations(citationsList)
      const statChips = buildStatChips({
        route: data.route,
        rowCount: hasSqlRows ? data.rows.length : 0,
        citationCount: citationsList.length,
        tokensUsed: data.tokens_used || 0,
      })
      return {
        role: 'a',
        route: data.route || 'HYBRID',
        cite: citeSummary || (hasSupabase || hasLiveDb ? 'Connected Workspace' : 'AI Session'),
        text: data.answer || '',
        stats: statChips,
        columns: hasSqlRows ? Object.keys(data.rows[0]) : undefined,
        rows: hasSqlRows ? data.rows.map((r) => Object.values(r).map(String)) : undefined,
        excerpts: chunks.length
          ? chunks.map((c) => ({
              file: String(c.filename || 'document'),
              page: `p.${c.page_number ?? 1}`,
              text: String(c.content || '').trim().slice(0, 240),
            }))
          : undefined,
        sql: data.sql_used || undefined,
      }
    }

    let reply
    let streamedReplyInserted = false
    try {
      let activeTok = sessionToken
      let streamResp = await streamChatWithToken(activeTok)

      if (streamResp.status === 401 || streamResp.status === 403 || streamResp.status === 409) {
        let errJson = null
        try {
          errJson = await streamResp.json()
        } catch {
          errJson = null
        }
        const detail = String(errJson?.detail?.message || errJson?.detail || '').toLowerCase()
        if (detail.includes('session expired') || detail.includes('invalid') || detail.includes('connect your database')) {
          const freshTok = await tryAutoReconnect()
          if (freshTok) {
            activeTok = freshTok
            streamResp = await streamChatWithToken(freshTok)
          } else {
            clearStaleSession()
            const err = new Error(errJson?.detail?.message || errJson?.detail || 'Session expired')
            err.response = { status: streamResp.status, data: errJson }
            throw err
          }
        } else {
          const err = new Error(errJson?.detail?.message || errJson?.detail || 'Request blocked')
          err.response = { status: streamResp.status, data: errJson }
          throw err
        }
      }

      if (streamResp.ok && streamResp.body) {
        const reader = streamResp.body.getReader()
        const decoder = new TextDecoder()
        let sseBuffer = ''
        let metaData = {}
        let accumulatedText = ''

        const processFrame = (frameText) => {
          const dataLines = frameText
            .split(/\r?\n/)
            .filter((ln) => ln.startsWith('data:'))
            .map((ln) => ln.slice(5).trim())
          if (!dataLines.length) return
          const rawJson = dataLines.join('\n')
          let ev
          try {
            ev = JSON.parse(rawJson)
          } catch {
            return
          }

          if (ev.type === 'meta') {
            metaData = ev
            if (ev.thread_id && ev.thread_id !== targetId) {
              const prevId = targetId
              targetId = ev.thread_id
              setThreads((prev) =>
                prev.map((t) => (t.id === prevId ? { ...t, id: ev.thread_id } : t))
              )
              setActiveThreadId(ev.thread_id)
            }
          } else if (ev.type === 'delta' && ev.text) {
            accumulatedText += ev.text
            const partialReply = {
              ...buildReplyFromPayload({ ...metaData, answer: accumulatedText, tokens_used: 0 }),
              streaming: true,
            }
            if (!streamedReplyInserted) {
              streamedReplyInserted = true
              setThreads((prev) =>
                prev.map((t) => (t.id === targetId ? { ...t, messages: [...t.messages, partialReply] } : t))
              )
            } else {
              setThreads((prev) =>
                prev.map((t) => {
                  if (t.id !== targetId || !t.messages.length) return t
                  const nextMsgs = t.messages.with(-1, partialReply)
                  return { ...t, messages: nextMsgs }
                })
              )
            }
          } else if (ev.type === 'done') {
            if (ev.thread_id && ev.thread_id !== targetId) {
              const prevId = targetId
              targetId = ev.thread_id
              setThreads((prev) =>
                prev.map((t) => (t.id === prevId ? { ...t, id: ev.thread_id } : t))
              )
              setActiveThreadId(ev.thread_id)
            }
            const finalReply = buildReplyFromPayload({
              ...metaData,
              answer: accumulatedText,
              tokens_used: ev.tokens_used || 0,
            })
            if (streamedReplyInserted) {
              setThreads((prev) =>
                prev.map((t) => {
                  if (t.id !== targetId || !t.messages.length) return t
                  return { ...t, messages: t.messages.with(-1, finalReply) }
                })
              )
            } else {
              reply = finalReply
            }
          } else if (ev.type === 'error') {
            const err = new Error(ev.detail || 'Streaming error')
            err.response = { status: ev.status || 502, data: { detail: ev.detail } }
            throw err
          }
        }

        while (true) {
          const { done, value } = await reader.read()
          if (value) {
            sseBuffer += decoder.decode(value, { stream: true })
            const frames = sseBuffer.split(/\r?\n\r?\n/)
            sseBuffer = frames.pop() ?? ''
            for (const frame of frames) {
              processFrame(frame)
            }
          }
          if (done) break
        }
        sseBuffer += decoder.decode()
        if (sseBuffer.trim()) {
          processFrame(sseBuffer)
        }
      } else if (streamResp.status === 404 || !streamResp.body) {
        const res = await postChatWithToken(activeTok)
        if (res.data?.answer) {
          const backendTid = res.data.thread_id
          if (backendTid && backendTid !== targetId) {
            setThreads((prev) =>
              prev.map((t) => (t.id === targetId ? { ...t, id: backendTid } : t))
            )
            setActiveThreadId(backendTid)
            targetId = backendTid
          }
          reply = buildReplyFromPayload(res.data)
        }
      } else {
        let errJson = null
        try {
          errJson = await streamResp.json()
        } catch {
          errJson = null
        }
        const err = new Error(errJson?.detail?.message || errJson?.detail || 'Failed to query backend chat endpoint.')
        err.response = { status: streamResp.status, data: errJson }
        throw err
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        return
      }
      const st = err?.response?.status
      const rawMsg = formatApiError(err, 'Failed to query backend chat endpoint.')
      const friendly =
        st === 403 && rawMsg.toLowerCase().includes('session')
          ? 'Your workspace session expired (e.g. after a server update). Please click Open Workspace Setup below to reconnect.'
          : rawMsg
      reply = {
        role: 'a',
        route: 'ERROR',
        cite: err?.response ? `HTTP ${err.response.status}` : 'Network Error',
        text: friendly,
      }
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null
      }
      setIsSending(false)
    }

    if (reply) {
      setThreads((prev) =>
        prev.map((t) => {
          if (t.id !== targetId) return t
          if (streamedReplyInserted && t.messages.at(-1)?.streaming) {
            return { ...t, messages: t.messages.with(-1, reply) }
          }
          return { ...t, messages: [...t.messages, reply] }
        })
      )
    }
  }

  async function uploadFile(file, scope = 'confidential') {
    if (!file) return false
    const hasJwt = Boolean(sessionStorage.getItem('access_token'))
    if (!connected && !hasJwt) {
      setWorkspaceError('Connect your workspace in Setup before attaching files.')
      return false
    }
    setWorkspaceError('')

    let uploadedEntry = {
      name: file.name,
      fileType: String(file.name.split('.').pop() || 'doc').toLowerCase(),
      fileSizeBytes: Number(file.size || 0),
      sizeLabel: formatFileSize(file.size),
      uploadedAt: new Date().toISOString(),
      uploadedDateLabel: formatUploadDate(new Date().toISOString()),
      storage: hasJwt ? 'app_db' : 'session_ram',
      scope: hasJwt ? 'Stored Forever' : dbUri ? 'Confidential BYOS' : 'Session RAM',
      parser: file.name.endsWith('.pdf') ? 'RapidOCR 200 DPI' : 'In-RAM Staging',
      status: hasJwt ? 'Stored Forever' : 'Indexed',
    }

    if (dbUri || sessionToken || hasJwt) {
      setUploadingFile(true)
      try {
        const form = new FormData()
        form.append('file', file)
        if (!hasJwt && dbUri) form.append('db_uri', dbUri)
        form.append('storage_scope', hasJwt ? 'neon' : scope === 'confidential' ? 'confidential' : 'general')
        form.append('category', scope === 'confidential' ? 'confidential' : 'general')
        const headers = {}
        if (!hasJwt && dbUri) headers['X-DB-URI'] = dbUri
        if (sessionToken) headers['X-Session-Token'] = sessionToken
        const res = await api.post('/api/upload-file', form, { headers })
        const data = res.data || {}
        if (data.action === 'table_created') {
          uploadedEntry = {
            name: data.table_name || file.name,
            fileType: String(data.file_type || 'csv').toLowerCase(),
            fileSizeBytes: Number(file.size || 0),
            sizeLabel: formatFileSize(file.size),
            uploadedAt: new Date().toISOString(),
            uploadedDateLabel: formatUploadDate(new Date().toISOString()),
            storage: 'connected_db',
            scope: 'Postgres SQL',
            parser: `${data.row_count ?? 0} rows · ${String(data.file_type || 'CSV').toUpperCase()}`,
            status: 'Table',
          }
        } else {
          const ocrNote = data.ocr_pages > 0 ? 'RapidOCR' : String(data.file_type || 'RAG').toUpperCase()
          const rowPart = data.row_count != null ? `${data.row_count} rows · ` : ''
          const sz = Number(data.file_size_bytes || file.size || 0)
          const upAt = data.uploaded_at || new Date().toISOString()
          uploadedEntry = {
            name: data.filename || file.name,
            fileType: String(data.file_type || 'doc').toLowerCase(),
            fileSizeBytes: sz,
            sizeLabel: formatFileSize(sz),
            uploadedAt: upAt,
            uploadedDateLabel: formatUploadDate(upAt),
            storage: data.storage || 'app_db',
            scope:
              data.storage === 'app_db'
                ? 'Stored Forever'
                : data.storage === 'session_ram'
                  ? 'Session RAM'
                  : data.category || 'Confidential BYOS',
            parser: `${ocrNote} · ${rowPart}${data.chunk_count ?? 0} chunks`,
            status: data.storage === 'app_db' ? 'Stored Forever' : 'Indexed',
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
    setAttachedFiles((prev) => [uploadedEntry, ...prev.filter((d) => d.name !== uploadedEntry.name)])
    return true
  }

  function attachFileFromHistory(doc) {
    if (!doc?.name) return
    setAttachedFiles((prev) => [doc, ...prev.filter((d) => d.name !== doc.name)])
  }

  function detachFile(name) {
    setAttachedFiles((prev) => prev.filter((d) => d.name !== name))
  }

  async function saveArtifact(name, contentText = '', mimeType = 'text/plain') {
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
          mime_type: mimeType,
          thread_id: activeThreadId || null,
        })
        const saved = res.data
        if (saved?.id) {
          const fmt = saved.file_format || String(name.split('.').pop() || 'TXT').toUpperCase()
          const sz = saved.file_size_label || ''
          const uiArt = {
            id: saved.id,
            tag: 'SAVED EXPORT',
            name: saved.filename || name,
            fileFormat: fmt,
            fileSizeLabel: sz,
            note: sz ? `${fmt} · ${sz}` : `Format: ${fmt}`,
            threadId: saved.thread_id || activeThreadId || '',
          }
          setArtifacts((prev) => [uiArt, ...prev])
          return uiArt
        }
      } catch (err) {
        setWorkspaceError(formatApiError(err, `Failed to save ${name} to Neon.`))
        return null
      }
    }
    const localArt = {
      id: Date.now(),
      tag: 'SAVED EXPORT',
      name,
      note: 'Saved to Generated Files',
      threadId: activeThreadId || 'thr_emp',
      contentText: latestReply,
    }
    setArtifacts((prev) => [localArt, ...prev])
    return localArt
  }

  async function downloadArtifact(art) {
    if (!art) return
    const token = sessionStorage.getItem('access_token')
    if (token && typeof art.id === 'number') {
      try {
        const res = await api.get(`/api/artifacts/${encodeURIComponent(art.id)}/download`, {
          responseType: 'blob',
        })
        const url = window.URL.createObjectURL(res.data)
        const a = document.createElement('a')
        a.href = url
        a.download = art.name || `report_${art.id}`
        document.body.appendChild(a)
        a.click()
        a.remove()
        window.URL.revokeObjectURL(url)
        return
      } catch {
        // Fallback below
      }
    }
    if (art.contentText) {
      const blob = new Blob([art.contentText], { type: 'text/plain;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = art.name || 'report.txt'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
    }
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
    const hasJwt = Boolean(sessionStorage.getItem('access_token'))
    if (dbUri || sessionToken || hasJwt) {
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
    setAttachedFiles((prev) => prev.filter((doc) => doc.name !== name))
  }

  async function removeDocumentsBatch(names = []) {
    const cleanNames = Array.from(new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean)))
    if (!cleanNames.length) return false
    setWorkspaceError('')
    const hasJwt = Boolean(sessionStorage.getItem('access_token'))
    if (hasJwt) {
      try {
        await api.post('/api/files/batch-delete', { filenames: cleanNames })
      } catch (err) {
        if (err?.response) {
          setWorkspaceError(formatApiError(err, 'Failed to delete selected files.'))
          return false
        }
      }
    } else if (dbUri || sessionToken) {
      for (const name of cleanNames) {
        await removeDocument(name)
      }
      return true
    }
    const targetSet = new Set(cleanNames)
    setDocuments((prev) => prev.filter((doc) => !targetSet.has(doc.name)))
    setAttachedFiles((prev) => prev.filter((doc) => !targetSet.has(doc.name)))
    return true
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
    chatAbortRef.current?.abort()
    setIsSending(false)
    if (sessionToken) {
      api
        .post('/api/disconnect', {}, { headers: { 'X-Session-Token': sessionToken } })
        .catch(() => {})
    }
    sessionStorage.removeItem('access_token')
    sessionStorage.removeItem('user')
    sessionStorage.removeItem('qb_session_meta')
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
    setAttachedFiles([])
    setAvailableModels([])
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
        setProvider,
        llmModel,
        setLlmModel,
        availableModels,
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
        attachedFiles,
        uploadingFile,
        isSending,
        workspaceError,
        setWorkspaceError,
        clearWorkspaceError: () => setWorkspaceError(''),
        userEmail: getUserEmail(),
        userName: getUserName(),
        connectSession,
        disconnectDb,
        startNewChat,
        openThread,
        sendQuestion,
        uploadFile,
        attachFileFromHistory,
        detachFile,
        saveArtifact,
        downloadArtifact,
        deleteThread,
        removeDocument,
        removeDocumentsBatch,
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
