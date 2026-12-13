import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Pause,
  Play,
  ScanText,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import './FeatureReel.css'

const SCENES = [
  { id: 'connect', step: '01', label: 'Connect Dual DBs' },
  { id: 'upload', step: '02', label: 'Upload & OCR Scan' },
  { id: 'guard', step: '03', label: 'Ask & AST Guard' },
  { id: 'result', step: '04', label: 'Cited Answer & Export' },
]

const SCENE_DURATION_MS = 3800

export default function FeatureReel() {
  const [sceneIdx, setSceneIdx] = useState(0)
  const [playing, setPlaying] = useState(true)

  useEffect(() => {
    if (!playing) return undefined
    const timer = window.setInterval(() => {
      setSceneIdx((prev) => (prev + 1) % SCENES.length)
    }, SCENE_DURATION_MS)
    return () => window.clearInterval(timer)
  }, [playing])

  return (
    <div className="fr-shell" data-reveal>
      <div className="fr-topbar">
        <div className="fr-chrome-left">
          <div className="fr-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="fr-title">QueryBridge AI · Workspace Product Reel</span>
        </div>

        <div className="fr-chrome-right">
          <span className={`fr-loop-pill ${playing ? 'live' : ''}`}>
            <span className="fr-loop-dot" />
            <span>{playing ? 'AUTO-PLAY REEL' : 'PAUSED'}</span>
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
            <div className="fr-s1">
              <div className="fr-node fr-node-left">
                <span className="fr-node-ico">
                  <Database size={18} />
                </span>
                <div>
                  <span className="fr-node-k">EMPTY SUPABASE</span>
                  <strong>Private File &amp; Vector Store</strong>
                  <small>Port 5432 · Customer Owned</small>
                </div>
              </div>

              <div className="fr-bridge" aria-hidden="true">
                <div className="fr-bridge-track">
                  <span className="fr-packet fr-p1" />
                  <span className="fr-packet fr-p2" />
                </div>
                <span className="fr-bridge-badge">
                  <ShieldCheck size={13} />
                  Fernet RAM Link · 0B Disk
                </span>
              </div>

              <div className="fr-node fr-node-right">
                <span className="fr-node-ico emerald">
                  <Database size={18} />
                </span>
                <div>
                  <span className="fr-node-k emerald">COMPANY POSTGRES</span>
                  <strong>Read-Only Production Tables</strong>
                  <small>AST Enforced · LIMIT 50</small>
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
                  Saved in Private Supabase
                </span>
              </div>
            </div>
          )}

          {sceneIdx === 2 && (
            <div className="fr-s3">
              <div className="fr-prompt-bar">
                <span className="fr-prompt-spark">
                  <Sparkles size={14} />
                </span>
                <div className="fr-typewriter">
                  Compare Q4 regional margin in Postgres with Q4_Board_Deck.pdf
                </div>
                <span className="fr-send-pill">Running</span>
              </div>

              <div className="fr-checks-stack">
                <div className="fr-check-line d1">
                  <CheckCircle2 size={14} color="#10B981" />
                  <span>PII Scrubber active — emails &amp; IDs masked in RAM</span>
                </div>
                <div className="fr-check-line d2">
                  <CheckCircle2 size={14} color="#10B981" />
                  <span>AST Guardrail verified: read-only SELECT only</span>
                </div>
                <div className="fr-check-line d3">
                  <CheckCircle2 size={14} color="#10B981" />
                  <span>Hybrid route matched Postgres sales_q4 + Page 4 vector</span>
                </div>
              </div>
            </div>
          )}

          {sceneIdx === 3 && (
            <div className="fr-s4">
              <div className="fr-answer-head">
                <span className="fr-ans-brand">
                  <Sparkles size={13} /> QueryBridge Answer
                </span>
                <span className="fr-ans-cite">
                  <span className="fr-loop-dot" />
                  Cited · Q4_Board_Deck.pdf p.4 + Live Postgres
                </span>
              </div>

              <p className="fr-ans-summary">
                North America margin led Q4 at <strong>+4.2% QoQ ($4.20M)</strong>, confirming
                board variance targets across all 3 operating hubs.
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
                <span className="fr-saved-toast">
                  <FolderOpen size={13} />
                  Saved to Output Folder
                </span>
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
                  key={`${sceneIdx}-${playing}`}
                  className={`fr-step-fill ${isActive && playing ? 'animating' : isActive ? 'paused' : ''}`}
                />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
