import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react'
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
        sessionStorage.setItem(
          'user',
          JSON.stringify({ email: email || 'gowsika@company.com', company_id: 'default' })
        )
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
      <div className="login-aura" aria-hidden="true" />

      <header className="login-navbar">
        <Link to="/" className="login-logo">
          <img src="/assets/logo.svg" alt="QueryBridge AI" className="login-logo-img" />
          <span>QueryBridge AI</span>
        </Link>

        <Link to="/" className="login-back-link">
          <ArrowLeft size={14} />
          <span>Back</span>
        </Link>
      </header>

      <main className="login-center-stage">
        <section className="login-card" aria-label={isLogin ? 'Sign In' : 'Create Account'}>
          <div className="login-card-top">
            <img src="/assets/logo.svg" alt="" className="login-card-mark" />
            <h1>{isLogin ? 'Welcome back' : 'Create your account'}</h1>
            <p>
              {isLogin
                ? 'Sign in to access your private SQL and document workspace.'
                : 'Start querying databases and uploaded files in plain English.'}
            </p>
          </div>

          <div className="login-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={isLogin}
              className={isLogin ? 'active' : ''}
              onClick={() => setSearchParams({ mode: 'login' })}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isLogin}
              className={!isLogin ? 'active' : ''}
              onClick={() => setSearchParams({ mode: 'register' })}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="login-form">
            {!isLogin && (
              <div className="login-field">
                <label htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="login-field">
              <label htmlFor="auth-email">Work Email</label>
              <input
                id="auth-email"
                type="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="login-field">
              <div className="login-field-head">
                <label htmlFor="auth-password">Password</label>
                {isLogin && (
                  <button type="button" className="login-forgot">
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="login-password-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {isLogin && (
              <label className="login-remember">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>Keep me signed in on this device</span>
              </label>
            )}

            {errorMsg && <div className="login-error">{errorMsg}</div>}

            <button type="submit" className="login-submit-btn" disabled={loading}>
              <span>
                {loading ? 'Signing in...' : isLogin ? 'Continue to Workspace' : 'Create Workspace'}
              </span>
              <ArrowRight size={15} />
            </button>
          </form>

          <div className="login-security-note">
            <ShieldCheck size={13} />
            <span>Encrypted authentication · Zero-disk credential storage</span>
          </div>
        </section>
      </main>

      <footer className="login-footer">
        <span>QueryBridge AI · Multi-Tenant Data &amp; Document Intelligence</span>
      </footer>
    </div>
  )
}

export default LoginPage
