import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Database,
  FileText,
  FolderOpen,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Trash2,
  Upload,
  Users,
  Lock,
  X,
} from 'lucide-react'
import { useWorkspace } from '../context/WorkspaceContext'
import './WorkspaceShell.css'

const THREAD_ICONS = {
  thr_emp: Users,
  thr_q4: MessageSquare,
  thr_stock: Lock,
}

export default function WorkspaceShell({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    connected,
    hasSupabase,
    hasLiveDb,
    provider,
    threads,
    activeThreadId,
    userEmail,
    artifacts,
    documents,
    uploadingFile,
    workspaceError,
    clearWorkspaceError,
    supabaseGateOpen,
    setSupabaseGateOpen,
    filesDrawerOpen,
    setFilesDrawerOpen,
    startNewChat,
    openThread,
    uploadFile,
    deleteThread,
    removeDocument,
    removeArtifact,
    signOut,
  } = useWorkspace()

  const drawerFileRef = useRef(null)
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)

  function handleDrawerUploadTrigger() {
    if (!hasSupabase) {
      setFilesDrawerOpen(false)
      setSupabaseGateOpen(true)
      return
    }
    drawerFileRef.current?.click()
  }

  async function handleDrawerFileSelect(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    await uploadFile(file, 'confidential')
  }

  function handleNewChat() {
    startNewChat()
    setMobileOpen(false)
    navigate('/chat')
  }

  function handleOpenThread(id) {
    openThread(id)
    setMobileOpen(false)
    navigate('/chat')
  }

  function handleSignOut() {
    setConfirmSignOut(false)
    signOut()
    navigate('/login?mode=login')
  }

  const avatarLetter = (userEmail || 'G').charAt(0).toUpperCase()
  const providerLabel =
    provider === 'openai'
      ? 'Groq / OpenAI'
      : provider === 'ollama'
        ? 'Ollama Local'
        : 'Gemini 2.5'

  const statusLabel = !connected
    ? 'Connect Database'
    : hasSupabase && hasLiveDb
      ? 'Supabase + Data DB Connected'
      : hasSupabase
        ? 'Supabase Storage Connected'
        : 'Data DB Connected (No Upload Storage)'

  return (
    <div className="ws-app">
      {mobileOpen && (
        <div
          className="ws-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`ws-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label="Workspace Navigation"
      >
        <div className="ws-sb-top">
          <button type="button" className="ws-sb-brand" onClick={() => navigate('/')}>
            <img src="/assets/logo.svg" alt="QueryBridge AI" />
            {!collapsed && <span>QueryBridge</span>}
          </button>
          <button
            type="button"
            className="ws-sb-icon-btn"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((v) => !v)}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <button type="button" className="ws-sb-new" onClick={handleNewChat} title="New chat">
          <span className="ws-sb-new-plus">
            <Plus size={14} />
          </span>
          {!collapsed && <span>New chat</span>}
        </button>

        <div className="ws-sb-nav-group">
          <button
            type="button"
            className={`ws-sb-item ${location.pathname === '/setup' ? 'active' : ''}`}
            title="Databases"
            onClick={() => {
              setMobileOpen(false)
              navigate('/setup')
            }}
          >
            <Database size={15} />
            {!collapsed && <span>Databases</span>}
          </button>
          <button
            type="button"
            className={`ws-sb-item ${filesDrawerOpen ? 'active' : ''}`}
            title="Files"
            onClick={() => {
              setMobileOpen(false)
              setFilesDrawerOpen(true)
            }}
          >
            <FolderOpen size={15} />
            {!collapsed && <span>Files</span>}
          </button>
        </div>

        {!collapsed && <div className="ws-sb-sec">Recents</div>}
        <div className="ws-sb-list">
          {threads.length ? (
            threads.map((thr) => {
              const IconComp = THREAD_ICONS[thr.id] || MessageSquare
              const isActive = location.pathname === '/chat' && activeThreadId === thr.id
              return (
                <div key={thr.id} className={`ws-sb-thread-wrap ${isActive ? 'active' : ''}`}>
                  <button
                    type="button"
                    className={`ws-sb-thread ${isActive ? 'active' : ''}`}
                    onClick={() => handleOpenThread(thr.id)}
                    title={thr.title}
                  >
                    <IconComp size={14} className="ws-sb-thread-ico" />
                    {!collapsed && <span className="ws-sb-thread-title">{thr.title}</span>}
                  </button>
                  {!collapsed && (
                    <button
                      type="button"
                      className="ws-sb-thread-del"
                      title={`Delete ${thr.title}`}
                      aria-label={`Delete ${thr.title}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        deleteThread(thr.id)
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              )
            })
          ) : (
            !collapsed && <span className="ws-sb-empty">No recent chats yet</span>
          )}
        </div>

        <div className="ws-sb-foot">
          <div className="ws-sb-account">
            <span className="ws-avatar-ring">{avatarLetter}</span>
            {!collapsed && (
              <div className="ws-sb-account-meta">
                <span className="ws-sb-account-email">{userEmail}</span>
                <span className={`ws-sb-account-state ${connected ? 'ok' : ''}`}>
                  {connected ? 'Connected' : 'Setup required'}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="ws-sb-signout-icon"
            onClick={() => setConfirmSignOut(true)}
            title="Sign Out"
            aria-label="Sign Out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="ws-main">
        <header className="ws-bar">
          <div className="ws-bar-left">
            <button
              type="button"
              className="ws-mobile-btn"
              aria-label="Open menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              <Menu size={17} />
            </button>
            <button
              type="button"
              className={`ws-status-pill ${connected ? 'ok' : ''}`}
              onClick={() => navigate('/setup')}
            >
              <span className="ws-status-dot" />
              <span>{statusLabel}</span>
            </button>
            {connected && !hasSupabase && (
              <button
                type="button"
                className="ws-supabase-nudge"
                onClick={() => navigate('/setup?focus=supabase')}
              >
                + Connect Empty Supabase for Uploads
              </button>
            )}
          </div>

          <div className="ws-bar-right">
            <span className="ws-model-chip">{providerLabel} · Guarded</span>
          </div>
        </header>

        <div className="ws-body">{children}</div>
      </div>

      {filesDrawerOpen && (
        <div
          className="ws-drawer-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Files and Output Folders"
          onClick={() => setFilesDrawerOpen(false)}
        >
          <aside className="ws-drawer" onClick={(e) => e.stopPropagation()}>
            <input
              ref={drawerFileRef}
              type="file"
              style={{ display: 'none' }}
              accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png"
              onChange={handleDrawerFileSelect}
            />

            <div className="ws-drawer-head">
              <div>
                <h3>Files &amp; Output Folders</h3>
                <p>Uploaded docs and saved reports inside your private workspace.</p>
              </div>
              <button
                type="button"
                className="ws-drawer-x"
                aria-label="Close files drawer"
                onClick={() => setFilesDrawerOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="ws-drawer-upload">
              <div>
                <strong>
                  {hasSupabase ? 'Upload PDF, Word, Excel or CSV' : 'Upload Storage Required'}
                </strong>
                <span>
                  {connected && !hasSupabase
                    ? 'You connected a Data DB only. Connect an empty Supabase to upload files.'
                    : 'Stored strictly in your private Supabase workspace.'}
                </span>
              </div>
              <button
                type="button"
                className="ws-drawer-upload-btn"
                disabled={uploadingFile}
                onClick={handleDrawerUploadTrigger}
              >
                <Upload size={13} />
                <span>
                  {uploadingFile ? 'Uploading...' : hasSupabase ? 'Upload' : 'Connect Supabase'}
                </span>
              </button>
            </div>

            {workspaceError && (
              <div className="ws-drawer-error" role="alert">
                <span>{workspaceError}</span>
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={clearWorkspaceError}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="ws-drawer-scroll">
              <div className="ws-drawer-sec">
                <FileText size={14} color="#6929c4" />
                <span>Indexed Knowledge Files ({documents.length})</span>
              </div>
              <div className="ws-drawer-list">
                {documents.length ? (
                  documents.map((doc) => (
                    <div key={doc.name} className="ws-drawer-row">
                      <div className="ws-drawer-row-main">
                        <strong>{doc.name}</strong>
                        <span>
                          {doc.scope} · {doc.parser}
                        </span>
                      </div>
                      <div className="ws-drawer-row-actions">
                        <span className="ws-drawer-badge">{doc.status}</span>
                        <button
                          type="button"
                          className="ws-drawer-del"
                          aria-label={`Remove ${doc.name}`}
                          title="Remove file"
                          onClick={() => removeDocument(doc.name)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="ws-drawer-empty">No indexed files in workspace yet.</div>
                )}
              </div>

              <div className="ws-drawer-sec">
                <FolderOpen size={14} color="#6929c4" />
                <span>Saved Output Folders ({artifacts.length})</span>
              </div>
              <div className="ws-drawer-list">
                {artifacts.length ? (
                  artifacts.map((art) => (
                    <div key={art.id} className="ws-drawer-row">
                      <div className="ws-drawer-row-main">
                        <strong>{art.name}</strong>
                        <span>{art.note}</span>
                      </div>
                      <div className="ws-drawer-row-actions">
                        <button
                          type="button"
                          className="ws-drawer-open"
                          onClick={() => {
                            setFilesDrawerOpen(false)
                            handleOpenThread(art.threadId)
                          }}
                        >
                          <span>Open</span>
                          <ArrowRight size={12} />
                        </button>
                        <button
                          type="button"
                          className="ws-drawer-del"
                          aria-label={`Remove ${art.name}`}
                          title="Remove export"
                          onClick={() => removeArtifact(art.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="ws-drawer-empty">No saved exports yet.</div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      {confirmSignOut && (
        <div
          className="ws-gate-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ws-signout-title"
          onClick={() => setConfirmSignOut(false)}
        >
          <div className="ws-gate-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ws-gate-modal-top">
              <span className="ws-gate-badge">CONFIRM SIGN OUT</span>
              <h3 id="ws-signout-title">Sign out of QueryBridge AI?</h3>
              <p>
                Your active session connection will be locked. Saved API key preference stays
                only if you opted in on the setup screen.
              </p>
            </div>
            <div className="ws-gate-actions">
              <button
                type="button"
                className="ws-gate-close"
                onClick={() => setConfirmSignOut(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ws-gate-primary"
                onClick={handleSignOut}
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {supabaseGateOpen && (
        <div
          className="ws-gate-modal-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Create and connect your Supabase"
        >
          <div className="ws-gate-modal">
            <div className="ws-gate-modal-top">
              <span className="ws-gate-badge">SUPABASE STORAGE REQUIRED FOR UPLOADS</span>
              <h3>Create &amp; connect your empty Supabase</h3>
              <p>
                Uploaded PDFs, Word docs, and Excel/CSV files are stored strictly inside your own
                Supabase database — never on QueryBridge servers.
              </p>
            </div>

            <ol className="ws-gate-steps">
              <li>Create a free empty project at supabase.com</li>
              <li>Copy its PostgreSQL Session Pooler URI (Port 5432)</li>
              <li>Paste it in Workspace Setup alongside your existing Data DB</li>
            </ol>

            <div className="ws-gate-actions">
              <button
                type="button"
                className="ws-gate-primary"
                onClick={() => {
                  setSupabaseGateOpen(false)
                  navigate('/setup?focus=supabase')
                }}
              >
                Create &amp; Connect Supabase →
              </button>
              <button
                type="button"
                className="ws-gate-close"
                onClick={() => setSupabaseGateOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
