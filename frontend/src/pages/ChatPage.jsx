import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  CloudUpload,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Folder,
  Info,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import FormattedAnswer from '../components/FormattedAnswer'
import { useWorkspace } from '../context/WorkspaceContext'
import './ChatPage.css'

const STARTERS = [
  { label: 'Summarize tables', q: 'Show a summary of my connected database tables' },
  { label: 'Search uploaded docs', q: 'Summarize key points from my uploaded documents' },
  { label: 'Top records', q: 'List top 10 rows from the main table' },
]

function getFileTypeBadge(name, explicitType = '') {
  const ext = (explicitType || String(name || '').split('.').pop() || '').toLowerCase()
  if (ext === 'pdf') return { cls: 'pdf', label: 'PDF' }
  if (ext === 'xlsx' || ext === 'xls') return { cls: 'xlsx', label: 'X' }
  if (ext === 'csv') return { cls: 'csv', label: 'CSV' }
  if (ext === 'docx' || ext === 'doc') return { cls: 'docx', label: 'W' }
  if (['png', 'jpg', 'jpeg'].includes(ext)) return { cls: 'img', label: 'IMG' }
  return { cls: 'doc', label: 'DOC' }
}

function buildMarkdownTableFromMsg(msg) {
  if (!msg?.columns?.length || !msg?.rows?.length) return msg?.text || ''
  const head = `| ${msg.columns.join(' | ')} |`
  const sep = `| ${msg.columns.map(() => '---').join(' | ')} |`
  const body = msg.rows.map((r) => `| ${r.join(' | ')} |`).join('\n')
  return `${head}\n${sep}\n${body}`
}

