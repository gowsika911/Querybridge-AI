import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import api from '../services/api'
import './LoginPage.css'

const TOP_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Features', to: '/?tab=flow' },
  { label: 'Security', to: '/?tab=security' },
  { label: 'Pricing', to: '/?tab=pricing' },
]

const WAVE_INDICES = Array.from({ length: 22 }, (_, i) => i)

function LoginPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const isLogin = searchParams.get('mode') !== 'register'
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
      {/* Ambient Purple Wave Mesh & Glows */}
      <div className="login-ambient" aria-hidden="true">
        <svg
          className="login-wave-svg"
          viewBox="0 0 1440 620"
          preserveAspectRatio="none"
        >
          {WAVE_INDICES.map((i) => {
            const offset = i * 9
            const yStart = 210 + offset
            const yC1 = 560 - offset * 1.15
            const yC2 = 40 + offset * 0.9
            const yEnd = 330 + offset * 0.7
            return (
              <path
                key={i}
                d={`M -60 ${yStart} C 360 ${yC1}, 820 ${yC2}, 1500 ${yEnd}`}
                fill="none"
                stroke="rgba(167, 139, 250, 0.16)"
                strokeWidth="1.05"
              />
            )
          })}
        </svg>
      </div>

      <header className="login-navbar">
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
            onClick={() => setSearchParams({ mode: 'login' })}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`login-hdr-btn ${!isLogin ? 'active' : 'ghost'}`}
            onClick={() => setSearchParams({ mode: 'register' })}
          >
            Sign Up
          </button>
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
            <span className="login-step-pill">Question</span>
            <ArrowRight size={13} className="login-step-arrow" />
            <span className="login-step-pill">SQL</span>
            <ArrowRight size={13} className="login-step-arrow" />
            <span className="login-step-pill">Result</span>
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

              <form onSubmit={handleSubmit} className="login-form">
                {!isLogin && (
                  <div className="login-field">
                    <label htmlFor="auth-name">Full name</label>
                    <input
                      id="auth-name"
                      type="text"
                      placeholder="Your name"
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
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="login-field">
                  <label htmlFor="auth-password">Password</label>
                  <div className="login-password-wrap">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder={isLogin ? 'Enter your password' : 'Create a password'}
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

                {errorMsg && <div className="login-error">{errorMsg}</div>}

                <button type="submit" className="login-submit-btn" disabled={loading}>
                  {loading ? 'Authenticating...' : isLogin ? 'Sign in' : 'Create account'}
                </button>
              </form>

              <p className="login-switch-row">
                {isLogin ? 'New to QueryBridge AI?' : 'Already have an account?'}{' '}
                <button
                  type="button"
                  className="login-switch-link"
                  onClick={() => setSearchParams({ mode: isLogin ? 'register' : 'login' })}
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
