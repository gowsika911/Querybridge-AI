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

const WAVE_COUNT = 32
const WAVE_INDICES = Array.from({ length: WAVE_COUNT }, (_, i) => i)

const SPARK_DOTS = [
  { x: 140, y: 245, r: 2.1, o: 0.36 },
  { x: 265, y: 410, r: 2.6, o: 0.44 },
  { x: 355, y: 185, r: 1.8, o: 0.3 },
  { x: 485, y: 318, r: 2.2, o: 0.35 },
  { x: 582, y: 394, r: 2.8, o: 0.45 },
  { x: 675, y: 270, r: 2.0, o: 0.34 },
  { x: 755, y: 360, r: 2.4, o: 0.42 },
  { x: 890, y: 215, r: 1.8, o: 0.28 },
  { x: 960, y: 345, r: 2.2, o: 0.3 },
  { x: 1120, y: 240, r: 1.7, o: 0.24 },
]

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
      {/* Ambient Twisted Silk Wave Mesh & Soft Sparkles */}
      <div className="login-ambient" aria-hidden="true">
        <svg
          className="login-wave-svg"
          viewBox="0 0 1440 520"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="qbWaveRibbon" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.16" />
              <stop offset="32%" stopColor="#6D28D9" stopOpacity="0.34" />
              <stop offset="52%" stopColor="#5B21B6" stopOpacity="0.44" />
              <stop offset="76%" stopColor="#7C3AED" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {WAVE_INDICES.map((i) => {
            const t = (i / (WAVE_COUNT - 1)) * 2 - 1
            const y0 = 420 + t * 145
            const c1y = 135 + t * 140
            const c2y = 405 + t * 55
            const py = 395 - t * 5
            const c3y = 385 - t * 65
            const c4y = 160 - t * 145
            const ey = 240 - t * 190
            const edgeBoost = 0.45 + 0.55 * Math.abs(t)

            return (
              <path
                key={i}
                d={`M -40 ${y0.toFixed(1)} C 190 ${c1y.toFixed(1)}, 430 ${c2y.toFixed(1)}, 580 ${py.toFixed(1)} C 730 ${c3y.toFixed(1)}, 980 ${c4y.toFixed(1)}, 1480 ${ey.toFixed(1)}`}
                fill="none"
                stroke="url(#qbWaveRibbon)"
                strokeOpacity={edgeBoost.toFixed(2)}
                strokeWidth="1.05"
              />
            )
          })}

          {SPARK_DOTS.map((d, idx) => (
            <circle
              key={idx}
              cx={d.x}
              cy={d.y}
              r={d.r}
              fill="#7C3AED"
              fillOpacity={d.o}
            />
          ))}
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
