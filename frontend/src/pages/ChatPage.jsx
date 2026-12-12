import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUp,
  ChevronRight,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './ChatPage.css'

const STARTERS = [
  {
    tag: 'PEOPLE & HR · READ-ONLY SQL',
    q: 'How many employees do we have across departments?',
  },
  {
    tag: 'FINANCE · HYBRID SQL + PDF',
    q: 'Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf',
  },
  {
    tag: 'OPERATIONS · READ-ONLY SQL',
    q: 'List warehouse SKUs that dropped below 14 days safety stock',
  },
  {
    tag: 'LEGAL · DOCUMENT RAG',
    q: 'Extract vendor renewal dates from Vendor_MSA.pdf',
  },
]

const QUICK_PILLS = [
  { label: 'Employees count', q: 'How many employees do we have right now?' },
  { label: 'Q4 Margin', q: 'Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf' },
  { label: 'Low-stock SKUs', q: 'Which warehouse SKUs have under 14 days stock?' },
  { label: 'Renewals', q: 'Extract vendor renewal dates from Vendor_MSA.pdf' },
]

export default function ChatPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef(null)
  const {
    connected,
    lockedThread,
    messages,
    userEmail,
    sendQuestion,
    uploadFile,
    saveArtifact,
  } = useWorkspace()

  const [input, setInput] = useState('')
  const [plusOpen, setPlusOpen] = useState(false)

  const rawName = (userEmail || 'Gowsika').split('@')[0]
  const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!input.trim() || (!connected && lockedThread)) return
    const q = input
    setInput('')
    setPlusOpen(false)
    await sendQuestion(q)
  }

  async function handleFileSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    await uploadFile(file, 'confidential')
    setPlusOpen(false)
    navigate('/files')
  }

  const isLocked = !connected && lockedThread

  return (
    <WorkspaceShell>
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: 'none' }}
        accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png"
        onChange={handleFileSelect}
      />

      {isLocked && (
        <div className="chat-gate-banner">
          <span>
            <strong>409 CONNECT_YOUR_DATABASE:</strong> RAM session wiped. Old history stays
            readable.
          </span>
          <button type="button" onClick={() => navigate('/setup')}>
            Reconnect DB
          </button>
        </div>
      )}

      <div className="chat-feed">
        {!messages.length ? (
          <div className="chat-welcome">
            <span className="chat-welcome-eyebrow">Purple Workspace · Zero-Custody AI</span>
            <h1>Hello, {displayName} — what would you like to inspect?</h1>
            <p>
              Ask in plain English. QueryBridge automatically selects read-only SQL, document
              citations, or hybrid synthesis with in-RAM PII masking.
            </p>
            <div className="chat-starter-grid">
              {STARTERS.map((s) => (
                <button
                  key={s.tag}
                  type="button"
                  className="chat-starter-btn"
                  onClick={() => sendQuestion(s.q)}
                >
                  <small>{s.tag}</small>
                  <span>{s.q}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="chat-messages">
            {messages.map((m, idx) =>
              m.role === 'u' ? (
                <div key={idx} className="chat-msg-u">
                  {m.text}
                </div>
              ) : (
                <div key={idx} className="chat-msg-a">
                  <div className="chat-msg-head">
                    <div className="chat-msg-author">
                      <Sparkles size={15} />
                      <span>QueryBridge AI</span>
                    </div>
                    <div className="chat-msg-meta">
                      <span className="chat-route-tag">{m.route || 'HYBRID'}</span>
                      <span>{m.cite || 'SQLGlot Verified'}</span>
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
                        <ChevronRight size={14} /> Inspect Read-Only SQL &amp; Guardrail
                      </summary>
                      <div className="chat-sql-block">{m.sql}</div>
                    </details>
                  )}

                  <div className="chat-msg-actions">
                    <button
                      type="button"
                      className="chat-save-btn"
                      onClick={() => {
                        saveArtifact(`Query_Report_${idx + 1}.pdf`)
                        navigate('/files')
                      }}
                    >
                      <FolderOpen size={14} />
                      <span>Save to Output Folder</span>
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </div>

      <div className="chat-composer-shell">
        <div className="chat-quick-pills">
          {QUICK_PILLS.map((qp) => (
            <button
              key={qp.label}
              type="button"
              className="chat-q-pill"
              disabled={isLocked}
              onClick={() => sendQuestion(qp.q)}
            >
              {qp.label}
            </button>
          ))}
        </div>

        <div className="chat-composer-anchor">
          {plusOpen && (
            <div className="chat-plus-popover" role="menu">
              <div className="chat-plus-sec">UPLOAD &amp; DATA OPTIONS</div>
              <button
                type="button"
                className="chat-plus-item"
                onClick={() => fileInputRef.current?.click()}
              >
                <span className="chat-plus-ico">
                  <FileText size={15} />
                </span>
                <div>
                  <strong>Upload PDF / Photo-PDF</strong>
                  <span>RapidOCR 200 DPI → Zone 2 Supabase</span>
                </div>
              </button>
              <button
                type="button"
                className="chat-plus-item"
                onClick={() => fileInputRef.current?.click()}
              >
                <span className="chat-plus-ico">
                  <FileSpreadsheet size={15} />
                </span>
                <div>
                  <strong>Upload Excel / CSV Sheet</strong>
                  <span>Staging &amp; Swap atomic SQL table</span>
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
                  <strong>Connect / Switch Databases</strong>
                  <span>Supabase Pooler or Live Read-Only Postgres</span>
                </div>
              </button>
              <button
                type="button"
                className="chat-plus-item"
                onClick={() => {
                  setPlusOpen(false)
                  navigate('/files')
                }}
              >
                <span className="chat-plus-ico">
                  <ShieldCheck size={15} />
                </span>
                <div>
                  <strong>Output Folders &amp; Files</strong>
                  <span>Manage synced artifacts &amp; indexed docs</span>
                </div>
              </button>
            </div>
          )}

          <form className="chat-composer-wrap" onSubmit={handleSubmit}>
            <div className="chat-composer-row">
              <button
                type="button"
                className={`chat-plus-btn ${plusOpen ? 'open' : ''}`}
                onClick={() => setPlusOpen((v) => !v)}
                aria-label="Upload and chat options"
                disabled={isLocked}
              >
                {plusOpen ? <X size={16} /> : <Plus size={16} />}
              </button>

              <input
                className="chat-composer-inp"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isLocked}
                placeholder={
                  isLocked
                    ? 'Reconnect database to continue this thread...'
                    : 'Message QueryBridge AI in plain English (no SQL needed)...'
                }
              />

              <button type="submit" className="chat-send-btn" disabled={isLocked}>
                <span>Ask</span>
                <ArrowUp size={14} />
              </button>
            </div>

            <div className="chat-composer-tools">
              <button
                type="button"
                className="chat-attach-chip"
                onClick={() => fileInputRef.current?.click()}
                disabled={isLocked}
              >
                + Attach PDF / CSV / XLSX
              </button>
              <span className="chat-guard-note">Read-Only AST · In-RAM PII Masking</span>
            </div>
          </form>
        </div>
      </div>
    </WorkspaceShell>
  )
}
