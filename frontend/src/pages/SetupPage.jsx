import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeftRight, Check, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { useWorkspace } from '../context/WorkspaceContext'
import api from '../services/api'
import './SetupPage.css'

function SetupPage() {
  const navigate = useNavigate()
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
    setLoading(true)
    setError('')
    setConnection(null)

    try {
      const response = await api.post('/api/connect-supabase', {
        db_uri: dbUri,
        live_db_uri: liveDbUri || null,
        llm_provider: provider,
        api_key: apiKey || null,
      })

      setConnection(response.data)
      connectSession({
        nextDbUri: dbUri,
        nextLiveDbUri: liveDbUri,
        nextProvider: provider,
        nextApiKey: apiKey,
      })
      navigate('/chat')
    } catch (err) {
      // Allow previewing the workspace if backend isn't running locally
      if (!err.response) {
        connectSession({
          nextDbUri: dbUri || 'postgresql://postgres:demo@pooler.supabase.com:5432/postgres',
          nextLiveDbUri: liveDbUri,
          nextProvider: provider,
          nextApiKey: apiKey,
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
    })
    navigate('/chat')
  }

  return (
    <div className="setup-page">
      <nav className="setup-navbar">
        <div className="setup-logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
          <img src="/assets/logo.svg" alt="QueryBridge AI" width={34} height={34} />
          <span>
            Query<b>Bridge</b> AI
          </span>
        </div>
        <span className="setup-nav-text">Secure Database Connection</span>
      </nav>

      <main className="setup-container">
        <section className="setup-info">
          <span className="setup-tag">STEP 02 · CONFIGURATION</span>

          <h1>
            Connect your
            <span>secure workspace.</span>
          </h1>

          <p>
            Connect your Supabase database to QueryBridge AI. Your database remains under your
            control while our platform helps you explore your data.
          </p>

          <div className="setup-feature">
            <span>01</span>
            <div>
              <h3>Secure connection</h3>
              <p>Connect using your PostgreSQL Session Pooler URI (IPv4 5432).</p>
            </div>
          </div>

          <div className="setup-feature">
            <span>02</span>
            <div>
              <h3>Schema discovery</h3>
              <p>Automatically discover available tables and documents.</p>
            </div>
          </div>

          <div className="setup-feature">
            <span>03</span>
            <div>
              <h3>AI configuration</h3>
              <p>Choose Gemini, OpenAI, or Ollama — API keys live in Server RAM only.</p>
            </div>
          </div>
        </section>

        <section className="setup-card">
          <div className="setup-card-icon">
            <ArrowLeftRight size={20} />
          </div>

          <span className="setup-welcome">DATABASE CONFIGURATION</span>
          <h2>Secure Session Setup</h2>
          <p className="setup-description">Enter your database and AI provider details.</p>

          <form onSubmit={handleConnect}>
            <div className="setup-field">
              <label>Supabase Database URI *</label>
              <div className="setup-password-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="postgresql://postgres:password@pooler.supabase.com:5432/postgres"
                  value={dbUri}
                  onChange={(e) => setDbUri(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="setup-show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="setup-field">
              <label>Company Live Database URI (Optional · Read-Only)</label>
              <input
                type="password"
                placeholder="postgresql://qb_readonly:...@db.company.com:5432/prod"
                value={liveDbUri}
                onChange={(e) => setLiveDbUri(e.target.value)}
              />
            </div>

            <div className="setup-field">
              <label>AI Provider</label>
              <select value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="gemini">Google Gemini 2.5</option>
                <option value="openai">Groq / OpenAI</option>
                <option value="ollama">Ollama Local</option>
              </select>
            </div>

            <div className="setup-field">
              <label>AI API Key (Optional · RAM Only)</label>
              <input
                type="password"
                placeholder="Enter your runtime AI provider API key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>

            {error && <div className="setup-error">{error}</div>}

            <button type="submit" className="setup-submit" disabled={loading}>
              {loading ? 'Connecting...' : 'Connect Securely →'}
            </button>

            <button type="button" className="setup-demo-btn" onClick={handleDemoWorkspace}>
              Continue with Demo Workspace →
            </button>
          </form>

          {connection && (
            <div className="setup-success">
              <h3>
                <Check size={15} /> Database Connected Successfully
              </h3>
              <p>Tables discovered: {connection.tables?.length ?? 0}</p>
              <p>Documents found: {connection.documents?.length ?? 0}</p>
              <p>Live database: {connection.live_db_connected ? 'Connected' : 'Not connected'}</p>
            </div>
          )}

          <div className="setup-footer">
            <ShieldCheck size={13} />
            <span>Your credentials are encrypted in RAM and never written to browser storage.</span>
          </div>
        </section>
      </main>
    </div>
  )
}

export default SetupPage
