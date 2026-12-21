import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './ChatPage.css'

const STARTERS = [
  { label: 'Employee count', q: 'How many employees do we have across departments?' },
  { label: 'Q4 Margin vs PDF', q: 'Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf' },
  { label: 'Low-stock SKUs', q: 'List warehouse SKUs that dropped below 14 days safety stock' },
  { label: 'Vendor renewals', q: 'Extract vendor renewal dates from Vendor_MSA.pdf' },
]

export default function ChatPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const {
    connected,
    hasSupabase,
    lockedThread,
    messages,
    userEmail,
    workspaceError,
    clearWorkspaceError,
    setSupabaseGateOpen,
    setFilesDrawerOpen,
    sendQuestion,
    uploadFile,
    saveArtifact,
  } = useWorkspace()

  const [input, setInput] = useState('')
  const [plusOpen, setPlusOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState('')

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

  const rawName = (userEmail || 'Gowsika').split('@')[0]
  const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1)
  const isLocked = !connected && lockedThread

  async function submitPrompt() {
    if (!input.trim() || isLocked) return
    const q = input.trim()
    setInput('')
    setPlusOpen(false)
    await sendQuestion(q)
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

  function handleTriggerUpload() {
    if (!hasSupabase) {
      setPlusOpen(false)
      setSupabaseGateOpen(true)
      return
    }
    fileInputRef.current?.click()
  }

  async function handleFileSelect(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const ok = await uploadFile(file, 'confidential')
    setPlusOpen(false)
    if (ok) setFilesDrawerOpen(true)
  }

  const composerNode = (
    <div className="chat-composer-anchor">
      {plusOpen && (
        <div className="chat-plus-popover" role="menu">
          <div className="chat-plus-sec">Add Data &amp; Context</div>
          <button
            type="button"
            className="chat-plus-item"
            onClick={handleTriggerUpload}
          >
            <span className="chat-plus-ico">
              <FileText size={15} />
            </span>
            <div>
              <strong>Upload PDF or Scanned Document</strong>
              <span>Extract text &amp; cite pages in chat</span>
            </div>
          </button>
          <button
            type="button"
            className="chat-plus-item"
            onClick={handleTriggerUpload}
          >
            <span className="chat-plus-ico">
              <FileSpreadsheet size={15} />
            </span>
            <div>
              <strong>Upload Excel / CSV Sheet</strong>
              <span>Query spreadsheet columns with SQL</span>
            </div>
          </button>
          <button
            type="button"
            className="chat-plus-item"
            onClick={() => {
              setPlusOpen(false)
              navigate('/setup')
            }}
          >
            <span className="chat-plus-ico">
              <Database size={15} />
            </span>
            <div>
              <strong>Connect or Switch Database</strong>
              <span>Read-only Postgres &amp; uploaded documents</span>
            </div>
          </button>
          <button
            type="button"
            className="chat-plus-item"
            onClick={() => {
              setPlusOpen(false)
              setFilesDrawerOpen(true)
            }}
          >
            <span className="chat-plus-ico">
              <ShieldCheck size={15} />
            </span>
            <div>
              <strong>Files &amp; Output Folders</strong>
              <span>Browse indexed files and exports</span>
            </div>
          </button>
        </div>
      )}

      <form className="chat-composer-box" onSubmit={handleSubmit}>
        <textarea
          className="chat-composer-textarea"
          rows={messages.length ? 1 : 2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isLocked}
          placeholder={
            isLocked
              ? 'Reconnect your database to continue this thread...'
              : 'How can I help you today?'
          }
        />

        <div className="chat-composer-toolbar">
          <div className="chat-toolbar-left">
            <button
              type="button"
              className={`chat-plus-btn ${plusOpen ? 'open' : ''}`}
              onClick={() => setPlusOpen((v) => !v)}
              aria-label="Upload and chat options"
              disabled={isLocked}
            >
              {plusOpen ? <X size={16} /> : <Plus size={16} />}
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
          </div>

          <div className="chat-toolbar-right">
            <span className="chat-guard-note">
              <span className="chat-guard-dot" aria-hidden="true" />
              Read-Only · PII Masked
            </span>
            <button
              type="submit"
              className="chat-send-btn"
              disabled={isLocked || !input.trim()}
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
        style={{ display: 'none' }}
        accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png"
        onChange={handleFileSelect}
      />

      {workspaceError && (
        <div className="chat-gate-banner" role="alert">
          <span>
            <strong>Upload / Workspace Error:</strong> {workspaceError}
          </span>
          <button type="button" onClick={clearWorkspaceError}>
            Dismiss
          </button>
        </div>
      )}

      {isLocked && (
        <div className="chat-gate-banner">
          <span>
            <strong>409 CONNECT_YOUR_DATABASE:</strong> Session memory cleared. Thread history
            remains readable.
          </span>
          <button type="button" onClick={() => navigate('/setup')}>
            Reconnect DB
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
              <h1>How can I help you today, {displayName}?</h1>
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
                  <article key={idx} className="chat-msg-a">
                    <div className="chat-msg-head">
                      <div className="chat-msg-author">
                        <span className="chat-author-mark">
                          <Sparkles size={13} />
                        </span>
                        <span>QueryBridge</span>
                      </div>
                      <div className="chat-msg-meta">
                        <span className="chat-route-tag">
                          {m.route === 'VECTOR' || m.route === 'DOCUMENT RAG'
                            ? 'DOCUMENT SEARCH'
                            : m.route === 'SQL'
                              ? 'READ-ONLY SQL'
                              : m.route === 'HYBRID'
                                ? 'SQL + DOCS'
                                : m.route || 'SQL + DOCS'}
                        </span>
                        <span>{m.cite || 'Read-Only Verified'}</span>
                      </div>
                    </div>

                    <p className="chat-msg-text">{m.text}</p>

                    {m.stats && (
                      <div className="chat-stat-strip">
                        {m.stats.map((st) => (
                          <span key={st} className="chat-kpi-chip">
                            {st}
                          </span>
                        ))}
                      </div>
                    )}

                    {m.rows && (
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
                    )}

                    {m.sql && (
                      <details className="chat-sql-details">
                        <summary>
                          <ChevronRight size={14} /> View read-only SQL
                        </summary>
                        <div className="chat-sql-wrap">
                          <div className="chat-sql-block">{m.sql}</div>
                          <button
                            type="button"
                            className={`chat-sql-copy ${copiedKey === `sql-${idx}` ? 'copied' : ''}`}
                            onClick={() => handleCopyText(`sql-${idx}`, m.sql)}
                            aria-label="Copy SQL query"
                          >
                            {copiedKey === `sql-${idx}` ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copiedKey === `sql-${idx}` ? 'Copied SQL' : 'Copy SQL'}</span>
                          </button>
                        </div>
                      </details>
                    )}

                    <div className="chat-msg-actions">
                      <button
                        type="button"
                        className={`chat-save-btn ${copiedKey === `ans-${idx}` ? 'copied' : ''}`}
                        onClick={() => handleCopyText(`ans-${idx}`, m.text)}
                      >
                        {copiedKey === `ans-${idx}` ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedKey === `ans-${idx}` ? 'Copied' : 'Copy Answer'}</span>
                      </button>
                      <button
                        type="button"
                        className="chat-save-btn"
                        onClick={() => {
                          saveArtifact(`Query_Report_${idx + 1}.pdf`)
                          setFilesDrawerOpen(true)
                        }}
                      >
                        <FolderOpen size={13} />
                        <span>Save to Output Folder</span>
                      </button>
                    </div>
                  </article>
                )
              )}
            </div>
          </div>

          <div className="chat-composer-shell">{composerNode}</div>
        </>
      )}
    </WorkspaceShell>
  )
}
