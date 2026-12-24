import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Trash2,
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
    llmModel,
    threads,
    activeThreadId,
    userEmail,
    userName,
    artifacts,
    workspaceError,
    clearWorkspaceError,
    filesDrawerOpen,
    setFilesDrawerOpen,
    startNewChat,
    openThread,
    downloadArtifact,
    deleteThread,
    removeArtifact,
    signOut,
  } = useWorkspace()

  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [artifactSearch, setArtifactSearch] = useState('')

  const filteredArtifacts = useMemo(() => {
    const q = artifactSearch.trim().toLowerCase()
    if (!q) return artifacts
    return artifacts.filter(
      (a) =>
        String(a.name || '').toLowerCase().includes(q) ||
        String(a.note || '').toLowerCase().includes(q)
    )
  }, [artifacts, artifactSearch])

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

  const avatarLetter = (userName || userEmail || 'G').charAt(0).toUpperCase()
  const baseProviderLabel =
    provider === 'groq' || provider === 'llama'
      ? 'Groq'
      : provider === 'openai'
        ? 'OpenAI'
        : provider === 'ollama'
          ? 'Ollama Local'
          : 'Google Gemini'
  const providerLabel = llmModel ? `${baseProviderLabel} · ${llmModel}` : baseProviderLabel

  const statusLabel = !connected
    ? 'Setup Required'
    : hasSupabase || hasLiveDb
      ? 'Data DB Connected'
      : 'AI Session Active'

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
            <img src="/assets/logo.png" alt="QueryBridge AI" />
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
                <span className="ws-sb-account-email">{userName || userEmail}</span>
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
          aria-label="Generated Files"
          onClick={() => setFilesDrawerOpen(false)}
        >
          <aside className="ws-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="ws-drawer-head">
              <div>
                <h3>Generated Files</h3>
                <p>PDF, Excel, Word, CSV, and Markdown files stored in Neon from your chats.</p>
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

            <div className="ws-drawer-search">
              <Search size={14} />
              <input
                type="search"
                placeholder="Search generated PDF, Excel, Word, CSV, or MD..."
                value={artifactSearch}
                onChange={(e) => setArtifactSearch(e.target.value)}
              />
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
                <FolderOpen size={14} color="#6929c4" />
                <span>Generated Exports ({filteredArtifacts.length})</span>
              </div>
              <div className="ws-drawer-list">
                {filteredArtifacts.length ? (
                  filteredArtifacts.map((art) => {
                    const low = String(art.name || '').toLowerCase()
                    const icoCls = low.endsWith('.xlsx')
                      ? 'xlsx'
                      : low.endsWith('.csv')
                        ? 'csv'
                        : low.endsWith('.docx')
                          ? 'docx'
                          : low.endsWith('.md')
                            ? 'md'
                            : 'pdf'
                    const isTableFmt = icoCls === 'xlsx' || icoCls === 'csv'
                    return (
                      <div key={art.id} className="ws-drawer-row">
                        <div className="ws-drawer-row-main ws-drawer-art-main">
                          <span className={`ws-art-ico ${icoCls}`}>
                            {isTableFmt ? <FileSpreadsheet size={14} /> : <FileText size={14} />}
                          </span>
                          <div className="ws-drawer-art-text">
                            <strong>{art.name}</strong>
                            <span>{art.note}</span>
                          </div>
                        </div>
                        <div className="ws-drawer-row-actions">
                          <button
                            type="button"
                            className="ws-drawer-open"
                            title="Download file"
                            onClick={() => downloadArtifact(art)}
                          >
                            <Download size={12} />
                            <span>Download</span>
                          </button>
                          {art.threadId && (
                            <button
                              type="button"
                              className="ws-drawer-open"
                              title="Open source chat"
                              onClick={() => {
                                setFilesDrawerOpen(false)
                                handleOpenThread(art.threadId)
                              }}
                            >
                              <ArrowRight size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="ws-drawer-del"
                            aria-label={`Remove ${art.name}`}
                            title="Delete generated file"
                            onClick={() => removeArtifact(art.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="ws-drawer-empty">
                    {artifactSearch.trim()
                      ? `No generated files matching "${artifactSearch.trim()}".`
                      : 'No generated files yet. Use Save PDF, Save Excel, Save Word, Save CSV, or Save MD on any chat reply.'}
                  </div>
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
    </div>
  )
}
