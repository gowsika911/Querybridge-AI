import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Database, Eye, EyeOff, MessageSquare } from 'lucide-react'
import api from '../services/api'
import './LoginPage.css'

const TOP_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Features', to: '/?tab=flow' },
  { label: 'Security', to: '/?tab=security' },
  { label: 'Pricing', to: '/?tab=pricing' },
]

const WAVE_COUNT = 11
const WAVE_INDICES = Array.from({ length: WAVE_COUNT }, (_, i) => i)

function LoginPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const isLogin = searchParams.get('mode') !== 'register'
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [forgotOpen, setForgotOpen] = useState(false)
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

  function switchAuthMode(nextMode) {
    setForgotOpen(false)
    setErrorMsg('')
    setSearchParams({ mode: nextMode })
  }

  return (
    <div className="login-page">
      {/* Option 1 + 2: Minimal Low-Opacity Bottom Silk Waves (No Scattered Dots) */}
      <div className="login-ambient" aria-hidden="true">
        <svg
          className="login-halo-svg"
          viewBox="0 0 1440 820"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <linearGradient id="qbLowWave" x1="0%" y1="85%" x2="100%" y2="55%">
              <stop offset="0%" stopColor="#6929C4" stopOpacity="0.06" />
              <stop offset="30%" stopColor="#6929C4" stopOpacity="0.15" />
              <stop offset="55%" stopColor="#8538E8" stopOpacity="0.18" />
              <stop offset="82%" stopColor="#6025C9" stopOpacity="0.1" />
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
                  stroke="url(#qbLowWave)"
                  strokeOpacity={edgeWeight.toFixed(2)}
                  strokeWidth="0.95"
                />
              )
            })}
          </g>
        </svg>
      </div>

      <header className="login-navbar">
        <div className="login-navbar-inner">
          <div className="login-nav-left">
            <Link to="/" className="login-logo">
              <img src="/assets/logo.svg" alt="QueryBridge AI" className="login-logo-img" />
              <span>QueryBridge AI</span>
            </Link>
          </div>

          <nav className="login-top-pill" aria-label="Primary Navigation">
            {TOP_LINKS.map((item) => (
              <Link key={item.label} to={item.to} className="login-top-link">
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="login-nav-right">
            <button
              type="button"
              className={`login-hdr-btn ${isLogin ? 'active' : 'ghost'}`}
              onClick={() => switchAuthMode('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`login-hdr-btn ${!isLogin ? 'active' : 'ghost'}`}
              onClick={() => switchAuthMode('register')}
            >
              Sign Up
            </button>
          </div>
        </div>
      </header>

      <main className="login-main">
        <section className="login-hero-col">
          <div className="login-eyebrow">
            <span className="login-eyebrow-dot" aria-hidden="true" />
            <span>QUERYBRIDGE AI / WORKSPACE ACCESS</span>
          </div>

          <h1 className="login-headline">
            {isLogin ? (
              <>
                Pick up where
                <br />
                you left off.
              </>
            ) : (
              <>
                Start exploring
                <br />
                your data.
              </>
            )}
          </h1>

          <p className="login-subcopy">
            {isLogin
              ? 'Return to your QueryBridge AI workspace to keep asking questions and reviewing results.'
              : 'Ask your first question in plain language. Follow the answer back to the SQL.'}
          </p>

          <div className="login-flow-pills" aria-label="Query workflow">
            <span className="login-step-pill">
              <MessageSquare size={12} />
              <span>Question</span>
            </span>
            <ArrowRight size={13} className="login-step-arrow" />
            <span className="login-step-pill">
              <Database size={12} />
              <span>SQL</span>
            </span>
            <ArrowRight size={13} className="login-step-arrow" />
            <span className="login-step-pill">
              <CheckCircle2 size={12} />
              <span>Result</span>
            </span>
          </div>
        </section>

        <section className="login-card-col" aria-label={isLogin ? 'Sign in' : 'Create your account'}>
          <div className="login-card-stack">
            <div className="login-card-backdrop" aria-hidden="true" />

            <div className="login-card">
              <h2>{isLogin ? 'Sign in' : 'Create your account'}</h2>
              <p className="login-card-sub">
                {isLogin
                  ? 'Enter your details to access your workspace.'
                  : 'Use your work email to get started.'}
              </p>

              <form
                onSubmit={handleSubmit}
                className="login-form"
                autoComplete={isLogin ? 'on' : 'off'}
              >
                {!isLogin && (
                  <div className="login-field">
                    <label htmlFor="auth-name">Full name</label>
                    <input
                      id="auth-name"
                      type="text"
                      placeholder="Your name"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>
                )}

                <div className="login-field">
                  <label htmlFor="auth-email">Work email</label>
                  <input
                    id="auth-email"
                    type="email"
                    placeholder="you@company.com"
                    autoComplete={isLogin ? 'email' : 'off'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="login-field">
                  <div className="login-field-head">
                    <label htmlFor="auth-password">Password</label>
                    {isLogin && (
                      <button
                        type="button"
                        className="login-forgot"
                        onClick={() => setForgotOpen((v) => !v)}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="login-password-wrap">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={isLogin ? 'Enter your password' : 'Create a password (min 6 chars)'}
                      autoComplete={isLogin ? 'current-password' : 'new-password'}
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

                {isLogin && forgotOpen && (
                  <div className="login-reset-note">
                    Password resets are managed by your workspace admin. Sign in with your registered
                    email or create a fresh workspace account.
                  </div>
                )}

                {errorMsg && <div className="login-error">{errorMsg}</div>}

                <button type="submit" className="login-submit-btn" disabled={loading}>
                  {loading
                    ? isLogin
                      ? 'Signing in...'
                      : 'Creating account...'
                    : isLogin
                      ? 'Sign in'
                      : 'Create account'}
                </button>
              </form>

              <p className="login-switch-row">
                {isLogin ? 'New to QueryBridge AI?' : 'Already have an account?'}{' '}
                <button
                  type="button"
                  className="login-switch-link"
                  onClick={() => switchAuthMode(isLogin ? 'register' : 'login')}
                >
                  {isLogin ? 'Create an account' : 'Sign in'}
                </button>
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}

export default LoginPage
