import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Database,
  FolderOpen,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Shield,
  Users,
  Lock,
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
    supabaseGateOpen,
    setSupabaseGateOpen,
    startNewChat,
    openThread,
    disconnectDb,
    signOut,
  } = useWorkspace()

  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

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

  function handleDisconnect() {
    disconnectDb()
    setMobileOpen(false)
    navigate('/chat')
  }

  function handleSignOut() {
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
            title="Toggle sidebar"
            aria-label="Toggle sidebar"
            onClick={() => setCollapsed((v) => !v)}
          >
            <PanelLeftClose size={16} />
          </button>
        </div>

        <button type="button" className="ws-sb-new" onClick={handleNewChat}>
          <span className="ws-sb-new-plus">
            <Plus size={14} />
          </span>
          {!collapsed && <span>New chat</span>}
        </button>

        <div className="ws-sb-nav-group">
          <button
            type="button"
            className={`ws-sb-item ${location.pathname === '/setup' ? 'active' : ''}`}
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
            className={`ws-sb-item ${location.pathname === '/files' ? 'active' : ''}`}
            onClick={() => {
              setMobileOpen(false)
              navigate('/files')
            }}
          >
            <FolderOpen size={15} />
            {!collapsed && <span>Files &amp; Folders</span>}
          </button>
          <button
            type="button"
            className={`ws-sb-item ${location.pathname === '/events' ? 'active' : ''}`}
            onClick={() => {
              setMobileOpen(false)
              navigate('/events')
            }}
          >
            <Shield size={15} />
            {!collapsed && <span>Security Logs</span>}
          </button>
        </div>

        {!collapsed && <div className="ws-sb-sec">Recents</div>}
        <div className="ws-sb-list">
          {threads.map((thr) => {
            const IconComp = THREAD_ICONS[thr.id] || MessageSquare
            const isActive = location.pathname === '/chat' && activeThreadId === thr.id
            return (
              <button
                key={thr.id}
                type="button"
                className={`ws-sb-thread ${isActive ? 'active' : ''}`}
                onClick={() => handleOpenThread(thr.id)}
                title={thr.title}
              >
                <IconComp size={14} className="ws-sb-thread-ico" />
                {!collapsed && <span className="ws-sb-thread-title">{thr.title}</span>}
              </button>
            )
          })}
        </div>

        <div className="ws-sb-foot">
          <div className="ws-sb-account">
            <span className="ws-avatar-ring">{avatarLetter}</span>
            {!collapsed && (
              <div className="ws-sb-account-meta">
                <span className="ws-sb-account-email">{userEmail}</span>
                <span className={`ws-sb-account-state ${connected ? 'ok' : ''}`}>
                  {connected ? 'Database connected' : 'Setup required'}
                </span>
              </div>
            )}
          </div>

          <div className="ws-sb-foot-actions">
            {connected && (
              <button
                type="button"
                className="ws-sb-mini-action"
                onClick={handleDisconnect}
                title="Disconnect DB"
              >
                <Lock size={13} />
                {!collapsed && <span>Disconnect</span>}
              </button>
            )}
            <button
              type="button"
              className="ws-sb-mini-action"
              onClick={handleSignOut}
              title="Sign Out"
            >
              <LogOut size={13} />
              {!collapsed && <span>Sign Out</span>}
            </button>
          </div>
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
