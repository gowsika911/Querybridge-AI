import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Check,
  CreditCard,
  Database,
  FileSpreadsheet,
  Home,
  LayoutGrid,
  Lock,
  ScanText,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  X,
} from 'lucide-react'
import { FEATURE_MODES, SECURITY_PILLARS, validateSqlStrict } from '../data/landingData'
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
  const [activeSection, setActiveSection] = useState(
    initialTab && ['home', 'flow', 'security', 'pricing'].includes(initialTab) ? initialTab : 'home'
  )
  const [scrollPct, setScrollPct] = useState(0)
  const sectionRefs = useRef({})
  const didMountScrollRef = useRef(false)
  const [modeIdx, setModeIdx] = useState(0)
  const [secIdx, setSecIdx] = useState(0)
  const [sqlInput, setSqlInput] = useState(SECURITY_PILLARS[0].sample)
  const [sqlResult, setSqlResult] = useState({
    ok: true,
    msg: 'Allowed — read-only SELECT verified (50-row safety limit).',
  })
  const [billing, setBilling] = useState('m')
  const [pwaOpen, setPwaOpen] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState(null)

  function scrollToSection(id, updateQuery = true) {
    const target = sectionRefs.current[id]
    setActiveSection(id)
    if (updateQuery) {
      didMountScrollRef.current = true
      setSearchParams(id === 'home' ? {} : { tab: id }, { replace: true })
    }
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (didMountScrollRef.current) {
      didMountScrollRef.current = false
      return
    }
    if (tab && ['home', 'flow', 'security', 'pricing'].includes(tab)) {
      const target = sectionRefs.current[tab]
      if (target) {
        requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        })
      }
    }
  }, [searchParams])

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement
      const maxScroll = doc.scrollHeight - doc.clientHeight
      if (maxScroll <= 0) {
        setScrollPct(0)
        return
      }
      setScrollPct(Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)))
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const revealEls = Array.from(document.querySelectorAll('[data-reveal]'))
    if (!revealEls.length || typeof IntersectionObserver === 'undefined') return

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed')
            revealObserver.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
    )

    revealEls.forEach((el) => revealObserver.observe(el))
    return () => revealObserver.disconnect()
  }, [])

  useEffect(() => {
    const nodes = NAV_ITEMS.map((item) => sectionRefs.current[item.id]).filter(Boolean)
    if (!nodes.length || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id)
        }
      },
      { rootMargin: '-32% 0px -48% 0px', threshold: [0.1, 0.35, 0.6] }
    )

    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])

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

  function runSqlTest(preset) {
    const query = preset !== undefined ? preset : sqlInput
    if (preset !== undefined) setSqlInput(preset)
    setSqlResult(validateSqlStrict(query))
  }

  function handlePickSec(idx) {
    setSecIdx(idx)
    runSqlTest(SECURITY_PILLARS[idx].sample)
  }

  const activeFeature = FEATURE_MODES[modeIdx] || FEATURE_MODES[0]

  return (
    <div className="qb-shell">
      <header className="qb-topbar">
        <div className="qb-scroll-progress" style={{ width: `${scrollPct}%` }} aria-hidden="true" />
        <div className="qb-topbar-inner">
          <div className="qb-topbar-left">
            <button type="button" className="qb-brand" onClick={() => scrollToSection('home')}>
              <img src="/assets/logo.svg" alt="QueryBridge AI" />
              <span>QueryBridge AI</span>
            </button>
          </div>

          <nav className="qb-top-nav" aria-label="Primary Navigation">
            {NAV_ITEMS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`qb-top-nav-btn ${activeSection === id ? 'active' : ''}`}
                onClick={() => scrollToSection(id)}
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
        <section
          id="home"
          ref={(el) => {
            sectionRefs.current.home = el
          }}
          className="qb-hero-section"
          aria-label="Overview"
        >
          {/* Floating 3D Purple Diamond / Crystal Background (Hero Section) */}
          <div className="qb-diamond-layer" aria-hidden="true" />
          <div className="qb-panel">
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
          </div>
        </section>

        <section
          id="flow"
          ref={(el) => {
            sectionRefs.current.flow = el
          }}
          className="qb-section qb-section-tint"
          aria-label="Features"
        >
          <div className="qb-ambient-bg" aria-hidden="true">
            <span className="qb-orb qb-orb-purple" />
            <span className="qb-orb qb-orb-emerald" />
            <div className="qb-ambient-grid" />
          </div>
          <div className="qb-panel">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head" data-reveal>
                <span className="qb-kicker qb-kicker-emerald">
                  <span className="qb-kicker-dot" />
                  UNIFIED ENGINE · ZERO ETL
                </span>
                <h2>From raw tables and messy PDFs to verified answers.</h2>
                <p>
                  No schema tagging or manual pipelines — QueryBridge pairs semantic file search
                  with strict read-only Postgres execution in one workspace.
                </p>
              </div>

              <div className="qb-bento-grid" data-reveal>
                <div className="qb-bento-live">
                  <div className="qb-bento-live-top">
                    <div>
                      <span className="qb-bento-eyebrow">INTERACTIVE PIPELINE</span>
                      <h3>One prompt across databases &amp; docs</h3>
                    </div>
                    <div className="qb-mode-tabs" role="tablist" aria-label="Engine modes">
                      {FEATURE_MODES.map((m, idx) => (
                        <button
                          key={m.id}
                          type="button"
                          role="tab"
                          aria-selected={modeIdx === idx}
                          className={`qb-mode-tab ${modeIdx === idx ? 'active' : ''}`}
                          onClick={() => setModeIdx(idx)}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="qb-bento-prompt-box">
                    <span className="qb-prompt-ico">
                      <Sparkles size={13} />
                    </span>
                    <p>“{activeFeature.prompt}”</p>
                    <span className="qb-emerald-pill">
                      <span className="qb-live-dot" /> {activeFeature.tag}
                    </span>
                  </div>

                  <div className="qb-bento-code-box">
                    <div className="qb-bento-code-head">
                      <span>{activeFeature.engine}</span>
                      <span className="qb-mode-pill">SELECT-Only Enforced</span>
                    </div>
                    <code>{activeFeature.query}</code>
                  </div>

                  <div className="qb-bento-answer">
                    <div>
                      <span className="qb-answer-k">Verified Output</span>
                      <p>{activeFeature.answer}</p>
                    </div>
                    <span className="qb-cite-badge">
                      <span className="qb-live-dot" />
                      {activeFeature.badge}
                    </span>
                  </div>
                </div>

                <div className="qb-bento-side">
                  <div className="qb-bento-card qb-bento-purple">
                    <div className="qb-bento-card-ico">
                      <ScanText size={18} />
                    </div>
                    <span className="qb-bento-mini-k">SCANNED DOCS &amp; SHEETS</span>
                    <h3>RapidOCR + Columnar Parsing</h3>
                    <p>
                      Drop scanned PDFs, Word contracts, invoices, or Excel sheets — indexed into
                      your private store with exact page-level citations.
                    </p>
                    <div className="qb-format-chips">
                      <span>PDF</span>
                      <span>DOCX</span>
                      <span>XLSX</span>
                      <span>CSV</span>
                      <span>PNG</span>
                    </div>
                  </div>

                  <div className="qb-bento-card qb-bento-emerald">
                    <div className="qb-bento-card-ico emerald">
                      <Database size={18} />
                    </div>
                    <span className="qb-bento-mini-k emerald">DUAL-DB FREEDOM</span>
                    <h3>Empty Supabase + Live Read-Only DB</h3>
                    <p>
                      Attach an empty Supabase for uploaded files alongside your production
                      read-only PostgreSQL database — swap Gemini 2.5, Groq, or Ollama anytime.
                    </p>
                  </div>
                </div>
              </div>

              <div className="qb-bento-strip" data-reveal>
                <div className="qb-strip-item">
                  <span className="qb-strip-ico">
                    <FileSpreadsheet size={16} />
                  </span>
                  <div>
                    <strong>Instant Output Folders</strong>
                    <p>Save any verified table or answer straight to workspace folders inside chat.</p>
                  </div>
                </div>
                <div className="qb-strip-item">
                  <span className="qb-strip-ico emerald">
                    <Lock size={16} />
                  </span>
                  <div>
                    <strong>Auto-Masked PII in RAM</strong>
                    <p>Emails, phone numbers, and IDs are masked in memory before LLM calls.</p>
                  </div>
                </div>
                <div className="qb-strip-item">
                  <span className="qb-strip-ico">
                    <Smartphone size={16} />
                  </span>
                  <div>
                    <strong>Installable Desktop &amp; Mobile App</strong>
                    <p>Install QueryBridge AI as a lightweight native-style PWA in one click.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="security"
          ref={(el) => {
            sectionRefs.current.security = el
          }}
          className="qb-section qb-section-security"
          aria-label="Security"
        >
          <div className="qb-sec-bg" aria-hidden="true">
            <span className="qb-sec-ring qb-sec-ring-1" />
            <span className="qb-sec-ring qb-sec-ring-2" />
            <span className="qb-orb qb-orb-emerald-lg" />
          </div>
          <div className="qb-panel">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head" data-reveal>
                <span className="qb-kicker qb-kicker-emerald">
                  <span className="qb-kicker-dot" />
                  ZERO-TRUST SECURITY · VAULT GUARD ACTIVE
                </span>
                <h2>Your credentials never touch disk. Your data stays yours.</h2>
                <p>
                  Built for sensitive finance, legal, and operations datasets with ephemeral
                  encryption and deterministic SQL firewalling.
                </p>
              </div>

              <div className="qb-sec-showcase" data-reveal>
                <div className="qb-sec-visual-card">
                  <img
                    src="/assets/security-visual.jpg"
                    alt="3D Purple and Emerald Security Shield Protecting Database Cubes"
                    className="qb-sec-art"
                  />
                  <div className="qb-sec-float-top">
                    <span className="qb-live-dot" />
                    <span>Zero Disk Footprint · Ephemeral RAM</span>
                  </div>
                  <div className="qb-sec-float-bar">
                    <div>
                      <strong>Fernet Encrypted</strong>
                      <span>Session keys</span>
                    </div>
                    <div>
                      <strong>AST Verified</strong>
                      <span>SELECT only</span>
                    </div>
                    <div>
                      <strong>BYO Supabase</strong>
                      <span>Private storage</span>
                    </div>
                  </div>
                </div>

                <div className="qb-sec-right">
                  <div className="qb-sec-pillars">
                    {SECURITY_PILLARS.map((item, idx) => {
                      const isOpen = secIdx === idx
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`qb-pillar-card ${isOpen ? 'active' : ''}`}
                          onClick={() => handlePickSec(idx)}
                        >
                          <div className="qb-pillar-top">
                            <span className="qb-pillar-num">{item.num}</span>
                            <h3>{item.title}</h3>
                            <span className="qb-pillar-tag">{item.tag}</span>
                          </div>
                          {isOpen && <p className="qb-pillar-detail">{item.detail}</p>}
                        </button>
                      )
                    })}
                  </div>

                  <div className="qb-guard-sheet">
                    <div className="qb-guard-head">
                      <ShieldCheck size={15} color="var(--qb-emerald)" />
                      <span>Test Live SQL AST Firewall</span>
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
                        style={{ height: 34, fontSize: 12, padding: '0 12px' }}
                        onClick={() =>
                          runSqlTest('SELECT region, SUM(revenue) FROM sales_q4 GROUP BY region;')
                        }
                      >
                        Safe SELECT
                      </button>
                      <button
                        type="button"
                        className="qb-btn qb-btn-outline"
                        style={{ height: 34, fontSize: 12, padding: '0 12px' }}
                        onClick={() => runSqlTest('DROP TABLE qb_users;')}
                      >
                        Unsafe DROP
                      </button>
                      <button
                        type="button"
                        className="qb-btn qb-btn-primary"
                        style={{ height: 34, fontSize: 12, padding: '0 14px' }}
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
              </div>
            </div>
          </div>
        </section>

        <section
          id="pricing"
          ref={(el) => {
            sectionRefs.current.pricing = el
          }}
          className="qb-section qb-section-tint"
          aria-label="Pricing"
        >
          <div className="qb-ambient-bg" aria-hidden="true">
            <span className="qb-orb qb-orb-purple-low" />
            <span className="qb-orb qb-orb-emerald-low" />
          </div>
          <div className="qb-panel">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head" data-reveal>
                <span className="qb-kicker">PLANS &amp; ACCESS</span>
                <h2>Simple plans that scale with your workspace.</h2>
                <p>Installable desktop and mobile web app access included on every plan.</p>
              </div>

              <div className="qb-segmented-row" data-reveal>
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

              <div className="qb-grid-3" data-reveal>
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
                        <Check size={14} color="var(--qb-emerald)" /> 1 Private Workspace
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Bring Your Own Database &amp;
                        API Key
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Desktop &amp; Mobile App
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
                        <Check size={14} color="var(--qb-emerald)" /> Live Read-Only Postgres + Docs
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Scanned PDF OCR &amp; Folders
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Chat History &amp; Saved Reports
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
                        <Check size={14} color="var(--qb-emerald)" /> SSO / SAML &amp; Custom RBAC
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Private VPC &amp; Custom
                        Models
                      </li>
                      <li>
                        <Check size={14} color="var(--qb-emerald)" /> Dedicated Onboarding &amp; SLA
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
          </div>
        </section>

        <footer className="qb-footer">
          <div className="qb-footer-inner">
            <span>QueryBridge AI · Read-Only SQL &amp; Private Document Workspace</span>
            <div className="qb-footer-links">
              <button type="button" onClick={() => goToAuth('login')}>
                Sign In
              </button>
              <button type="button" onClick={() => goToAuth('register')}>
                Create Account
              </button>
            </div>
          </div>
        </footer>
      </main>

      <nav className="qb-mobile-dock" aria-label="Mobile Navigation">
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`qb-dock-btn ${activeSection === id ? 'active' : ''}`}
            onClick={() => scrollToSection(id)}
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
