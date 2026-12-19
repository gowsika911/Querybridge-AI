import { useEffect, useState } from 'react'
import {
  ArrowUp,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Paperclip,
  Pause,
  Play,
  Plus,
  ScanText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import './FeatureReel.css'

const SCENES = [
  { id: 'connect', step: '01', label: 'Flexible DB Connect' },
  { id: 'upload', step: '02', label: 'Upload & OCR Scan' },
  { id: 'chat', step: '03', label: 'Ask in Chat UI' },
  { id: 'result', step: '04', label: 'Cited Output' },
]

const SCENE_DURATION_MS = 4000

export default function FeatureReel() {
  const [sceneIdx, setSceneIdx] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [hovered, setHovered] = useState(false)
  const isRunning = playing && !hovered

  useEffect(() => {
    if (!isRunning) return undefined
    const timer = window.setInterval(() => {
      setSceneIdx((prev) => (prev + 1) % SCENES.length)
    }, SCENE_DURATION_MS)
    return () => window.clearInterval(timer)
  }, [isRunning])

  return (
    <div
      className="fr-shell"
      data-reveal
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="fr-topbar">
        <div className="fr-chrome-left">
          <div className="fr-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="fr-title">QueryBridge AI · End-to-End Workspace Flow</span>
        </div>

        <div className="fr-chrome-right">
          <span className={`fr-loop-pill ${isRunning ? 'live' : ''}`}>
            <span className="fr-loop-dot" />
            <span>{isRunning ? 'AUTO-PLAY REEL' : hovered && playing ? 'HOVER PAUSED' : 'PAUSED'}</span>
          </span>
          <button
            type="button"
            className="fr-play-btn"
            onClick={() => setPlaying((v) => !v)}
            aria-label={playing ? 'Pause product reel' : 'Play product reel'}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
        </div>
      </div>

      <div className="fr-stage">
        <div key={sceneIdx} className="fr-scene">
          {sceneIdx === 0 && (
            <div className="fr-s1-wrap">
              <div className="fr-s1-banner">
                <span>Connect one database — or link both for hybrid SQL + file queries</span>
              </div>
              <div className="fr-s1">
                <div className="fr-node fr-node-left">
                  <span className="fr-node-ico">
                    <Database size={18} />
                  </span>
                  <div>
                    <span className="fr-node-k">OPTION A · EXISTING DATA DB</span>
                    <strong>Query Live Tables Directly</strong>
                    <small>Postgres / Neon Read-Only · No file DB needed</small>
                  </div>
                </div>

                <div className="fr-bridge" aria-hidden="true">
                  <span className="fr-or-pill">OR BOTH TOGETHER</span>
                  <div className="fr-bridge-track">
                    <span className="fr-packet fr-p1" />
                    <span className="fr-packet fr-p2" />
                  </div>
                  <span className="fr-bridge-badge">
                    <ShieldCheck size={13} />
                    Fernet Encrypted RAM
                  </span>
                </div>

                <div className="fr-node fr-node-right">
                  <span className="fr-node-ico emerald">
                    <Database size={18} />
                  </span>
                  <div>
                    <span className="fr-node-k emerald">OPTION B · EMPTY SUPABASE</span>
                    <strong>Store &amp; Query Uploaded Files</strong>
                    <small>Required only when uploading PDFs / Excel</small>
                  </div>
                </div>
              </div>
            </div>
          )}

          {sceneIdx === 1 && (
            <div className="fr-s2">
              <div className="fr-scan-card">
                <div className="fr-scan-beam" aria-hidden="true" />
                <div className="fr-file-row">
                  <span className="fr-file-ico">
                    <FileText size={16} />
                  </span>
                  <div>
                    <strong>Q4_Board_Deck.pdf</strong>
                    <span>Scanned PDF · 14 Pages</span>
                  </div>
                  <span className="fr-file-ok">RapidOCR 200 DPI</span>
                </div>
                <div className="fr-file-row delay-1">
                  <span className="fr-file-ico emerald">
                    <FileSpreadsheet size={16} />
                  </span>
                  <div>
                    <strong>invoice_ledger.xlsx</strong>
                    <span>3 Sheets · 1,420 Rows</span>
                  </div>
                  <span className="fr-file-ok">DuckDB Indexed</span>
                </div>
              </div>

              <div className="fr-ocr-meta">
                <span className="fr-ocr-chip">
                  <ScanText size={13} />
                  24 Vector Chunks Extracted
                </span>
                <span className="fr-ocr-chip emerald">
                  <CheckCircle2 size={13} />
                  Stored Strictly in Your Supabase
                </span>
              </div>
            </div>
          )}

          {sceneIdx === 2 && (
            <div className="fr-chat-ui">
              <div className="fr-chat-sb" aria-hidden="true">
                <div className="fr-sb-new">
                  <Plus size={11} /> New chat
                </div>
                <div className="fr-sb-item">
                  <Database size={11} /> Databases
                </div>
                <div className="fr-sb-item">
                  <FolderOpen size={11} /> Files
                </div>
                <div className="fr-sb-label">Recents</div>
                <div className="fr-sb-thread active">Q4 Margin vs PDF</div>
                <div className="fr-sb-thread">Company Headcount</div>
              </div>

              <div className="fr-chat-main">
                <div className="fr-chat-bar">
                  <span className="fr-chat-pill ok">
                    <span className="fr-loop-dot" /> Connected
                  </span>
                  <span className="fr-chat-chip">Gemini 2.5 · Guarded</span>
                </div>

                <div className="fr-chat-stream">
                  <div className="fr-user-bubble">
                    Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf
                  </div>

                  <div className="fr-ai-checks">
                    <div className="fr-check-line d1">
                      <CheckCircle2 size={13} color="#059669" />
                      <span>PII scrubbed in RAM · AST validated (SELECT only)</span>
                    </div>
                    <div className="fr-check-line d2">
                      <Sparkles size={13} color="#6929c4" />
                      <span>Combining Postgres sales_q4 + Page 4 PDF citations...</span>
                    </div>
                  </div>
                </div>

                <div className="fr-composer">
                  <div className="fr-typewriter">Ask a follow-up across your tables or files...</div>
                  <div className="fr-comp-actions">
                    <span className="fr-comp-attach">
                      <Paperclip size={11} /> Attach
                    </span>
                    <span className="fr-comp-send">
                      <ArrowUp size={12} />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {sceneIdx === 3 && (
            <div className="fr-chat-ui">
              <div className="fr-chat-sb" aria-hidden="true">
                <div className="fr-sb-new">
                  <Plus size={11} /> New chat
                </div>
                <div className="fr-sb-item">
                  <Database size={11} /> Databases
                </div>
                <div className="fr-sb-item active">
                  <FolderOpen size={11} /> Files
                </div>
                <div className="fr-sb-label">Recents</div>
                <div className="fr-sb-thread active">Q4 Margin vs PDF</div>
                <div className="fr-sb-thread">Company Headcount</div>
              </div>

              <div className="fr-chat-main">
                <div className="fr-s4">
                  <div className="fr-answer-head">
                    <span className="fr-ans-brand">
                      <Sparkles size={13} /> QueryBridge
                    </span>
                    <span className="fr-ans-cite">
                      <span className="fr-loop-dot" />
                      Q4_Board_Deck.pdf · p.4 + Live Postgres
                    </span>
                  </div>

                  <p className="fr-ans-summary">
                    North America margin led Q4 at <strong>+4.2% QoQ ($4.20M)</strong>, matching
                    the executive variance commentary on page 4.
                  </p>

                  <div className="fr-ans-table">
                    <div className="fr-ans-tr head">
                      <span>Region</span>
                      <span>Revenue</span>
                      <span>QoQ Margin</span>
                    </div>
                    <div className="fr-ans-tr r1">
                      <span>North America</span>
                      <span>$4.20M</span>
                      <span className="emerald">+4.2%</span>
                    </div>
                    <div className="fr-ans-tr r2">
                      <span>Europe</span>
                      <span>$2.95M</span>
                      <span className="emerald">+2.8%</span>
                    </div>
                    <div className="fr-ans-tr r3">
                      <span>APAC</span>
                      <span>$1.88M</span>
                      <span className="emerald">+5.1%</span>
                    </div>
                  </div>

                  <div className="fr-ans-foot">
                    <span className="fr-sql-chip">Read-Only SQL · LIMIT 50</span>
                    <span className="fr-saved-toast">
                      <CheckCircle2 size={12} />
                      Auto-saved in Chat History
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="fr-timeline" role="tablist" aria-label="Product reel scenes">
        {SCENES.map((sc, idx) => {
          const isActive = sceneIdx === idx
          return (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`fr-step ${isActive ? 'active' : ''}`}
              onClick={() => setSceneIdx(idx)}
            >
              <div className="fr-step-head">
                <span className="fr-step-num">{sc.step}</span>
                <span className="fr-step-label">{sc.label}</span>
              </div>
              <span className="fr-step-bar">
                <span
                  key={`${sceneIdx}-${isRunning}`}
                  className={`fr-step-fill ${isActive && isRunning ? 'animating' : isActive ? 'paused' : ''}`}
                />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