export default function ChatPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const feedEndRef = useRef(null)
  const recognitionRef = useRef(null)
  const voiceBaseRef = useRef('')

  const {
    connected,
    provider,
    llmModel,
    setLlmModel,
    availableModels,
    documents,
    attachedFiles,
    uploadingFile,
    isSending,
    messages,
    userEmail,
    userName,
    workspaceError,
    setWorkspaceError,
    clearWorkspaceError,
    setFilesDrawerOpen,
    sendQuestion,
    uploadFile,
    attachFileFromHistory,
    detachFile,
    removeDocumentsBatch,
    saveArtifact,
    downloadArtifact,
  } = useWorkspace()

  const [input, setInput] = useState('')
  const [uploadedModalOpen, setUploadedModalOpen] = useState(false)
  const [fileSearch, setFileSearch] = useState('')
  const [selectedDocs, setSelectedDocs] = useState([])
  const [confirmDeleteNames, setConfirmDeleteNames] = useState([])
  const [deletingDocs, setDeletingDocs] = useState(false)
  const [exportingKey, setExportingKey] = useState('')
  const [openExportIdx, setOpenExportIdx] = useState(-1)
  const [copiedKey, setCopiedKey] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [modalDragOver, setModalDragOver] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [outputFormat, setOutputFormat] = useState('auto')

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop()
      } catch {
        // ignore stop errors on unmount
      }
    }
  }, [])

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, isSending])

  async function handleCopyText(key, text) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? '' : cur))
      }, 1600)
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  const rawEmailPrefix = (userEmail || 'there').split('@')[0]
  const fallbackName = rawEmailPrefix.charAt(0).toUpperCase() + rawEmailPrefix.slice(1)
  const displayName = (userName || '').trim() || fallbackName
  const isLocked = !connected

  const activeProviderName =
    provider === 'groq' || provider === 'llama'
      ? 'Groq'
      : provider === 'openai'
        ? 'OpenAI'
        : provider === 'ollama'
          ? 'Ollama'
          : 'Gemini'

  const activeModelDisplay =
    llmModel ||
    (provider === 'groq' || provider === 'llama'
      ? 'llama-3.3-70b-versatile'
      : provider === 'openai'
        ? 'gpt-4o-mini'
        : 'gemini-3.5-flash-lite')

  const uploadedDocsOnly = useMemo(
    () => documents.filter((d) => d.status !== 'Table'),
    [documents]
  )

  const filteredUploadedDocs = useMemo(() => {
    const q = fileSearch.trim().toLowerCase()
    if (!q) return uploadedDocsOnly
    return uploadedDocsOnly.filter((d) => d.name.toLowerCase().includes(q))
  }, [uploadedDocsOnly, fileSearch])

  async function submitPrompt() {
    if (!input.trim() || isLocked || isSending) return
    if (isListening) {
      try {
        recognitionRef.current?.stop()
      } catch {
        // ignore
      }
      setIsListening(false)
    }
    const q = input.trim()
    setInput('')
    setUploadedModalOpen(false)
    await sendQuestion(q, outputFormat)
  }

  async function handleRegenerate(ansIdx) {
    if (isLocked || isSending) return
    let prevQuestion = ''
    for (let i = ansIdx - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'u' && messages[i]?.text) {
        prevQuestion = messages[i].text
        break
      }
    }
    if (!prevQuestion) return
    await sendQuestion(prevQuestion, outputFormat)
  }

  function downloadCsvRows(columns, rows, filenamePrefix = 'querybridge_sql') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csvText = [
      columns.map(esc).join(','),
      ...rows.map((r) => r.map(esc).join(',')),
    ].join('\n')
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  function handleSubmit(e) {
    e.preventDefault()
    submitPrompt()
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submitPrompt()
    }
  }

  function handleVoiceToggle() {
    if (isLocked) return
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRec) {
      setWorkspaceError('Voice input is not supported in this browser. Try Chrome or Edge.')
      return
    }

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore
      }
      setIsListening(false)
      return
    }

    try {
      const rec = new SpeechRec()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = 'en-IN'
      voiceBaseRef.current = input.trim()

      rec.onresult = (event) => {
        let transcript = ''
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0].transcript
        }
        const prefix = voiceBaseRef.current ? `${voiceBaseRef.current} ` : ''
        setInput(`${prefix}${transcript.trimStart()}`)
      }
      rec.onerror = (ev) => {
        setIsListening(false)
        if (ev?.error && ev.error !== 'aborted' && ev.error !== 'no-speech') {
          setWorkspaceError(`Voice capture error: ${ev.error}`)
        }
      }
      rec.onend = () => {
        setIsListening(false)
      }

      recognitionRef.current = rec
      rec.start()
      setIsListening(true)
    } catch {
      setIsListening(false)
      setWorkspaceError('Could not start microphone voice capture.')
    }
  }

  function handleTriggerUpload() {
    fileInputRef.current?.click()
  }

  async function attachIncomingFiles(fileList, closeModalOnSuccess = false) {
    const files = Array.from(fileList || [])
    if (!files.length) return
    let anyOk = false
    for (const rawFile of files) {
      const needsUniqueName = !rawFile.name || rawFile.name === 'image.png'
      const safeName = needsUniqueName ? `pasted-image-${Date.now()}.png` : rawFile.name
      const normalizedFile =
        safeName === rawFile.name
          ? rawFile
          : new File([rawFile], safeName, { type: rawFile.type || 'image/png' })
      const ok = await uploadFile(normalizedFile, 'confidential')
      if (ok) anyOk = true
    }
    if (closeModalOnSuccess && anyOk) {
      setUploadedModalOpen(false)
    }
  }

  async function handleComposerPaste(e) {
    const clipboard = e.clipboardData
    if (!clipboard) return
    const pastedFiles = []
    if (clipboard.files && clipboard.files.length > 0) {
      for (const f of clipboard.files) pastedFiles.push(f)
    } else if (clipboard.items) {
      for (const item of clipboard.items) {
        if (item.kind === 'file') {
          const f = item.getAsFile()
          if (f) pastedFiles.push(f)
        }
      }
    }
    if (!pastedFiles.length) return
    e.preventDefault()
    await attachIncomingFiles(pastedFiles)
  }

  async function handleComposerDrop(e) {
    e.preventDefault()
    setDragOver(false)
    if (isLocked) return
    if (e.dataTransfer?.files?.length) {
      await attachIncomingFiles(e.dataTransfer.files)
    }
  }

  async function handleFileSelect(e) {
    const picked = e.target.files
    if (!picked?.length) return
    const copy = Array.from(picked)
    e.target.value = ''
    await attachIncomingFiles(copy, true)
  }

  const EXPORT_FORMATS = [
    {
      kind: 'pdf',
      label: 'Save PDF',
      ext: 'pdf',
      mime: 'application/pdf',
      prefix: 'Query_Report',
      icon: 'pdf',
    },
    {
      kind: 'excel',
      label: 'Save Excel',
      ext: 'xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      prefix: 'Query_Export',
      icon: 'xlsx',
    },
    {
      kind: 'word',
      label: 'Save Word',
      ext: 'docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      prefix: 'Query_Doc',
      icon: 'doc',
    },
    {
      kind: 'csv',
      label: 'Save CSV',
      ext: 'csv',
      mime: 'text/csv; charset=utf-8',
      prefix: 'Query_Data',
      icon: 'xlsx',
    },
    {
      kind: 'markdown',
      label: 'Save MD',
      ext: 'md',
      mime: 'text/markdown; charset=utf-8',
      prefix: 'Query_Note',
      icon: 'doc',
    },
  ]

  async function handleExportAnswer(msg, idx, kind) {
    const opKey = `${idx}-${kind}`
    if (exportingKey) return
    setExportingKey(opKey)
    try {
      const spec = EXPORT_FORMATS.find((f) => f.kind === kind) || EXPORT_FORMATS[0]
      const ts = new Date().toISOString().slice(0, 10)
      const fname = `${spec.prefix}_${idx + 1}_${ts}.${spec.ext}`
      const content =
        spec.kind === 'excel' || spec.kind === 'csv' ? buildMarkdownTableFromMsg(msg) : msg.text || ''
      const saved = await saveArtifact(fname, content, spec.mime)
      if (saved) {
        await downloadArtifact(saved)
        setFilesDrawerOpen(true)
      }
    } finally {
      setExportingKey('')
    }
  }

  function toggleDocSelection(name) {
    setSelectedDocs((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    )
  }

  function toggleSelectAllVisible() {
    const visibleNames = filteredUploadedDocs.map((d) => d.name)
    const allSelected =
      visibleNames.length > 0 && visibleNames.every((n) => selectedDocs.includes(n))
    if (allSelected) {
      setSelectedDocs((prev) => prev.filter((n) => !visibleNames.includes(n)))
    } else {
      setSelectedDocs((prev) => Array.from(new Set([...prev, ...visibleNames])))
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteNames.length || deletingDocs) return
    setDeletingDocs(true)
    const ok = await removeDocumentsBatch(confirmDeleteNames)
    setDeletingDocs(false)
    if (ok) {
      const removedSet = new Set(confirmDeleteNames)
      setSelectedDocs((prev) => prev.filter((n) => !removedSet.has(n)))
      setConfirmDeleteNames([])
    }
  }

  const composerNode = (
    <div className="chat-composer-anchor">
      <form
        className={`chat-composer-box ${dragOver ? 'drag-over' : ''}`}
        onSubmit={handleSubmit}
        onDragOver={(e) => {
          e.preventDefault()
          if (!isLocked) setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleComposerDrop}
      >
        {(attachedFiles.length > 0 || uploadingFile) && (
          <div className="chat-attached-strip" aria-label="Attached documents">
            {attachedFiles.map((doc) => (
              <span key={doc.name} className="chat-attached-chip">
                <FileText size={12} />
                <span className="chat-attached-name">{doc.name}</span>
                <span className="chat-attached-meta">{doc.parser}</span>
                <button
                  type="button"
                  className="chat-attached-remove"
                  aria-label={`Detach ${doc.name}`}
                  onClick={() => detachFile(doc.name)}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {uploadingFile && (
              <span className="chat-attached-chip uploading">Uploading &amp; storing file...</span>
            )}
          </div>
        )}

        <textarea
          className="chat-composer-textarea"
          rows={messages.length ? 1 : 2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handleComposerPaste}
          disabled={isLocked}
          placeholder={
            isLocked
              ? 'Setup required in Workspace Setup before chatting...'
              : isListening
                ? 'Listening... speak your question clearly...'
                : 'Ask a question, use voice mic, or press Ctrl+V to attach a file...'
          }
        />

        <div className="chat-composer-toolbar">
          <div className="chat-toolbar-left">
            <button
              type="button"
              className={`chat-plus-btn ${uploadedModalOpen ? 'open' : ''}`}
              onClick={() => setUploadedModalOpen(true)}
              aria-label="My Uploaded Files"
              title="My Uploaded Files"
              disabled={isLocked}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="chat-attach-btn"
              onClick={handleTriggerUpload}
              disabled={isLocked}
            >
              <Paperclip size={13} />
              <span>Attach</span>
            </button>
            <button
              type="button"
              className={`chat-voice-btn ${isListening ? 'listening' : ''}`}
              onClick={handleVoiceToggle}
              disabled={isLocked}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              title={isListening ? 'Stop voice message' : 'Voice message'}
            >
              {isListening ? <MicOff size={14} /> : <Mic size={14} />}
              <span>{isListening ? 'Stop' : 'Voice'}</span>
            </button>
            <label className="chat-format-wrap" title="Choose preferred response format">
              <Table2 size={13} aria-hidden="true" />
              <select
                className="chat-format-select"
                aria-label="Response format"
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                disabled={isLocked}
              >
                <option value="auto">Format: Auto</option>
                <option value="table">Format: Table</option>
                <option value="bullets">Format: Bullets</option>
                <option value="summary">Format: Summary</option>
                <option value="detailed">Format: Detailed</option>
                <option value="json">Format: JSON</option>
              </select>
            </label>
          </div>

          <div className="chat-toolbar-right">
            {availableModels.length > 0 ? (
              <select
                className="chat-model-select"
                aria-label="Selected AI Model"
                value={llmModel || availableModels[0]?.id || ''}
                onChange={(e) => setLlmModel(e.target.value)}
                disabled={isLocked}
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {activeProviderName} · {m.id}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                className="chat-model-pill"
                onClick={() => navigate('/setup')}
                title="Change AI Provider or Model"
              >
                <Sparkles size={11} />
                <span>
                  {activeProviderName} · {activeModelDisplay}
                </span>
              </button>
            )}
            <button
              type="submit"
              className="chat-send-btn"
              disabled={isLocked || isSending || !input.trim()}
              aria-label="Send message"
            >
              <ArrowUp size={16} />
            </button>
          </div>
        </div>
      </form>
    </div>
  )

  return (
    <WorkspaceShell>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        accept=".pdf,.docx,.pptx,.xlsx,.csv,.jpg,.jpeg,.png"
        onChange={handleFileSelect}
      />

      {workspaceError && (
        <div className="chat-gate-banner" role="alert">
          <span>
            <strong>Workspace Notice:</strong> {workspaceError}
          </span>
          <button type="button" onClick={clearWorkspaceError}>
            Dismiss
          </button>
        </div>
      )}

      {isLocked && (
        <div className="chat-gate-banner">
          <span>
            <strong>Setup required:</strong> Enter your AI API Key in Workspace Setup to chat or
            attach documents.
          </span>
          <button type="button" onClick={() => navigate('/setup')}>
            Open Setup
          </button>
        </div>
      )}

      {!messages.length ? (
        <div className="chat-empty-canvas">
          <div className="chat-empty-center">
            <div className="chat-claude-greeting">
              <span className="chat-claude-mark" aria-hidden="true">
                <Sparkles size={20} />
              </span>
              <h1>Hello, {displayName}</h1>
            </div>

            {composerNode}

            <div className="chat-starter-row">
              {STARTERS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="chat-starter-pill"
                  onClick={() => sendQuestion(s.q)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="chat-feed">
            <div className="chat-messages">
              {messages.map((m, idx) =>
                m.role === 'u' ? (
                  <div key={idx} className="chat-msg-u-row">
                    <div className="chat-msg-u">{m.text}</div>
                  </div>
                ) : (
                  <article key={idx} className={`chat-msg-a ${m.route === 'ERROR' ? 'is-error' : ''}`}>
                    <FormattedAnswer text={m.text} />

                    {m.rows && (
                      <div className="chat-table-card">
                        <div className="chat-table-head">
                          <span className="chat-table-meta">
                            <Table2 size={13} aria-hidden="true" />
                            <span>
                              Result Table · {m.rows.length} {m.rows.length === 1 ? 'row' : 'rows'}
                            </span>
                          </span>
                          <div className="chat-card-tools">
                            <button
                              type="button"
                              className={`chat-code-copy ${copiedKey === `sql-tbl-${idx}` ? 'copied' : ''}`}
                              aria-label="Copy SQL result table"
                              onClick={() => handleCopyText(`sql-tbl-${idx}`, buildMarkdownTableFromMsg(m))}
                            >
                              {copiedKey === `sql-tbl-${idx}` ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              <span>{copiedKey === `sql-tbl-${idx}` ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              className="chat-code-copy"
                              aria-label="Download SQL result table as CSV"
                              onClick={() => downloadCsvRows(m.columns || [], m.rows)}
                            >
                              <Download size={12} aria-hidden="true" />
                              <span>CSV</span>
                            </button>
                          </div>
                        </div>
                        <div className="chat-table-wrap">
                          <table className="chat-mini-table">
                            <thead>
                              <tr>
                                {(m.columns || []).map((col) => (
                                  <th key={col}>{col}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {m.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci}>{cell}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {m.route === 'ERROR' ? (
                      <div className="chat-msg-actions">
                        <button
                          type="button"
                          className="chat-save-btn"
                          onClick={() => navigate('/setup')}
                        >
                          <Sparkles size={13} />
                          <span>Open Workspace Setup</span>
                        </button>
                      </div>
                    ) : !m.streaming ? (
                      <div className="chat-msg-actions chat-msg-actions-minimal">
                        <button
                          type="button"
                          className={`chat-icon-action ${copiedKey === `ans-${idx}` ? 'copied' : ''}`}
                          onClick={() => handleCopyText(`ans-${idx}`, m.text)}
                          title="Copy response"
                          aria-label="Copy response"
                        >
                          {copiedKey === `ans-${idx}` ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                        <div className="chat-export-menu-wrap">
                          <button
                            type="button"
                            className="chat-icon-action chat-export-trigger"
                            disabled={Boolean(exportingKey)}
                            onClick={() => setOpenExportIdx((cur) => (cur === idx ? -1 : idx))}
                            title="Save / Download report"
                            aria-label="Save or download report"
                          >
                            <Download size={13} />
                            <span>{exportingKey.startsWith(`${idx}-`) ? 'Saving...' : 'Save'}</span>
                            <ChevronDown size={12} />
                          </button>
                          {openExportIdx === idx && (
                            <div className="chat-export-popover" role="menu">
                              {EXPORT_FORMATS.map((fmt) => (
                                <button
                                  key={fmt.kind}
                                  type="button"
                                  role="menuitem"
                                  className="chat-export-item"
                                  disabled={Boolean(exportingKey)}
                                  onClick={() => {
                                    setOpenExportIdx(-1)
                                    handleExportAnswer(m, idx, fmt.kind)
                                  }}
                                >
                                  {fmt.icon === 'xlsx' ? <FileSpreadsheet size={13} /> : <FileText size={13} />}
                                  <span>{fmt.label}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="chat-icon-action"
                          disabled={isSending}
                          onClick={() => handleRegenerate(idx)}
                          title="Regenerate response"
                          aria-label="Regenerate response"
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </article>
                )
              )}
              {isSending && !messages.at(-1)?.streaming && (
                <article className="chat-msg-a" aria-live="polite">
                  <div className="chat-thinking-row">
                    <span className="chat-thinking-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span>Thinking...</span>
                  </div>
                </article>
              )}
              <div ref={feedEndRef} aria-hidden="true" />
            </div>
          </div>

          <div className="chat-composer-shell">{composerNode}</div>
        </>
      )}

      {uploadedModalOpen && (
        <div
          className="qb-files-modal-bg"
          role="dialog"
          aria-modal="true"
          aria-label="My Uploaded Files"
          onClick={() => {
            setConfirmDeleteNames([])
            setUploadedModalOpen(false)
          }}
        >
          <div className="qb-files-modal" onClick={(e) => e.stopPropagation()}>
            <div className="qb-files-modal-head">
              <div className="qb-files-title-wrap">
                <span className="qb-files-folder-ico">
                  <Folder size={18} />
                </span>
                <div>
                  <h2>My Uploaded Files</h2>
                  <p>Access and manage your previously uploaded files</p>
                </div>
              </div>

              <div className="qb-files-head-right">
                <span className="qb-perm-badge">
                  <ShieldCheck size={13} />
                  <span>Permanent Storage</span>
                </span>
                <button
                  type="button"
                  className="qb-files-close"
                  aria-label="Close uploaded files"
                  onClick={() => {
                    setConfirmDeleteNames([])
                    setUploadedModalOpen(false)
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div
              className={`qb-upload-dropzone ${modalDragOver ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setModalDragOver(true)
              }}
              onDragLeave={() => setModalDragOver(false)}
              onDrop={async (e) => {
                e.preventDefault()
                setModalDragOver(false)
                if (e.dataTransfer?.files?.length) {
                  await attachIncomingFiles(e.dataTransfer.files, true)
                }
              }}
            >
              <div className="qb-dropzone-left">
                <span className="qb-dropzone-cloud">
                  <CloudUpload size={20} />
                </span>
                <div>
                  <strong>Upload a new file</strong>
                  <span>PDF · Excel · CSV · DOCX · PPTX · Images</span>
                </div>
              </div>
              <button
                type="button"
                className="qb-choose-file-btn"
                disabled={uploadingFile}
                onClick={handleTriggerUpload}
              >
                <Plus size={14} />
                <span>{uploadingFile ? 'Uploading...' : 'Choose File'}</span>
              </button>
            </div>

            <div className="qb-history-bar">
              <div className="qb-history-title">
                <Clock size={14} />
                <span>Your File History ({filteredUploadedDocs.length})</span>
              </div>
              <div className="qb-history-actions-bar">
                {filteredUploadedDocs.length > 0 && (
                  <label className="qb-select-all-label">
                    <input
                      type="checkbox"
                      checked={
                        filteredUploadedDocs.length > 0 &&
                        filteredUploadedDocs.every((d) => selectedDocs.includes(d.name))
                      }
                      onChange={toggleSelectAllVisible}
                    />
                    <span>Select All</span>
                  </label>
                )}
                {selectedDocs.length > 0 && (
                  <button
                    type="button"
                    className="qb-delete-selected-btn"
                    onClick={() => setConfirmDeleteNames(selectedDocs)}
                  >
                    <Trash2 size={12} />
                    <span>Delete Selected ({selectedDocs.length})</span>
                  </button>
                )}
                <div className="qb-history-search">
                  <Search size={13} />
                  <input
                    type="search"
                    placeholder="Search files..."
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {confirmDeleteNames.length > 0 && (
              <div className="qb-confirm-delete-box" role="alertdialog" aria-label="Confirm permanent delete">
                <div className="qb-confirm-delete-text">
                  <strong>
                    Permanently delete {confirmDeleteNames.length} file
                    {confirmDeleteNames.length > 1 ? 's' : ''} from Neon DB?
                  </strong>
                  <span>{confirmDeleteNames.join(', ')}</span>
                </div>
                <div className="qb-confirm-delete-actions">
                  <button
                    type="button"
                    className="qb-confirm-cancel-btn"
                    disabled={deletingDocs}
                    onClick={() => setConfirmDeleteNames([])}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="qb-confirm-danger-btn"
                    disabled={deletingDocs}
                    onClick={handleConfirmDelete}
                  >
                    <Trash2 size={12} />
                    <span>{deletingDocs ? 'Deleting...' : 'Confirm Delete'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="qb-history-list">
              {filteredUploadedDocs.length ? (
                filteredUploadedDocs.map((doc) => {
                  const badge = getFileTypeBadge(doc.name, doc.fileType)
                  const isAttached = attachedFiles.some((f) => f.name === doc.name)
                  const isChecked = selectedDocs.includes(doc.name)
                  return (
                    <div key={doc.name} className={`qb-history-row ${isChecked ? 'selected' : ''}`}>
                      <div className="qb-history-row-left">
                        <input
                          type="checkbox"
                          className="qb-row-checkbox"
                          checked={isChecked}
                          aria-label={`Select ${doc.name}`}
                          onChange={() => toggleDocSelection(doc.name)}
                        />
                        <span className={`qb-ftype-badge ${badge.cls}`}>{badge.label}</span>
                        <div className="qb-history-meta">
                          <strong>{doc.name}</strong>
                          <span>
                            Uploaded on: {doc.uploadedDateLabel || 'Saved in DB'}
                            {doc.sizeLabel ? ` · ${doc.sizeLabel}` : ` · ${doc.parser}`}
                          </span>
                        </div>
                      </div>

                      <div className="qb-history-row-right">
                        <span className="qb-stored-badge">
                          <Check size={11} />
                          <span>{doc.status === 'Stored Forever' ? 'Stored Forever' : doc.status}</span>
                        </span>
                        <button
                          type="button"
                          className={`qb-row-attach-btn ${isAttached ? 'active' : ''}`}
                          onClick={() => {
                            attachFileFromHistory(doc)
                            setUploadedModalOpen(false)
                          }}
                        >
                          <Paperclip size={12} />
                          <span>{isAttached ? 'Attached' : 'Attach'}</span>
                        </button>
                        <button
                          type="button"
                          className="qb-row-delete-btn"
                          onClick={() => setConfirmDeleteNames([doc.name])}
                        >
                          <Trash2 size={12} />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  )
                })
              ) : (
                <div className="qb-history-empty">
                  {fileSearch.trim()
                    ? `No uploaded files matching "${fileSearch.trim()}".`
                    : 'No uploaded files yet. Choose a PDF, Excel, CSV, DOCX, or Image above to store it forever.'}
                </div>
              )}
            </div>

            <div className="qb-files-modal-foot">
              <Info size={14} />
              <span>Files will be available until you delete them.</span>
            </div>
          </div>
        </div>
      )}
    </WorkspaceShell>
  )
}
