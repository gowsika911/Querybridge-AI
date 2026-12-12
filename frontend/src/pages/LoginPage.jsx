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

const ORBIT_RINGS = [
  { r: 215, opacity: 0.22, dash: '', delay: 0 },
  { r: 270, opacity: 0.19, dash: '4 8', delay: -0.75 },
  { r: 330, opacity: 0.16, dash: '', delay: -1.5 },
  { r: 400, opacity: 0.14, dash: '', delay: -2.25 },
  { r: 475, opacity: 0.11, dash: '5 9', delay: -3.0 },
  { r: 555, opacity: 0.085, dash: '', delay: -3.75 },
  { r: 645, opacity: 0.06, dash: '', delay: -4.5 },
]

const HALO_COUNT = 180
const HALO_PARTICLES = Array.from({ length: HALO_COUNT }, (_, i) => {
  // Deterministic golden-angle radial halo centered behind the auth card
  const norm = i / (HALO_COUNT - 1)
  const radius = 190 + Math.sqrt(norm) * 430
  const angleRad = i * 2.39996323
  const x = 980 + Math.cos(angleRad) * radius * 1.12
  const y = 395 + Math.sin(angleRad) * radius * 0.88
  const deg = (angleRad * 180) / Math.PI
  const fade = Math.max(0.06, 0.36 * (1 - norm * 0.78))
  const len = 3.2 + (i % 3) * 1.4
  return { id: i, x, y, deg, fade, len }
})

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
      {/* Concentric Dark-Purple Orbital Circles + rgb(98, 51, 214) Sprinkle Dots */}
      <div className="login-ambient" aria-hidden="true">
        <svg
          className="login-halo-svg"
          viewBox="0 0 1440 780"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <radialGradient id="qbSprinkleFade" cx="68%" cy="50%" r="54%">
              <stop offset="35%" stopColor="#FFFFFF" stopOpacity="1" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
            <mask id="qbSprinkleMask">
              <rect width="1440" height="780" fill="url(#qbSprinkleFade)" />
            </mask>
          </defs>

          <g mask="url(#qbSprinkleMask)">
            <g transform="translate(980 395)">
              {ORBIT_RINGS.map((ring) => (
                <g
                  key={ring.r}
                  className="login-orbit-pulse"
                  style={{ animationDelay: `${ring.delay}s` }}
                >
                  <circle
                    cx={0}
                    cy={0}
                    r={ring.r}
                    fill="none"
                    stroke="#4C1D95"
                    strokeOpacity={ring.opacity}
                    strokeWidth="1.1"
                    strokeDasharray={ring.dash || undefined}
                  />
                </g>
              ))}
            </g>

            {HALO_PARTICLES.map((p) => (
              <rect
                key={p.id}
                x={p.x.toFixed(1)}
                y={p.y.toFixed(1)}
                width={p.len}
                height={2.1}
                rx={1.05}
                fill="rgb(98, 51, 214)"
                fillOpacity={p.fade.toFixed(2)}
                transform={`rotate(${p.deg.toFixed(1)} ${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
              />
            ))}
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
