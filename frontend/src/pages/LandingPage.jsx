import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDown,
  Check,
  ChevronDown,
  CreditCard,
  Database,
  EyeOff,
  Home,
  KeyRound,
  LayoutGrid,
  Shield,
  ShieldCheck,
  User,
  X,
} from 'lucide-react'
import FeatureReel from '../components/FeatureReel'
import { SECURITY_PILLARS, USE_CASES } from '../data/landingData'
import './LandingPage.css'

const SEC_ICONS = {
  ram: KeyRound,
  sovereignty: Database,
  firewall: ShieldCheck,
  pii: EyeOff,
}

const NAV_ITEMS = [
  { id: 'home', label: 'Overview', Icon: Home },
  { id: 'flow', label: 'Features', Icon: LayoutGrid },
  { id: 'security', label: 'Security', Icon: Shield },
  { id: 'pricing', label: 'Pricing', Icon: CreditCard },
]

const PRICING_SPRINKLES = [
  { id: 1, x: '6%', d: '0.02s', t: '1.9s', dx: '-18px', r: '190deg', w: 9, h: 4, c: '#8538E8' },
  { id: 2, x: '11%', d: '0.16s', t: '2.2s', dx: '14px', r: '-210deg', w: 6, h: 6, c: '#10B981' },
  { id: 3, x: '16%', d: '0.08s', t: '1.8s', dx: '22px', r: '160deg', w: 10, h: 4, c: '#6929C4' },
  { id: 4, x: '21%', d: '0.24s', t: '2.3s', dx: '-12px', r: '240deg', w: 7, h: 7, c: '#C4B5FD' },
  { id: 5, x: '26%', d: '0.05s', t: '2.0s', dx: '-24px', r: '-180deg', w: 9, h: 4, c: '#34D399' },
  { id: 6, x: '31%', d: '0.28s', t: '2.1s', dx: '18px', r: '220deg', w: 8, h: 4, c: '#8538E8' },
  { id: 7, x: '36%', d: '0.11s', t: '1.85s', dx: '-10px', r: '150deg', w: 6, h: 6, c: '#10B981' },
  { id: 8, x: '41%', d: '0.32s', t: '2.35s', dx: '26px', r: '-260deg', w: 10, h: 4, c: '#6929C4' },
  { id: 9, x: '45%', d: '0.06s', t: '2.05s', dx: '-16px', r: '180deg', w: 6, h: 6, c: '#A78BFA' },
  { id: 10, x: '50%', d: '0.21s', t: '1.95s', dx: '12px', r: '-170deg', w: 9, h: 4, c: '#10B981' },
  { id: 11, x: '54%', d: '0.14s', t: '2.25s', dx: '-22px', r: '210deg', w: 7, h: 7, c: '#8538E8' },
  { id: 12, x: '59%', d: '0.29s', t: '1.9s', dx: '20px', r: '-200deg', w: 10, h: 4, c: '#34D399' },
  { id: 13, x: '64%', d: '0.04s', t: '2.15s', dx: '-14px', r: '175deg', w: 6, h: 6, c: '#6929C4' },
  { id: 14, x: '69%', d: '0.25s', t: '2.4s', dx: '24px', r: '-230deg', w: 9, h: 4, c: '#C4B5FD' },
  { id: 15, x: '74%', d: '0.09s', t: '1.85s', dx: '-20px', r: '200deg', w: 8, h: 4, c: '#10B981' },
  { id: 16, x: '79%', d: '0.34s', t: '2.1s', dx: '16px', r: '-190deg', w: 6, h: 6, c: '#8538E8' },
  { id: 17, x: '84%', d: '0.13s', t: '2.3s', dx: '-18px', r: '220deg', w: 10, h: 4, c: '#6929C4' },
  { id: 18, x: '89%', d: '0.22s', t: '1.95s', dx: '14px', r: '-240deg', w: 7, h: 7, c: '#34D399' },
  { id: 19, x: '94%', d: '0.07s', t: '2.2s', dx: '-24px', r: '165deg', w: 9, h: 4, c: '#A78BFA' },
  { id: 20, x: '19%', d: '0.38s', t: '2.25s', dx: '18px', r: '215deg', w: 6, h: 6, c: '#10B981' },
  { id: 21, x: '48%', d: '0.41s', t: '2.1s', dx: '-20px', r: '-175deg', w: 8, h: 4, c: '#8538E8' },
  { id: 22, x: '72%', d: '0.36s', t: '2.35s', dx: '22px', r: '250deg', w: 6, h: 6, c: '#6929C4' },
  { id: 23, x: '86%', d: '0.42s', t: '2.0s', dx: '-16px', r: '-210deg', w: 9, h: 4, c: '#10B981' },
  { id: 24, x: '33%', d: '0.44s', t: '2.2s', dx: '16px', r: '185deg', w: 6, h: 6, c: '#34D399' },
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
  const pricingVisibleRef = useRef(false)
  const useCaseMenuRef = useRef(null)
  const [billing, setBilling] = useState('m')
  const [openSecId, setOpenSecId] = useState(null)
  const [useCaseOpen, setUseCaseOpen] = useState(false)
  const [pricingBurstKey, setPricingBurstKey] = useState(0)
  const [pwaOpen, setPwaOpen] = useState(false)
  const [salesOpen, setSalesOpen] = useState(false)
  const [salesEmail, setSalesEmail] = useState('')
  const [salesTeam, setSalesTeam] = useState('10-50 seats')
  const [salesSent, setSalesSent] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState(null)

  useEffect(() => {
    const onDocClick = (e) => {
      if (useCaseMenuRef.current && !useCaseMenuRef.current.contains(e.target)) {
        setUseCaseOpen(false)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setUseCaseOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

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
        entries.forEach((entry) => {
          if (entry.target?.id === 'pricing') {
            if (entry.isIntersecting && !pricingVisibleRef.current) {
              pricingVisibleRef.current = true
              setPricingBurstKey((k) => k + 1)
            } else if (!entry.isIntersecting) {
              pricingVisibleRef.current = false
            }
          }
        })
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

  return (
    <div className="qb-shell">
      <header className="qb-topbar">
        <div className="qb-scroll-progress" style={{ width: `${scrollPct}%` }} aria-hidden="true" />
        <div className="qb-topbar-inner">
          <div className="qb-topbar-left">
            <button type="button" className="qb-brand" onClick={() => scrollToSection('home')}>
              <img src="/assets/logo.png" alt="QueryBridge AI" />
              <span>QueryBridge AI</span>
            </button>
          </div>

          <nav className="qb-top-nav" aria-label="Primary Navigation">
            {NAV_ITEMS.slice(0, 2).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`qb-top-nav-btn ${activeSection === id ? 'active' : ''}`}
                onClick={() => {
                  setUseCaseOpen(false)
                  scrollToSection(id)
                }}
              >
                {label}
              </button>
            ))}

            <div className="qb-nav-dd" ref={useCaseMenuRef}>
              <button
                type="button"
                className={`qb-top-nav-btn qb-nav-dd-btn ${useCaseOpen ? 'active' : ''}`}
                aria-expanded={useCaseOpen}
                onClick={() => setUseCaseOpen((v) => !v)}
              >
                <span>Use Cases</span>
                <ChevronDown size={13} className={useCaseOpen ? 'rot' : ''} />
              </button>

              {useCaseOpen && (
                <div className="qb-usecase-menu" role="menu" aria-label="QueryBridge Use Cases">
                  <div className="qb-usecase-split">
                    <div className="qb-usecase-col">
                      {USE_CASES.slice(0, 2).map((uc) => (
                        <button
                          key={uc.id}
                          type="button"
                          className="qb-usecase-item"
                          onClick={() => {
                            setUseCaseOpen(false)
                            scrollToSection('flow')
                          }}
                        >
                          <strong>{uc.title}</strong>
                          <p>{uc.desc}</p>
                        </button>
                      ))}
                    </div>

                    <div className="qb-usecase-divider" aria-hidden="true" />

                    <div className="qb-usecase-col">
                      {USE_CASES.slice(2, 4).map((uc) => (
                        <button
                          key={uc.id}
                          type="button"
                          className="qb-usecase-item"
                          onClick={() => {
                            setUseCaseOpen(false)
                            scrollToSection('flow')
                          }}
                        >
                          <strong>{uc.title}</strong>
                          <p>{uc.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="qb-usecase-foot">
                    <span>Explore workflows in workspace</span>
                    <button
                      type="button"
                      onClick={() => {
                        setUseCaseOpen(false)
                        goToAuth('register')
                      }}
                    >
                      Try Workspace →
                    </button>
                  </div>
                </div>
              )}
            </div>

            {NAV_ITEMS.slice(2).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`qb-top-nav-btn ${activeSection === id ? 'active' : ''}`}
                onClick={() => {
                  setUseCaseOpen(false)
                  scrollToSection(id)
                }}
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
                <button
                  type="button"
                  className="qb-scroll-cue"
                  onClick={() => scrollToSection('flow')}
                >
                  <span>Scroll to explore</span>
                  <ArrowDown size={13} />
                </button>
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
                <span className="qb-kicker">PRODUCT WORKFLOW</span>
                <h2>Tables and documents in one flow.</h2>
                <p>
                  Connect an empty Supabase alongside your read-only Postgres database, extract
                  scanned PDFs with RapidOCR, and export cited answers straight from chat without
                  leaving your workspace.
                </p>
              </div>

              <FeatureReel />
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
                <span className="qb-kicker">SECURITY ARCHITECTURE</span>
                <h2>Private by architecture. Read-only always.</h2>
                <p>
                  Credentials stay strictly in Fernet-encrypted session memory while uploaded
                  documents remain in your own Supabase, backed by deterministic SQL verification on
                  every prompt.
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
                  <div className="qb-sec-list">
                    {SECURITY_PILLARS.map((item) => {
                      const IconComp = SEC_ICONS[item.id] || ShieldCheck
                      const isOpen = openSecId === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`qb-sec-row ${isOpen ? 'open' : ''}`}
                          aria-expanded={isOpen}
                          onClick={() => setOpenSecId(isOpen ? null : item.id)}
                        >
                          <div className="qb-sec-row-head">
                            <span className="qb-sec-row-ico">
                              <IconComp size={17} />
                            </span>
                            <h3>{item.title}</h3>
                            <ChevronDown size={16} className="qb-sec-row-chev" />
                          </div>
                          {isOpen && <p className="qb-sec-row-desc">{item.detail}</p>}
                        </button>
                      )
                    })}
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
          {pricingBurstKey > 0 && (
            <div key={pricingBurstKey} className="qb-sprinkles-stage" aria-hidden="true">
              {PRICING_SPRINKLES.map((sp) => (
                <span
                  key={sp.id}
                  className="qb-sprinkle"
                  style={{
                    left: sp.x,
                    width: sp.w,
                    height: sp.h,
                    background: sp.c,
                    animationDelay: sp.d,
                    animationDuration: sp.t,
                    '--sp-dx': sp.dx,
                    '--sp-rot': sp.r,
                  }}
                />
              ))}
            </div>
          )}
          <div className="qb-panel">
            <div className="qb-editorial-wrap">
              <div className="qb-editorial-head" data-reveal>
                <span className="qb-kicker">PLANS &amp; ACCESS</span>
                <h2>Plans built for every workspace.</h2>
                <p>
                  Start free with your own database and API keys, or upgrade for live team Postgres
                  access, scanned PDF citations, and installable desktop and mobile web apps.
                </p>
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
                    <div className="qb-price-val">Contact</div>
                    <p className="qb-price-desc">
                      Reach our team directly for custom security reviews, onboarding, and hosting.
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
                    <div className="qb-contact-strip">
                      <a href="mailto:quantum5@gmail.com">quantum5@gmail.com</a>
                      <div className="qb-contact-phones">
                        <a href="tel:+917200740595">7200740595</a>
                        <span>·</span>
                        <a href="tel:+916379394901">6379394901</a>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-outline"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setSalesSent(false)
                      setSalesOpen(true)
                    }}
                  >
                    Contact Us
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

      {salesOpen && (
        <div
          className="qb-modal-bg"
          role="dialog"
          aria-modal="true"
          aria-label="Enterprise Workspace Inquiry"
          onClick={() => setSalesOpen(false)}
        >
          <div className="qb-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="qb-dialog-banner">
              <div>
                <h3>Enterprise Workspace Inquiry</h3>
                <p>Private VPC, SSO/SAML &amp; custom read-only SLAs</p>
              </div>
              <button
                type="button"
                className="qb-btn qb-btn-outline"
                style={{ height: 30, padding: '0 10px' }}
                onClick={() => setSalesOpen(false)}
                aria-label="Close sales modal"
              >
                <X size={14} />
              </button>
            </div>
            <div className="qb-dialog-body">
              {salesSent ? (
                <div className="qb-sales-ok">
                  <strong>Inquiry ready for {salesEmail}</strong>
                  <p>
                    Your email draft was prepared for{' '}
                    <a href="mailto:quantum5@gmail.com">quantum5@gmail.com</a>. You can also call
                    or WhatsApp us directly:
                  </p>
                  <div className="qb-contact-phones qb-contact-modal-phones">
                    <a href="tel:+917200740595">7200740595</a>
                    <span>·</span>
                    <a href="tel:+916379394901">6379394901</a>
                  </div>
                  <button
                    type="button"
                    className="qb-btn qb-btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => setSalesOpen(false)}
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form
                  className="qb-sales-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!salesEmail.trim()) return
                    const subject = encodeURIComponent(
                      `QueryBridge AI Enterprise Inquiry (${salesTeam})`
                    )
                    const body = encodeURIComponent(
                      `Hi QueryBridge AI Team,\n\nWork Email: ${salesEmail.trim()}\nTeam Size: ${salesTeam}\n\nWe would like to discuss Enterprise onboarding and deployment.`
                    )
                    window.location.href = `mailto:quantum5@gmail.com?subject=${subject}&body=${body}`
                    setSalesSent(true)
                  }}
                >
                  <div className="qb-contact-box">
                    <a href="mailto:quantum5@gmail.com">quantum5@gmail.com</a>
                    <div className="qb-contact-phones">
                      <a href="tel:+917200740595">7200740595</a>
                      <span>·</span>
                      <a href="tel:+916379394901">6379394901</a>
                    </div>
                  </div>
                  <label>
                    <span>Work Email</span>
                    <input
                      type="email"
                      required
                      value={salesEmail}
                      onChange={(e) => setSalesEmail(e.target.value)}
                      placeholder="security@company.com"
                    />
                  </label>
                  <label>
                    <span>Team Size</span>
                    <select value={salesTeam} onChange={(e) => setSalesTeam(e.target.value)}>
                      <option value="10-50 seats">10-50 seats</option>
                      <option value="50-250 seats">50-250 seats</option>
                      <option value="250+ seats">250+ seats</option>
                    </select>
                  </label>
                  <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                    <button type="submit" className="qb-btn qb-btn-primary" style={{ flex: 1 }}>
                      Send Email Inquiry →
                    </button>
                    <button
                      type="button"
                      className="qb-btn qb-btn-outline"
                      onClick={() => setSalesOpen(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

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
