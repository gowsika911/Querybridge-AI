import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './LoginPage.css'
import api from '../services/api'

function LoginPage() {
  const [isLogin, setIsLogin] = useState(true)
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()

    try {
      const payload = isLogin
        ? { email, password }
        : { email, password, company_id: 'default', role: 'admin' }

      const response = await api.post(
        isLogin ? '/api/auth/login' : '/api/auth/register',
        payload
      )

      const { access_token, user } = response.data

      if (access_token) {
        sessionStorage.setItem('access_token', access_token)
      }

      if (user) {
        sessionStorage.setItem('user', JSON.stringify(user))
      }

      alert(isLogin ? 'Login successful!' : 'Account created successfully!')
      navigate('/setup')
    } catch (error) {
      const detail = error.response?.data?.detail
      const message = Array.isArray(detail)
        ? detail.map((item) => item.msg).join(', ')
        : detail || error.message || 'Request failed'

      alert(message)
    }
  }

  return (
    <div className="page">

      <nav className="navbar">
        <div className="logo">
          <div className="logo-icon">Q</div>
          <span>QueryBridge <b>AI</b></span>
        </div>

        <span className="nav-text">Secure AI Workspace</span>
      </nav>

      <main className="main-container">

        <section className="left-section">

          <span className="tag">NEXT GENERATION AI PLATFORM</span>

          <h1>
            Talk to your Data.
            <br />
            Get <span>Intelligent Answers.</span>
          </h1>

          <p className="description">
            Connect your database, upload documents and ask questions
            in natural language. Let AI transform the way you understand data.
          </p>

          <div className="preview-card">
            <div className="preview-heading">
              <span className="live-dot"></span>
              AI WORKSPACE OVERVIEW
              <span className="live-label">LIVE PREVIEW</span>
            </div>

            <div className="workflow">
              <div className="workflow-item">
                <div className="workflow-icon">▤</div>
                <span>Database</span>
              </div>

              <div className="arrow">→</div>

              <div className="workflow-item">
                <div className="workflow-icon ai-icon">✧</div>
                <span>AI Engine</span>
              </div>

              <div className="arrow">→</div>

              <div className="workflow-item">
                <div className="workflow-icon answer-icon">✓</div>
                <span>Answers</span>
              </div>
            </div>

            <div className="query-box">
              <small>NATURAL LANGUAGE QUERY</small>
              <p>"Show me the total sales for this month"</p>
              <div className="success-text">
                ✓ AI-powered query processing
              </div>
            </div>
          </div>

          <div className="features">
            <div>⚡ AI Powered</div>
            <div>◈ Secure Access</div>
            <div>⌕ Smart Search</div>
          </div>

        </section>

        <section className="login-card">

          <div className="card-icon">Q</div>

          <span className="welcome">
            {isLogin ? 'WELCOME BACK' : 'GET STARTED'}
          </span>

          <h2>
            {isLogin ? 'Sign in to your account' : 'Create your account'}
          </h2>

          <p className="card-description">
            {isLogin
              ? 'Continue your intelligent data journey.'
              : 'Join QueryBridge AI and explore your data.'}
          </p>

          <div className="tabs">
            <button
              className={isLogin ? 'active' : ''}
              onClick={() => setIsLogin(true)}
              type="button"
            >
              Sign In
            </button>

            <button
              className={!isLogin ? 'active' : ''}
              onClick={() => setIsLogin(false)}
              type="button"
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit}>

            {!isLogin && (
              <div className="form-group">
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

            <div className="form-group">
              <label>Email Address</label>
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Password</label>

              <div className="password-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                <button
                  type="button"
                  className="show-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {isLogin && (
              <div className="form-options">
                <label className="remember">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />
                  Remember me
                </label>

                <button type="button" className="forgot">
                  Forgot password?
                </button>
              </div>
            )}

            <button type="submit" className="submit-btn">
              {isLogin ? 'Sign In to Workspace' : 'Create Account'}
              <span>→</span>
            </button>

          </form>

          <div className="card-footer">
            <span>◇</span> Secure authentication experience
          </div>

        </section>

      </main>

      <footer className="footer">
        <span>© 2026 QueryBridge AI. All rights reserved.</span>
        <span>Intelligent Data. Simplified.</span>
      </footer>

    </div>
  )
}

export default LoginPage
