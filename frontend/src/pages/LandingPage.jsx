import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, CreditCard, Home, LayoutGrid, Shield, User, X } from 'lucide-react'
import {
  DEPTS,
  DEPT_TABS,
  SECURITY_ZONES,
  ZONES,
  ZONE_PILLS,
  validateSqlStrict,
} from '../data/landingData'
import './LandingPage.css'

const NAV_ITEMS = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'flow', label: 'Use Cases', Icon: LayoutGrid },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'pricing', label: 'Pricing', Icon: CreditCard },
]

export default function LandingPage() {
  const navigate = useNavigate()
  const [panel, setPanel] = useState('home')
  const [zoneIdx, setZoneIdx] = useState(0)
  const [deptIdx, setDeptIdx] = useState(0)
  const [roleIdx, setRoleIdx] = useState(0)
  const [secIdx, setSecIdx] = useState(0)
  const [sqlInput, setSqlInput] = useState(SECURITY_ZONES[0].sample)
  const [sqlResult, setSqlResult] = useState({
    ok: true,
    msg: 'Ready — test any read-only or adversarial SQL query.',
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
    <div className="qb-shell">
      {/* Gently floating 3D purple diamond/crystal background */}
      <div className="qb-diamond-layer" aria-hidden="true" />

      <header className="qb-topbar">
        <button type="button" className="qb-brand-pill" onClick={() => setPanel('home')}>
          <img src="/assets/logo.svg" alt="QueryBridge AI" />
          <span>QueryBridge AI</span>
        </button>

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

        <div className="qb-actions-pill">
          <button
            type="button"
            className="qb-btn qb-btn-ghost qb-hide-sm"
            onClick={handleInstallApp}
          >
            Install App
          </button>
          <button
            type="button"
            className="qb-btn qb-btn-ghost qb-hide-sm"
            onClick={() => goToAuth('login')}
          >
            Sign In
          </button>
          <button
            type="button"
            className="qb-btn qb-btn-primary"
            onClick={() => goToAuth('register')}
          >
            Sign Up →
          </button>
        </div>
      </header>

      <main className="qb-stage">
        {panel === 'home' && (
          <section className="qb-panel" aria-label="Home">
            <div className="qb-home-wrap">
              <div className="qb-home-hero">
                <div className="qb-badge">
                  <span className="qb-badge-dot" />
                  Zero Data Custody · Dual-DB + RAG
                </div>
                <h1 className="qb-hero-title">
                  Your Data.
                  <span>Instant Answers.</span>
                </h1>
                <p className="qb-hero-sub">
                  Sign in to open your private workspace, connect your Supabase and read-only
                  Postgres, and query tables or scanned PDFs safely.
                </p>
                <div className="qb-hero-ctas">
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary qb-btn-lg"
                    onClick={() => goToAuth('register')}
                  >
                    Sign Up Free →
                  </button>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline qb-btn-lg"
                    onClick={handleInstallApp}
                  >
                    Install App (PWA)
                  </button>
                </div>
              </div>

              <div className="qb-home-footer-row">
                <div className="qb-trust-strip">
                  <div>
                    <strong>4-Zone Isolation</strong>
                    <span>RAM Vault + Tenant RLS</span>
                  </div>
                  <div>
                    <strong>SELECT-Only</strong>
                    <span>SQLGlot AST Guard</span>
                  </div>
                  <div>
                    <strong>Standalone App</strong>
                    <span>Desktop &amp; Mobile</span>
                  </div>
                </div>

                <div className="qb-mini-arch">
                  <div className="qb-mini-arch-top">
                    <span>ARCHITECTURE INSPECTOR</span>
                    <span style={{ color: 'var(--qb-emerald-mint)' }}>● ZERO DISK</span>
                  </div>
                  <div className="qb-zone-pills">
                    {ZONE_PILLS.map((label, idx) => (
                      <button
                        key={label}
                        type="button"
                        className={`qb-z-pill ${zoneIdx === idx ? 'active' : ''}`}
                        onClick={() => setZoneIdx(idx)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="qb-z-readout">{ZONES[zoneIdx]}</div>
                </div>
              </div>
            </div>
          </section>
        )}

        {panel === 'flow' && (
          <section className="qb-panel" aria-label="Use Cases">
            <div className="qb-panel-inner">
              <div className="qb-panel-head">
                <div>
                  <h2>One Workspace. Every Team.</h2>
                  <p>Select a team and workflow to preview how SQL and document RAG work inside the app.</p>
                </div>
                <button
                  type="button"
                  className="qb-btn qb-btn-primary"
                  onClick={() => goToAuth('register')}
                >
                  Enter Workspace →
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

                <div className="qb-console-card">
                  <div className="qb-console-top">
                    <span>LIVE PREVIEW · {selectedRole.t.toUpperCase()}</span>
                    <span className="qb-route-pill">{selectedRole.route}</span>
                  </div>
                  <div className="qb-console-q">“{selectedRole.q}”</div>
                  <div className="qb-console-sql">{selectedRole.sql}</div>
                  <div className="qb-console-foot">
                    <span>Source: {selectedRole.cite}</span>
                    <button
                      type="button"
                      className="qb-btn qb-btn-outline"
                      style={{
                        height: 30,
                        fontSize: 11.5,
                        borderColor: 'rgba(196,181,253,0.4)',
                        background: 'rgba(255,255,255,0.1)',
                        color: '#fff',
                      }}
                      onClick={() => goToAuth('register')}
                    >
                      Run in Workspace →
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
                  <h2>Zero-Data-Custody Security</h2>
                  <p>Click any zone to inspect isolation rules, or test live SQL validation below.</p>
                </div>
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
                      <span style={{ fontSize: 11, fontWeight: 700 }}>{z.meta}</span>
                    </div>
                    <h3>{z.title}</h3>
                    <p>{z.desc}</p>
                  </button>
                ))}
              </div>

              <div className="qb-guard-bar">
                <input
                  className="qb-sql-inp"
                  value={sqlInput}
                  onChange={(e) => setSqlInput(e.target.value)}
                  aria-label="Test SQL query"
                />
                <button
                  type="button"
                  className="qb-btn qb-btn-outline"
                  style={{ height: 34, fontSize: 12 }}
                  onClick={() =>
                    runSqlTest('SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;')
                  }
                >
                  Safe SELECT
                </button>
                <button
                  type="button"
                  className="qb-btn qb-btn-outline"
                  style={{ height: 34, fontSize: 12 }}
                  onClick={() => runSqlTest('DROP TABLE qb_users;')}
                >
                  Unsafe DROP
                </button>
                <button
                  type="button"
                  className="qb-btn qb-btn-primary"
                  style={{ height: 34, fontSize: 12 }}
                  onClick={() => runSqlTest()}
                >
                  Verify SQL
                </button>
                <span
                  style={{
                    width: '100%',
                    fontFamily: 'var(--qb-mono)',
                    fontSize: 12,
                    color: sqlResult.ok ? 'var(--qb-emerald-mint)' : 'var(--qb-rose-border)',
                  }}
                >
                  {sqlResult.ok ? '● ' : '✕ '}
                  {sqlResult.msg}
                </span>
              </div>
            </div>
          </section>
        )}

        {panel === 'pricing' && (
          <section className="qb-panel" aria-label="Pricing">
            <div className="qb-panel-inner">
              <div className="qb-panel-head">
                <div>
                  <h2>Simple, Transparent Pricing</h2>
                  <p>Standalone Desktop &amp; Mobile Web App included on every plan.</p>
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
                    Yearly (-20%)
                  </button>
                </div>
              </div>

              <div className="qb-grid-3">
                <div className="qb-price-card">
                  <div>
                    <span className="qb-card-k">STARTER</span>
                    <div className="qb-price-val">
                      $0{' '}
                      <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--qb-ink-3)' }}>
                        / mo
                      </span>
                    </div>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> 1 Multi-Tenant Workspace
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Your Own Supabase &amp; LLM
                        Key
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Standalone PWA App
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
                    <span className="qb-card-k" style={{ color: 'var(--qb-purple-soft)' }}>
                      PRO WORKSPACE
                    </span>
                    <div className="qb-price-val">
                      {billing === 'y' ? '$23' : '$29'}{' '}
                      <span style={{ fontSize: 12, fontWeight: 500, color: '#ddd6fe' }}>
                        / seat
                      </span>
                    </div>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-soft)" /> Live Read-Only Postgres +
                        Supabase
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-soft)" /> RapidOCR + Cross-Device
                        Folders
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-soft)" /> Event &amp; SQL Audit
                        Telemetry
                      </li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="qb-btn"
                    style={{ width: '100%', background: '#ffffff', color: 'var(--qb-purple-deep)' }}
                    onClick={() => goToAuth('register')}
                  >
                    Sign Up Pro →
                  </button>
                </div>

                <div className="qb-price-card">
                  <div>
                    <span className="qb-card-k">ENTERPRISE</span>
                    <div className="qb-price-val">Custom</div>
                    <ul className="qb-price-ul">
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> SSO / SAML &amp; Custom RBAC
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> Dedicated Private VPC &amp;
                        Ollama
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-purple-2)" /> 99.99% Uptime SLA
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
        <div className="qb-modal-bg" role="dialog" aria-modal="true" aria-label="Install QueryBridge App">
          <div className="qb-dialog">
            <div className="qb-dialog-banner">
              <div>
                <h3>Install QueryBridge App</h3>
                <p>Standalone workspace · Zero website pages</p>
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
                Installs only the dedicated <strong>QueryBridge App</strong> on Desktop &amp;
                Mobile — zero website pages included.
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
                  Launch App →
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
