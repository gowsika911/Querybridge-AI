import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  Eye,
  EyeOff,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'
import api from '../services/api'
import './LoginPage.css'

function LoginPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const isLogin = searchParams.get('mode') !== 'register'
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setErrorMsg('')
    setLoading(true)

    try {
      const payload = isLogin
        ? { email, password }
        : { email, password, company_id: 'default', role: 'admin' }

      const response = await api.post(
        isLogin ? '/api/auth/login' : '/api/auth/register',
        payload
      )

      const { access_token, user } = response.data
      if (access_token) sessionStorage.setItem('access_token', access_token)
      if (user) sessionStorage.setItem('user', JSON.stringify(user))
      navigate('/setup')
    } catch (error) {
      // Allow previewing the UI smoothly if local FastAPI server is offline
      if (!error.response) {
        sessionStorage.setItem('user', JSON.stringify({ email: email || 'gowsika@company.com', company_id: 'default' }))
        navigate('/setup')
        return
      }
      const detail = error.response?.data?.detail
      const message = Array.isArray(detail)
        ? detail.map((item) => item.msg).join(', ')
        : detail || error.message || 'Request failed'
      setErrorMsg(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <nav className="login-navbar">
        <Link to="/" className="login-logo">
          <img src="/assets/logo.svg" alt="QueryBridge AI" className="login-logo-img" />
          <span>
            QueryBridge <b>AI</b>
          </span>
        </Link>

        <Link to="/" className="login-back-link">
          <ArrowLeft size={14} />
          <span>Back to Landing</span>
        </Link>
      </nav>

      <main className="login-main-container">
        <section className="login-left-section">
          <span className="login-tag">NEXT GENERATION AI PLATFORM</span>

          <h1>
            Talk to your Data.
            <br />
            Get <span>Intelligent Answers.</span>
          </h1>

          <p className="login-description">
            Connect your database, upload documents and ask questions in natural language. Let AI
            transform the way you understand data.
          </p>

          <div className="login-preview-card">
            <div className="login-preview-heading">
              <span className="login-live-dot" />
              AI WORKSPACE OVERVIEW
              <span className="login-live-label">LIVE PREVIEW</span>
            </div>

            <div className="login-workflow">
              <div className="login-workflow-item">
                <div className="login-workflow-icon">
                  <Database size={20} />
                </div>
                <span>Database</span>
              </div>

              <ArrowRight size={18} className="login-arrow" />

              <div className="login-workflow-item">
                <div className="login-workflow-icon ai-icon">
                  <Sparkles size={20} />
                </div>
                <span>AI Engine</span>
              </div>

              <ArrowRight size={18} className="login-arrow" />

              <div className="login-workflow-item">
                <div className="login-workflow-icon answer-icon">
                  <Check size={20} />
                </div>
                <span>Answers</span>
              </div>
            </div>

            <div className="login-query-box">
              <small>NATURAL LANGUAGE QUERY</small>
              <p>&ldquo;Show me the total sales for this month&rdquo;</p>
              <div className="login-success-text">
                <Check size={13} />
                <span>AI-powered query processing</span>
              </div>
            </div>
          </div>

          <div className="login-features">
            <div>
              <Zap size={13} /> AI Powered
            </div>
            <div>
              <ShieldCheck size={13} /> Secure Access
            </div>
            <div>
              <Search size={13} /> Smart Search
            </div>
          </div>
        </section>

        <section className="login-card">
          <div className="login-card-icon">
            <img src="/assets/logo.svg" alt="" width={26} height={26} />
          </div>

          <span className="login-welcome">{isLogin ? 'WELCOME BACK' : 'GET STARTED'}</span>

          <h2>{isLogin ? 'Sign in to your account' : 'Create your account'}</h2>

          <p className="login-card-description">
            {isLogin
              ? 'Continue your intelligent data journey.'
              : 'Join QueryBridge AI and explore your data.'}
          </p>

          <div className="login-tabs">
            <button
              className={isLogin ? 'active' : ''}
              onClick={() => setSearchParams({ mode: 'login' })}
              type="button"
            >
              Sign In
            </button>

            <button
              className={!isLogin ? 'active' : ''}
              onClick={() => setSearchParams({ mode: 'register' })}
              type="button"
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {!isLogin && (
              <div className="login-form-group">
                <label>Full Name</label>
                <input
                  type="text"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="login-form-group">
              <label>Email Address</label>
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="login-form-group">
              <label>Password</label>

              <div className="login-password-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />

                <button
                  type="button"
                  className="login-show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {isLogin && (
              <div className="login-form-options">
                <label className="login-remember">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />
                  Remember me
                </label>

                <button type="button" className="login-forgot">
                  Forgot password?
                </button>
              </div>
            )}

            {errorMsg && <div className="login-error">{errorMsg}</div>}

            <button type="submit" className="login-submit-btn" disabled={loading}>
              <span>
                {loading
                  ? 'Authenticating...'
                  : isLogin
                    ? 'Sign In to Workspace'
                    : 'Create Account'}
              </span>
              <ArrowRight size={16} />
            </button>
          </form>

          <div className="login-card-footer">
            <ShieldCheck size={13} />
            <span>Argon2id authentication · Zero-data-custody workspace</span>
          </div>
        </section>
      </main>

      <footer className="login-footer">
        <span>© 2026 QueryBridge AI. All rights reserved.</span>
        <span>Intelligent Data. Simplified.</span>
      </footer>
    </div>
  )
}

export default LoginPage
