import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, CreditCard, Home, LayoutGrid, Shield, ShieldCheck, User, X } from 'lucide-react'
import {
  DEPTS,
  DEPT_TABS,
  SECURITY_ZONES,
  validateSqlStrict,
} from '../data/landingData'
import './LandingPage.css'

const NAV_ITEMS = [
  { id: 'home', label: 'Overview', Icon: Home },
  { id: 'flow', label: 'Features', Icon: LayoutGrid },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'pricing', label: 'Pricing', Icon: CreditCard },
]

export default function LandingPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialTab = searchParams.get('tab')
  const panel = ['home', 'flow', 'security', 'pricing'].includes(initialTab) ? initialTab : 'home'
  const setPanel = (id) => setSearchParams(id === 'home' ? {} : { tab: id })
  const [deptIdx, setDeptIdx] = useState(0)
  const [roleIdx, setRoleIdx] = useState(0)
  const [secIdx, setSecIdx] = useState(0)
  const [sqlInput, setSqlInput] = useState(SECURITY_ZONES[0].sample)
  const [sqlResult, setSqlResult] = useState({
    ok: true,
    msg: 'Ready — enter any read-only SELECT or unsafe write query to validate.',
  })
  const [billing, setBilling] = useState('m')
  const [pwaOpen, setPwaOpen] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState(null)

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault()
      setDeferredPrompt(e)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall)
  }, [])

  async function handleInstallApp() {
    if (deferredPrompt) {
      deferredPrompt.prompt()
      await deferredPrompt.userChoice
      setDeferredPrompt(null)
    } else {
      setPwaOpen(true)
    }
  }

  function goToAuth(mode) {
    navigate(`/login?mode=${mode}`)
  }

  function handleSelectDept(idx) {
    setDeptIdx(idx)
    setRoleIdx(0)
  }

  function runSqlTest(preset) {
    const query = preset !== undefined ? preset : sqlInput
    if (preset !== undefined) setSqlInput(preset)
    setSqlResult(validateSqlStrict(query))
  }

  function handlePickSec(idx) {
    setSecIdx(idx)
    runSqlTest(SECURITY_ZONES[idx].sample)
  }

  const activeRoles = DEPTS[deptIdx]
  const selectedRole = activeRoles[roleIdx] || activeRoles[0]

  return (
    <div className={`qb-shell ${panel !== 'home' ? 'is-subpanel' : ''}`}>
      {/* Floating 3D Purple Diamond / Crystal Background (Untouched) */}
      <div className="qb-diamond-layer" aria-hidden="true" />

      <header className="qb-topbar">
        <div className="qb-topbar-inner">
          <div className="qb-topbar-left">
            <button type="button" className="qb-brand" onClick={() => setPanel('home')}>
              <img src="/assets/logo.svg" alt="QueryBridge AI" />
              <span>QueryBridge AI</span>
            </button>
          </div>

          <nav className="qb-top-nav" aria-label="Primary Navigation">
            {NAV_ITEMS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`qb-top-nav-btn ${panel === id ? 'active' : ''}`}
                onClick={() => setPanel(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="qb-topbar-right">
            <button
              type="button"
              className="qb-nav-signin qb-hide-sm"
              onClick={() => goToAuth('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className="qb-nav-cta"
              onClick={() => goToAuth('register')}
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      <main className="qb-stage">
        {panel === 'home' && (
          <section className="qb-panel" aria-label="Overview">
            <div className="qb-home-wrap">
              <div className="qb-home-hero">
                <div className="qb-eyebrow">
                  <span className="qb-eyebrow-dot" />
                  <span>Read-Only SQL &amp; Document Intelligence</span>
                </div>
                <h1 className="qb-hero-title">
                  Your Data.
                  <span>Instant Answers.</span>
                </h1>
                <p className="qb-hero-sub">
                  Connect your database and upload files to ask questions in natural language —
                  cited, fast, and read-only by architecture.
                </p>
                <div className="qb-hero-ctas">
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary qb-btn-lg"
                    onClick={() => goToAuth('register')}
                  >
                    Start Free Workspace →
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline qb-btn-lg"
                    onClick={handleInstallApp}
                  >
                    Install App
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {panel === 'flow' && (
          <section className="qb-panel" aria-label="Features">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head">
                <span className="qb-kicker">WORKFLOWS</span>
                <h2>Ask anything across tables and files.</h2>
                <p>
                  Select a team to see how QueryBridge turns plain English questions into verified,
                  cited answers.
                </p>
              </div>

              <div className="qb-segmented-row">
                <div className="qb-segmented">
                  {DEPT_TABS.map((tab, idx) => (
                    <button
                      key={tab}
                      type="button"
                      className={`qb-seg-btn ${deptIdx === idx ? 'active' : ''}`}
                      onClick={() => handleSelectDept(idx)}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="qb-flow-split">
                <div className="qb-role-list">
                  {activeRoles.map((r, idx) => (
                    <button
                      key={r.t}
                      type="button"
                      className={`qb-role-row ${roleIdx === idx ? 'active' : ''}`}
                      onClick={() => setRoleIdx(idx)}
                    >
                      <span className="qb-role-num">{r.k}</span>
                      <div>
                        <h3>{r.t}</h3>
                        <p>{r.d}</p>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="qb-preview-sheet">
                  <div className="qb-preview-bar">
                    <span>{selectedRole.t}</span>
                    <span className="qb-mode-pill">{selectedRole.route}</span>
                  </div>

                  <div className="qb-preview-block">
                    <label>Question</label>
                    <p>“{selectedRole.q}”</p>
                  </div>

                  <div className="qb-preview-block">
                    <label>Execution Preview</label>
                    <code>{selectedRole.sql}</code>
                  </div>

                  <div className="qb-preview-footer">
                    <span className="qb-cite-text">Cited from {selectedRole.cite}</span>
                    <button
                      type="button"
                      className="qb-btn qb-btn-primary"
                      style={{ height: 34, fontSize: 12.5 }}
                      onClick={() => goToAuth('register')}
                    >
                      Try in Workspace →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {panel === 'security' && (
          <section className="qb-panel" aria-label="Security">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head">
                <span className="qb-kicker">SECURITY ARCHITECTURE</span>
                <h2>Private by architecture. Read-only by design.</h2>
                <p>
                  Database URIs stay in encrypted active memory while every query passes strict
                  read-only validation.
                </p>
              </div>

              <div className="qb-grid-4">
                {SECURITY_ZONES.map((z, idx) => (
                  <button
                    key={z.tag}
                    type="button"
                    className={`qb-hairline-card ${secIdx === idx ? 'active' : ''}`}
                    onClick={() => handlePickSec(idx)}
                  >
                    <div className="qb-card-meta-row">
                      <span className="qb-card-num">{z.tag}</span>
                      <span className="qb-card-tag">{z.meta}</span>
                    </div>
                    <h3>{z.title}</h3>
                    <p>{z.desc}</p>
                  </button>
                ))}
              </div>

              <div className="qb-guard-sheet">
                <div className="qb-guard-head">
                  <ShieldCheck size={15} color="var(--qb-emerald)" />
                  <span>Interactive Query Guardrail Test</span>
                </div>
                <div className="qb-guard-row">
                  <input
                    className="qb-sql-inp"
                    value={sqlInput}
                    onChange={(e) => setSqlInput(e.target.value)}
                    aria-label="Test SQL query"
                  />
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ height: 36, fontSize: 12 }}
                    onClick={() =>
                      runSqlTest('SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;')
                    }
                  >
                    Safe Query
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ height: 36, fontSize: 12 }}
                    onClick={() => runSqlTest('DROP TABLE qb_users;')}
                  >
                    Unsafe Query
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary"
                    style={{ height: 36, fontSize: 12 }}
                    onClick={() => runSqlTest()}
                  >
                    Validate
                  </button>
                </div>
                <div className={`qb-guard-status ${sqlResult.ok ? 'ok' : 'err'}`}>
                  {sqlResult.ok ? '● ' : '✕ '}
                  {sqlResult.msg}
                </div>
              </div>
            </div>
          </section>
        )}

        {panel === 'pricing' && (
          <section className="qb-panel" aria-label="Pricing">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head">
                <span className="qb-kicker">PLANS</span>
                <h2>Simple plans that scale with your workspace.</h2>
                <p>Installable desktop and mobile web app access included on every plan.</p>
              </div>

              <div className="qb-segmented-row">
                <div className="qb-segmented">
                  <button
                    type="button"
                    className={`qb-seg-btn ${billing === 'm' ? 'active' : ''}`}
                    onClick={() => setBilling('m')}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    className={`qb-seg-btn ${billing === 'y' ? 'active' : ''}`}
                    onClick={() => setBilling('y')}
                  >
                    Yearly <span className="qb-save-badge">-20%</span>
                  </button>
                </div>
              </div>

              <div className="qb-grid-3">
                <div className="qb-price-card">
                  <div>
                    <span className="qb-card-k">STARTER</span>
                    <div className="qb-price-val">
                      $0 <span className="qb-price-unit">/ month</span>
                    </div>
                    <p className="qb-price-desc">
                      For individuals exploring private database and document chat.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> 1 Private Workspace
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Bring Your Own Database &amp;
                        API Key
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Desktop &amp; Mobile App
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ width: '100%' }}
                    onClick={() => goToAuth('register')}
                  >
                    Start Free
                  </button>
                </div>

                <div className="qb-price-card pro">
                  <div>
                    <div className="qb-price-head-row">
                      <span className="qb-card-k">PRO</span>
                      <span className="qb-popular-pill">Recommended</span>
                    </div>
                    <div className="qb-price-val">
                      {billing === 'y' ? '$23' : '$29'}{' '}
                      <span className="qb-price-unit">/ seat / mo</span>
                    </div>
                    <p className="qb-price-desc">
                      For teams connecting live Postgres tables, spreadsheets, and PDFs.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Live Read-Only Postgres + Docs
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Scanned PDF OCR &amp; Folders
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Query History &amp; Audit Logs
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => goToAuth('register')}
                  >
                    Get Started →
                  </button>
                </div>

                <div className="qb-price-card">
                  <div>
                    <span className="qb-card-k">ENTERPRISE</span>
                    <div className="qb-price-val">Custom</div>
                    <p className="qb-price-desc">
                      For organizations with custom security reviews and dedicated hosting.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> SSO / SAML &amp; Custom RBAC
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Private VPC &amp; Custom
                        Models
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple)" /> Dedicated Onboarding &amp; SLA
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ width: '100%' }}
                    onClick={() => goToAuth('register')}
                  >
                    Contact Sales
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <nav className="qb-mobile-dock" aria-label="Mobile Navigation">
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`qb-dock-btn ${panel === id ? 'active' : ''}`}
            onClick={() => setPanel(id)}
          >
            <Icon size={17} />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className="qb-dock-btn" onClick={() => goToAuth('login')}>
          <User size={17} />
          <span>Sign In</span>
        </button>
      </nav>

      {pwaOpen && (
        <div
          className="qb-modal-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Install QueryBridge App"
        >
          <div className="qb-dialog">
            <div className="qb-dialog-banner">
              <div>
                <h3>Install QueryBridge App</h3>
                <p>Dedicated workspace on Desktop &amp; Mobile</p>
              </div>
              <button
                type="button"
                className="qb-btn qb-btn-outline"
                style={{ height: 30, padding: '0 10px' }}
                onClick={() => setPwaOpen(false)}
                aria-label="Close install modal"
              >
                <X size={14} />
              </button>
            </div>
            <div className="qb-dialog-body">
              <p style={{ fontSize: 13, color: 'var(--qb-ink-2)', margin: '0 0 14px' }}>
                Install <strong>QueryBridge AI</strong> directly on your desktop or phone for
                one-click access to your workspace.
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="qb-btn qb-btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setPwaOpen(false)
                    goToAuth('login')
                  }}
                >
                  Open Workspace →
                </button>
                <button
                  type="button"
                  className="qb-btn qb-btn-outline"
                  onClick={() => setPwaOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
