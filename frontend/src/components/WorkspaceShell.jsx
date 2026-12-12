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
    provider,
    threads,
    activeThreadId,
    userEmail,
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

  return (
    <div className="ws-app">
      <aside
        className={`ws-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label="Workspace Navigation"
      >
        <div className="ws-sb-top">
          <div className="ws-sb-brand" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
            <img src="/assets/logo.svg" alt="QueryBridge" />
            {!collapsed && (
              <div>
                <span>QueryBridge</span>
                <span className="ws-sb-sub">Purple Studio</span>
              </div>
            )}
          </div>
          <button
            type="button"
            className="ws-sb-icon-btn"
            title="Toggle Sidebar"
            onClick={() => setCollapsed((v) => !v)}
          >
            <PanelLeftClose size={16} />
          </button>
        </div>

        <button type="button" className="ws-sb-new" onClick={handleNewChat}>
          <span className="ws-sb-new-plus">
            <Plus size={14} />
          </span>
          {!collapsed && <span>New Chat</span>}
        </button>

        {!collapsed && <div className="ws-sb-sec">Recent Threads</div>}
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
              >
                <IconComp size={15} className="ws-sb-thread-ico" />
                {!collapsed && (
                  <span className="ws-sb-thread-meta">
                    <span className="ws-sb-thread-title">{thr.title}</span>
                    <span className="ws-sb-thread-sub">{thr.subtitle}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {!collapsed && <div className="ws-sb-sec">Workspace</div>}
        <button
          type="button"
          className={`ws-sb-item ${location.pathname === '/setup' ? 'active' : ''}`}
          onClick={() => {
            setMobileOpen(false)
            navigate('/setup')
          }}
        >
          <Database size={15} />
          {!collapsed && <span>Connect Databases</span>}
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
          {!collapsed && <span>Output Folders</span>}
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
          {!collapsed && <span>Event &amp; Security</span>}
        </button>

        <div className="ws-sb-foot">
          <button
            type="button"
            className="ws-sb-item ws-sb-disconnect"
            onClick={handleDisconnect}
          >
            <LogOut size={15} />
            {!collapsed && <span>Disconnect DB</span>}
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
              <span>{connected ? 'Connected · Zone 2 + 3' : 'Disconnected · Setup DB'}</span>
            </button>
            <span className="ws-model-chip">
              {provider === 'openai'
                ? 'Groq / OpenAI'
                : provider === 'ollama'
                  ? 'Ollama Local'
                  : 'Gemini 2.5'}{' '}
              · Read-Only Guard
            </span>
          </div>

          <div className="ws-bar-right">
            <div className="ws-user-chip">
              <span className="ws-avatar-ring">{avatarLetter}</span>
              <span>{userEmail}</span>
            </div>
            <button type="button" className="ws-signout-btn" onClick={handleSignOut}>
              Sign Out
            </button>
          </div>
        </header>

        <div className="ws-body">{children}</div>
      </div>
    </div>
  )
}
