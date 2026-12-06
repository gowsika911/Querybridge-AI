
import { useState } from 'react'
import api from '../services/api'
import './SetupPage.css'

function SetupPage({ onConnected }) {
  const [dbUri, setDbUri] = useState('')
  const [liveDbUri, setLiveDbUri] = useState('')
  const [provider, setProvider] = useState('gemini')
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

      // Pass connection details to the parent application.
      onConnected?.({
        dbUri,
        liveDbUri,
        provider,
        apiKey,
        connectionData: response.data,
      })
    } catch (err) {
      const detail = err.response?.data?.detail
      setError(
        typeof detail === 'string'
          ? detail
          : err.message || 'Connection failed. Please try again.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="setup-page">
      <nav className="setup-navbar">
        <div className="setup-logo">
          <div className="setup-logo-icon">Q</div>
          <span>Query<b>Bridge</b> AI</span>
        </div>
        <span className="setup-nav-text">Secure Database Connection</span>
      </nav>

      <main className="setup-container">
        <section className="setup-info">
          <span className="setup-tag">STEP 02 · CONFIGURATION</span>

          <h1>
            Connect your
            <span> secure workspace.</span>
          </h1>

          <p>
            Connect your Supabase database to QueryBridge AI.
            Your database remains under your control while
            our platform helps you explore your data.
          </p>

          <div className="setup-feature">
            <span>01</span>
            <div>
              <h3>Secure connection</h3>
              <p>Connect using your PostgreSQL connection URI.</p>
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
              <p>Choose the AI provider for your future queries.</p>
            </div>
          </div>
        </section>

        <section className="setup-card">
          <div className="setup-card-icon">↔</div>

          <span className="setup-welcome">DATABASE CONFIGURATION</span>
          <h2>Secure Session Setup</h2>
          <p className="setup-description">
            Enter your database and AI provider details.
          </p>

          <form onSubmit={handleConnect}>
            <div className="setup-field">
              <label>Supabase Database URI *</label>
              <div className="setup-password-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="postgresql://user:password@host:port/database"
                  value={dbUri}
                  onChange={(e) => setDbUri(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="setup-show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="setup-field">
              <label>Company Live Database URI (Optional)</label>
              <input
                type="password"
                placeholder="Enter read-only database URI"
                value={liveDbUri}
                onChange={(e) => setLiveDbUri(e.target.value)}
              />
            </div>

            <div className="setup-field">
              <label>AI Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="ollama">Ollama</option>
              </select>
            </div>

            <div className="setup-field">
              <label>AI API Key (Optional)</label>
              <input
                type="password"
                placeholder="Enter your AI provider API key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>

            {error && (
              <div className="setup-error">{error}</div>
            )}

            <button
              type="submit"
              className="setup-submit"
              disabled={loading}
            >
              {loading ? 'Connecting...' : 'Connect Securely →'}
            </button>
          </form>

          {connection && (
            <div className="setup-success">
              <h3>✓ Database Connected Successfully!</h3>
              <p>
                Tables discovered: {connection.tables?.length ?? 0}
              </p>
              <p>
                Documents found: {connection.documents?.length ?? 0}
              </p>
              <p>
                Live database: {connection.live_db_connected ? 'Connected' : 'Not connected'}
              </p>
            </div>
          )}

          <div className="setup-footer">
            <span>●</span> Your credentials are not displayed after submission.
          </div>
        </section>
      </main>
    </div>
  )
}

export default SetupPage
