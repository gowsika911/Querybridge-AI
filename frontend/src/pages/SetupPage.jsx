import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  Plus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useWorkspace } from '../context/WorkspaceContext'
import api from '../services/api'
import './SetupPage.css'

const WAVE_COUNT = 11
const WAVE_INDICES = Array.from({ length: WAVE_COUNT }, (_, i) => i)

function SetupPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const needsSupabase = searchParams.get('focus') === 'supabase'
  const { connectSession, dbUri: savedDbUri, liveDbUri: savedLiveUri, provider: savedProv } =
    useWorkspace()

  const [dbUri, setDbUri] = useState(savedDbUri)
  const [liveDbUri, setLiveDbUri] = useState(savedLiveUri)
  const [provider, setProvider] = useState(savedProv || 'gemini')
  const [apiKey, setApiKey] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState(null)

  async function handleConnect(e) {
    e.preventDefault()
    if (!dbUri.trim() && !liveDbUri.trim()) {
      setError('Connect at least one database (Empty Supabase or Existing Data DB), or try Demo Workspace.')
      return
    }
    setLoading(true)
    setError('')
    setConnection(null)

    try {
      const response = await api.post('/api/connect-supabase', {
        db_uri: dbUri.trim() || null,
        live_db_uri: liveDbUri.trim() || null,
        llm_provider: provider,
        api_key: apiKey || null,
      })

      setConnection(response.data)
      connectSession({
        nextDbUri: dbUri.trim(),
        nextLiveDbUri: liveDbUri.trim(),
        nextProvider: provider,
        nextApiKey: apiKey,
        demoMode: false,
      })
      navigate('/chat')
    } catch (err) {
      // Allow previewing the workspace smoothly if local FastAPI server isn't running
      if (!err.response) {
        connectSession({
          nextDbUri: dbUri.trim(),
          nextLiveDbUri: liveDbUri.trim(),
          nextProvider: provider,
          nextApiKey: apiKey,
          demoMode: false,
        })
        navigate('/chat')
        return
      }
      const detail = err.response?.data?.detail
      setError(typeof detail === 'string' ? detail : err.message || 'Connection failed.')
    } finally {
      setLoading(false)
    }
  }

  function handleDemoWorkspace() {
    connectSession({
      nextDbUri: '',
      nextLiveDbUri: '',
      nextProvider: provider,
      nextApiKey: '',
      demoMode: true,
    })
    navigate('/chat')
  }

  return (
    <div className="setup-page">
      {/* Option 1 + 2 Minimal Bottom Silk Waves */}
      <div className="setup-ambient" aria-hidden="true">
        <svg className="setup-wave-svg" viewBox="0 0 1440 820" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="qbSetupWave" x1="0%" y1="85%" x2="100%" y2="55%">
              <stop offset="0%" stopColor="#6929C4" stopOpacity="0.06" />
              <stop offset="30%" stopColor="#6929C4" stopOpacity="0.14" />
              <stop offset="55%" stopColor="#8538E8" stopOpacity="0.17" />
              <stop offset="82%" stopColor="#6025C9" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#8538E8" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <g>
            {WAVE_INDICES.map((i) => {
              const t = (i / (WAVE_COUNT - 1)) * 2 - 1
              const y0 = 755 + t * 52
              const c1y = 635 + t * 58
              const c2y = 775 + t * 26
              const py = 738 - t * 3
              const c3y = 701 - t * 32
              const c4y = 590 - t * 56
              const ey = 625 - t * 72
              const edgeWeight = 0.55 + 0.45 * Math.abs(t)

              return (
                <path
                  key={i}
                  d={`M -50 ${y0.toFixed(1)} C 190 ${c1y.toFixed(1)}, 430 ${c2y.toFixed(1)}, 600 ${py.toFixed(1)} C 770 ${c3y.toFixed(1)}, 1010 ${c4y.toFixed(1)}, 1490 ${ey.toFixed(1)}`}
                  fill="none"
                  stroke="url(#qbSetupWave)"
                  strokeOpacity={edgeWeight.toFixed(2)}
                  strokeWidth="0.95"
                />
              )
            })}
          </g>
        </svg>
      </div>

      <header className="setup-navbar">
        <div className="setup-navbar-inner">
          <Link to="/" className="setup-logo">
            <img src="/assets/logo.svg" alt="QueryBridge AI" className="setup-logo-img" />
            <span>QueryBridge AI</span>
          </Link>

          <div className="setup-nav-right">
            <Link to="/chat" className="setup-nav-pill">
              <ArrowLeft size={13} />
              <span>Workspace Chat</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="setup-container">
        <section className="setup-info">
          <div className="setup-eyebrow">
            <span className="setup-eyebrow-dot" aria-hidden="true" />
            <span>STEP 02 · WORKSPACE ACCESS</span>
          </div>

          <h1>
            Connect your
            <br />
            data workspace.
          </h1>

          <p className="setup-lead">
            Link an empty Supabase to store uploaded files, your existing Read-Only DB to query
            tables, or both. Credentials stay in session memory only.
          </p>

          <div className="setup-flow-pills" aria-label="Database roles">
            <span className="setup-step-pill">
              <FileUp size={12} />
              <span>Empty Supabase (Uploads)</span>
            </span>
            <Plus size={13} className="setup-step-sep" />
            <span className="setup-step-pill">
              <Database size={12} />
              <span>Data DB (SQL)</span>
            </span>
            <Plus size={13} className="setup-step-sep" />
            <span className="setup-step-pill">
              <Sparkles size={12} />
              <span>AI Chat</span>
            </span>
          </div>
        </section>

        <section className="setup-card-col" aria-label="Connect databases">
          <div className="setup-card-stack">
            <div className="setup-card-backdrop" aria-hidden="true" />

            <div className="setup-card">
              <h2>Connect databases</h2>
              <p className="setup-description">
                Provide at least one connection URI below to unlock your workspace.
              </p>

              {needsSupabase && (
                <div className="setup-nudge-banner">
                  <strong>Upload storage needed:</strong> Create an empty Supabase project and
                  paste its Session Pooler URI below to upload PDFs, Docs, or Spreadsheets.
                </div>
              )}

              <form onSubmit={handleConnect} className="setup-form" autoComplete="off">
                <div className="setup-field">
                  <div className="setup-field-head">
                    <label htmlFor="setup-db-uri">Empty Supabase URI (For File Uploads)</label>
                    <a
                      href="https://supabase.com/dashboard"
                      target="_blank"
                      rel="noreferrer"
                      className="setup-create-link"
                    >
                      <span>Create empty</span>
                      <ExternalLink size={11} />
                    </a>
                  </div>
                  <div className="setup-password-wrapper">
                    <input
                      id="setup-db-uri"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Paste empty Supabase Pooler URI"
                      autoFocus={needsSupabase}
                      value={dbUri}
                      onChange={(e) => setDbUri(e.target.value)}
                    />
                    <button
                      type="button"
                      className="setup-show-password"
                      aria-label={showPassword ? 'Hide URI' : 'Show URI'}
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div className="setup-field">
                  <label htmlFor="setup-live-uri">Existing Data DB URI (Read-Only SQL)</label>
                  <input
                    id="setup-live-uri"
                    type="password"
                    placeholder="Paste your Read-Only Postgres URI"
                    value={liveDbUri}
                    onChange={(e) => setLiveDbUri(e.target.value)}
                  />
                </div>

                <div className="setup-field-row">
                  <div className="setup-field">
                    <label htmlFor="setup-provider">AI Provider</label>
                    <select
                      id="setup-provider"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                    >
                      <option value="gemini">Google Gemini 2.5</option>
                      <option value="openai">Groq / OpenAI</option>
                      <option value="ollama">Ollama Local</option>
                    </select>
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-api-key">API Key (Optional)</label>
                    <input
                      id="setup-api-key"
                      type="password"
                      placeholder="Memory-only key"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                    />
                  </div>
                </div>

                {error && <div className="setup-error">{error}</div>}

                <button type="submit" className="setup-submit" disabled={loading}>
                  {loading ? 'Connecting securely...' : 'Connect & Open Workspace'}
                </button>

                <button type="button" className="setup-demo-btn" onClick={handleDemoWorkspace}>
                  Continue with Demo Workspace
                </button>
              </form>

              {connection && (
                <div className="setup-success">
                  <h3>
                    <Check size={15} /> Database Connected
                  </h3>
                  <p>
                    Tables: {connection.tables?.length ?? 0} · Docs:{' '}
                    {connection.documents?.length ?? 0}
                  </p>
                </div>
              )}

              <div className="setup-footer">
                <ShieldCheck size={14} />
                <span>Encrypted in active memory only · Never saved to disk</span>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

export default SetupPage
