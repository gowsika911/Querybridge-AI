import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  Database,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useWorkspace } from '../context/WorkspaceContext'
import PurpleWaveBackdrop from '../components/PurpleWaveBackdrop'
import api from '../services/api'
import { formatApiError } from '../utils/apiError'
import './SetupPage.css'

function SetupPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const needsSupabase = searchParams.get('focus') === 'supabase'
  const {
    connectSession,
    dbUri: savedDbUri,
    liveDbUri: savedLiveUri,
    provider: savedProv,
    llmModel: savedModel,
  } = useWorkspace()

  const [liveDbUri, setLiveDbUri] = useState(savedLiveUri || savedDbUri || '')
  const [provider, setProvider] = useState(savedProv || 'gemini')
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem('qb_saved_api_key') || ''
    } catch {
      return ''
    }
  })
  const [rememberApiKey, setRememberApiKey] = useState(() => {
    try {
      return Boolean(localStorage.getItem('qb_saved_api_key'))
    } catch {
      return false
    }
  })
  const [models, setModels] = useState([])
  const [selectedModel, setSelectedModel] = useState(savedModel || '')
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsStatus, setModelsStatus] = useState('')
  const [modelsError, setModelsError] = useState('')
  const [showDbUri, setShowDbUri] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState(null)
  const modelsAbortRef = useRef(null)

  async function fetchAvailableModels(targetProvider, targetKey) {
    const trimmedKey = (targetKey || '').trim()
    modelsAbortRef.current?.abort()
    if (!trimmedKey || trimmedKey.length < 8) {
      modelsAbortRef.current = null
      setModels([])
      setSelectedModel('')
      setModelsStatus('')
      setModelsError('')
      return
    }

    const controller = new AbortController()
    modelsAbortRef.current = controller
    setModelsLoading(true)
    setModelsError('')
    setModelsStatus('Checking live models for your API key...')
    try {
      const res = await api.post(
        '/api/models',
        {
          llm_provider: targetProvider,
          api_key: trimmedKey,
          verify: true,
        },
        { signal: controller.signal }
      )
      const list = Array.isArray(res.data?.models) ? res.data.models : []
      setModels(list)
      const preferred =
        res.data?.default_model || (list.length > 0 ? list[0].id : '')
      setSelectedModel(preferred)
      if (list.length > 0) {
        setModelsStatus(`${list.length} active model(s) loaded for ${targetProvider.toUpperCase()}`)
      } else {
        setModelsStatus('')
        setModelsError('No active working models found for this API key right now.')
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') {
        return
      }
      setModels([])
      setSelectedModel('')
      setModelsStatus('')
      setModelsError(formatApiError(err, 'Could not verify models for this API key.'))
    } finally {
      if (modelsAbortRef.current === controller) {
        modelsAbortRef.current = null
        setModelsLoading(false)
      }
    }
  }

  useEffect(() => {
    const trimmed = apiKey.trim()
    if (!trimmed || trimmed.length < 10) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      fetchAvailableModels(provider, trimmed)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [provider, apiKey])

  async function handleConnect(e) {
    e.preventDefault()
    const cleanUri = liveDbUri.trim()
    const cleanKey = apiKey.trim()

    if (!cleanKey) {
      setError('API Key is required.')
      return
    }

    setLoading(true)
    setError('')
    setConnection(null)

    try {
      if (rememberApiKey && apiKey.trim()) {
        localStorage.setItem('qb_saved_api_key', apiKey.trim())
      } else {
        localStorage.removeItem('qb_saved_api_key')
      }
      localStorage.setItem('qb_llm_provider', provider)
    } catch {
      // ignore storage errors
    }

    try {
      const response = await api.post('/api/connect-supabase', {
        db_uri: cleanUri || null,
        live_db_uri: null,
        llm_provider: provider,
        llm_model: selectedModel || null,
        api_key: cleanKey,
      })

      setConnection(response.data)
      connectSession({
        nextDbUri: cleanUri,
        nextLiveDbUri: '',
        nextProvider: provider,
        nextLlmModel: selectedModel || '',
        nextAvailableModels: models,
        nextApiKey: cleanKey,
        nextSessionToken: response.data?.session_token || '',
        backendDocs: response.data?.documents || [],
        backendTables: response.data?.tables || [],
      })
      navigate('/chat')
    } catch (err) {
      setError(formatApiError(err, 'Connection failed.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="setup-page">
      <PurpleWaveBackdrop />

      <header className="setup-navbar">
        <div className="setup-navbar-inner">
          <Link to="/" className="setup-logo">
            <img src="/assets/logo.png" alt="QueryBridge AI" className="setup-logo-img" />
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
            Pick your AI Provider and enter your API Key to open the workspace, or connect your
            Existing Data DB (Read-Only SQL) to query tables in chat. Credentials stay in session
            memory only.
          </p>

          <div className="setup-flow-pills" aria-label="Database roles">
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
                Enter your AI API key below to open your workspace, with or without a database URI.
              </p>

              {needsSupabase && (
                <div className="setup-nudge-banner">
                  <strong>Database connection needed:</strong> Paste your Read-Only Postgres or
                  Supabase URI and your AI API key below to continue.
                </div>
              )}

              <form onSubmit={handleConnect} className="setup-form" autoComplete="off">
                <div className="setup-field">
                  <label htmlFor="setup-live-uri">Existing Data DB URI (Read-Only SQL)</label>
                  <div className="setup-password-wrapper">
                    <input
                      id="setup-live-uri"
                      type={showDbUri ? 'text' : 'password'}
                      placeholder="Paste your Read-Only Postgres URI"
                      autoFocus={needsSupabase}
                      value={liveDbUri}
                      onChange={(e) => setLiveDbUri(e.target.value)}
                    />
                    <button
                      type="button"
                      className="setup-show-password"
                      aria-label={showDbUri ? 'Hide URI' : 'Show URI'}
                      onClick={() => setShowDbUri(!showDbUri)}
                    >
                      {showDbUri ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div className="setup-field-row">
                  <div className="setup-field">
                    <label htmlFor="setup-provider">AI Provider</label>
                    <select
                      id="setup-provider"
                      value={provider}
                      onChange={(e) => {
                        setProvider(e.target.value)
                        setModels([])
                        setSelectedModel('')
                        setModelsStatus('')
                        setModelsError('')
                      }}
                    >
                      <option value="gemini">Google Gemini</option>
                      <option value="groq">Groq (Free Models)</option>
                      <option value="openai">OpenAI</option>
                    </select>
                  </div>

                  <div className="setup-field">
                    <label htmlFor="setup-api-key">API Key *</label>
                    <input
                      id="setup-api-key"
                      type="password"
                      placeholder="Enter required API key"
                      required
                      value={apiKey}
                      onChange={(e) => {
                        const nextKey = e.target.value
                        setApiKey(nextKey)
                        if (nextKey.trim().length < 10) {
                          setModels([])
                          setSelectedModel('')
                          setModelsStatus('')
                          setModelsError('')
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="setup-field">
                  <div className="setup-field-head">
                    <label htmlFor="setup-model">Available Models (For Entered Key)</label>
                    <button
                      type="button"
                      className="setup-refresh-models"
                      disabled={modelsLoading || !apiKey.trim()}
                      onClick={() => fetchAvailableModels(provider, apiKey)}
                    >
                      <RefreshCw size={11} className={modelsLoading ? 'spin' : ''} />
                      <span>{modelsLoading ? 'Checking...' : 'Load models'}</span>
                    </button>
                  </div>
                  <select
                    id="setup-model"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    disabled={modelsLoading || models.length === 0}
                  >
                    {models.length === 0 ? (
                      <option value="">
                        {modelsLoading
                          ? 'Detecting available models...'
                          : 'Enter API key above to load available models'}
                      </option>
                    ) : (
                      models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label && m.label !== m.id ? `${m.label} (${m.id})` : m.id}
                        </option>
                      ))
                    )}
                  </select>
                  {modelsStatus && <div className="setup-models-status">{modelsStatus}</div>}
                  {modelsError && <div className="setup-models-error">{modelsError}</div>}
                </div>

                <label className="setup-remember-row">
                  <input
                    type="checkbox"
                    checked={rememberApiKey}
                    onChange={(e) => {
                      const next = e.target.checked
                      setRememberApiKey(next)
                      if (!next) {
                        try {
                          localStorage.removeItem('qb_saved_api_key')
                        } catch {
                          // ignore storage errors
                        }
                      }
                    }}
                  />
                  <span>Remember API key on this browser (avoid re-entering after sign out)</span>
                </label>

                {error && <div className="setup-error">{error}</div>}

                <button type="submit" className="setup-submit" disabled={loading}>
                  {loading ? 'Connecting securely...' : 'Connect & Open Workspace'}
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
