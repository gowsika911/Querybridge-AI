import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, CreditCard, Home, LayoutGrid, Shield, ShieldCheck, Sparkles, User, X } from 'lucide-react'
import {
  DEPTS,
  DEPT_TABS,
  SECURITY_ZONES,
  validateSqlStrict,
} from '../data/landingData'
import './LandingPage.css'

const NAV_ITEMS = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'flow', label: 'Features', Icon: LayoutGrid },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'pricing', label: 'Pricing', Icon: CreditCard },
]

export default function LandingPage() {
  const navigate = useNavigate()
  const [panel, setPanel] = useState('home')
  const [deptIdx, setDeptIdx] = useState(0)
  const [roleIdx, setRoleIdx] = useState(0)
  const [secIdx, setSecIdx] = useState(0)
  const [sqlInput, setSqlInput] = useState(SECURITY_ZONES[0].sample)
  const [sqlResult, setSqlResult] = useState({
    ok: true,
    msg: 'Ready — test any read-only SELECT statement or unsafe write query.',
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
      {/* Gently floating 3D purple diamond/crystal background */}
      <div className="qb-diamond-layer" aria-hidden="true" />

      <header className="qb-topbar">
        <div className="qb-topbar-left">
          <button type="button" className="qb-brand-pill" onClick={() => setPanel('home')}>
            <img src="/assets/logo.svg" alt="QueryBridge AI" />
            <span>QueryBridge AI</span>
          </button>
        </div>

        <nav className="qb-top-nav" aria-label="Primary Navigation">
          {NAV_ITEMS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`qb-top-nav-btn ${panel === id ? 'active' : ''}`}
              onClick={() => setPanel(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="qb-topbar-right">
          <div className="qb-actions-pill">
            <button
              type="button"
              className="qb-btn qb-btn-ghost qb-hide-sm"
              onClick={() => goToAuth('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              className="qb-btn qb-btn-light-cta"
              onClick={() => goToAuth('register')}
            >
              Sign Up →
            </button>
          </div>
        </div>
      </header>

      <main className="qb-stage">
        {panel === 'home' && (
          <section className="qb-panel" aria-label="Home">
            <div className="qb-home-wrap">
              <div className="qb-home-hero">
                <div className="qb-badge">
                  <Sparkles size={12} />
                  <span>AI Workspace · Databases &amp; Documents</span>
                </div>
                <h1 className="qb-hero-title">
                  Your Data.
                  <span>Instant Answers.</span>
                </h1>
                <p className="qb-hero-sub">
                  Connect your database and upload documents to ask questions in plain English —
                  fast, cited, and read-only by design.
                </p>
                <div className="qb-hero-ctas">
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary qb-btn-lg"
                    onClick={() => goToAuth('register')}
                  >
                    Get Started Free →
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline qb-btn-lg"
                    onClick={handleInstallApp}
                  >
                    Install App
                  </button>
                </div>
                <p className="qb-hero-footnote">
                  Read-only SQL protection · Isolated workspaces · Desktop &amp; mobile web app
                </p>
              </div>
            </div>
          </section>
        )}

        {panel === 'flow' && (
          <section className="qb-panel" aria-label="Features">
            <div className="qb-panel-inner">
              <div className="qb-panel-head">
                <div>
                  <h2>Built for How Teams Actually Work</h2>
                  <p>
                    Choose a team below to see how QueryBridge turns questions into cited answers.
                  </p>
                </div>
                <button
                  type="button"
                  className="qb-btn qb-btn-primary"
                  onClick={() => goToAuth('register')}
                >
                  Open Workspace →
                </button>
              </div>

              <div className="qb-chips">
                {DEPT_TABS.map((tab, idx) => (
                  <button
                    key={tab}
                    type="button"
                    className={`qb-chip ${deptIdx === idx ? 'active' : ''}`}
                    onClick={() => handleSelectDept(idx)}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <div className="qb-flow-split">
                <div className="qb-role-stack">
                  {activeRoles.map((r, idx) => (
                    <button
                      key={r.t}
                      type="button"
                      className={`qb-role-card ${roleIdx === idx ? 'active' : ''}`}
                      onClick={() => setRoleIdx(idx)}
                    >
                      <div className="qb-role-ico">{r.k}</div>
                      <div>
                        <h3>{r.t}</h3>
                        <p>{r.d}</p>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="qb-preview-card">
                  <div className="qb-preview-top">
                    <span>WORKFLOW PREVIEW · {selectedRole.t.toUpperCase()}</span>
                    <span className="qb-route-pill">{selectedRole.route}</span>
                  </div>

                  <div className="qb-preview-q-box">
                    <span className="qb-preview-label">Sample Question</span>
                    <div className="qb-preview-q">“{selectedRole.q}”</div>
                  </div>

                  <div className="qb-preview-sql-wrap">
                    <span className="qb-preview-label">Verified Execution</span>
                    <div className="qb-preview-sql">{selectedRole.sql}</div>
                  </div>

                  <div className="qb-preview-foot">
                    <span className="qb-cite-tag">Source: {selectedRole.cite}</span>
                    <button
                      type="button"
                      className="qb-btn qb-btn-primary"
                      style={{ height: 34, fontSize: 12 }}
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
            <div className="qb-panel-inner">
              <div className="qb-panel-head">
                <div>
                  <h2>Enterprise Security Without Giving Up Control</h2>
                  <p>
                    Click any protection layer to inspect how credentials, files, and SQL queries
                    stay safe.
                  </p>
                </div>
                <span className="qb-sec-badge">
                  <ShieldCheck size={14} />
                  <span>Read-Only Verified</span>
                </span>
              </div>

              <div className="qb-grid-4">
                {SECURITY_ZONES.map((z, idx) => (
                  <button
                    key={z.tag}
                    type="button"
                    className={`qb-sec-card ${secIdx === idx ? 'active' : ''}`}
                    onClick={() => handlePickSec(idx)}
                  >
                    <div className="qb-sec-top">
                      <span className="qb-sec-tag">{z.tag}</span>
                      <span className="qb-sec-meta">{z.meta}</span>
                    </div>
                    <h3>{z.title}</h3>
                    <p>{z.desc}</p>
                  </button>
                ))}
              </div>

              <div className="qb-guard-card">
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
                    Test Safe Query
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ height: 36, fontSize: 12 }}
                    onClick={() => runSqlTest('DROP TABLE qb_users;')}
                  >
                    Test Unsafe Query
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary"
                    style={{ height: 36, fontSize: 12 }}
                    onClick={() => runSqlTest()}
                  >
                    Validate Query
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
            <div className="qb-panel-inner">
              <div className="qb-panel-head">
                <div>
                  <h2>Simple Plans That Scale With Your Team</h2>
                  <p>Desktop and mobile web app access included across every workspace plan.</p>
                </div>
                <div className="qb-chips">
                  <button
                    type="button"
                    className={`qb-chip ${billing === 'm' ? 'active' : ''}`}
                    onClick={() => setBilling('m')}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    className={`qb-chip ${billing === 'y' ? 'active' : ''}`}
                    onClick={() => setBilling('y')}
                  >
                    Yearly · Save 20%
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
                      Ideal for solo builders testing private database &amp; document chat.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> 1 Private Team Workspace
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Bring Your Own Database &amp;
                        API Key
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Installable Desktop &amp;
                        Mobile App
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
                      <span className="qb-card-k">PRO WORKSPACE</span>
                      <span className="qb-popular-pill">Recommended</span>
                    </div>
                    <div className="qb-price-val">
                      {billing === 'y' ? '$23' : '$29'}{' '}
                      <span className="qb-price-unit">/ seat / month</span>
                    </div>
                    <p className="qb-price-desc">
                      For growing teams connecting live databases, spreadsheets, and scanned PDFs.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Live Read-Only Postgres +
                        Document Sync
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Scanned PDF OCR &amp; Shared
                        Output Folders
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Full Query History &amp;
                        Activity Dashboard
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => goToAuth('register')}
                  >
                    Get Started Pro →
                  </button>
                </div>

                <div className="qb-price-card">
                  <div>
                    <span className="qb-card-k">ENTERPRISE</span>
                    <div className="qb-price-val">Custom</div>
                    <p className="qb-price-desc">
                      Tailored deployment with custom security reviews and dedicated support.
                    </p>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> SSO / SAML &amp; Role-Based
                        Access Control
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Private Cloud VPC &amp;
                        Custom Model Routing
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Dedicated Onboarding &amp;
                        99.99% Uptime SLA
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
