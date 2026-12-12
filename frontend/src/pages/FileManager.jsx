import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Upload } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './WorkspaceViews.css'

export default function FileManager() {
  const navigate = useNavigate()
  const fileRef = useRef(null)
  const { artifacts, documents, uploadFile, openThread } = useWorkspace()
  const [scope, setScope] = useState('confidential')

  async function handleUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    await uploadFile(file, scope)
  }

  return (
    <WorkspaceShell>
      <div className="wv-pad-view">
        <input
          ref={fileRef}
          type="file"
          style={{ display: 'none' }}
          accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png"
          onChange={handleUpload}
        />

        <div className="wv-header">
          <div>
            <h2>Output Folders &amp; Files</h2>
            <p>Saved Q&amp;A summaries and indexed documents synced via Tenant RLS &amp; Supabase BYOS.</p>
          </div>

          <div className="wv-scope-toggle" role="group" aria-label="Storage Scope">
            <button
              type="button"
              className={scope === 'confidential' ? 'active' : ''}
              onClick={() => setScope('confidential')}
            >
              Confidential (Supabase BYOS)
            </button>
            <button
              type="button"
              className={scope === 'general' ? 'active' : ''}
              onClick={() => setScope('general')}
            >
              General (App DB · RLS)
            </button>
          </div>
        </div>

        <div className="wv-upload-box">
          <div>
            <h3>Upload PDFs, Photo-PDFs, Word Docs, or Excel/CSV</h3>
            <p>
              Auto-triggers RapidOCR (200 DPI) on scanned PDFs · FastEmbed 384-dim · Staging &amp;
              Swap for Excel
            </p>
          </div>
          <button
            type="button"
            className="wv-primary-btn"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={15} />
            <span>Select Files to Index</span>
          </button>
        </div>

        <h3 className="wv-sec-title">Saved Output Folders (qb_user_artifacts)</h3>
        <div className="wv-grid-cards">
          {artifacts.map((art, idx) => (
            <div
              key={art.id}
              className={`wv-stat-card ${idx % 3 === 1 ? 'amber' : idx % 3 === 2 ? 'emerald' : ''}`}
            >
              <small>{art.tag}</small>
              <strong>{art.name}</strong>
              <p>{art.note}</p>
              <button
                type="button"
                className="wv-link-btn"
                onClick={() => {
                  openThread(art.threadId)
                  navigate('/chat')
                }}
              >
                Open Thread <ArrowRight size={12} style={{ display: 'inline' }} />
              </button>
            </div>
          ))}
        </div>

        <h3 className="wv-sec-title">Indexed Knowledge Files (qb_documents)</h3>
        <div className="wv-tbl-wrap">
          <table className="wv-tbl">
            <thead>
              <tr>
                <th>Filename</th>
                <th>Storage Scope</th>
                <th>Pipeline</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((doc) => (
                <tr key={doc.name}>
                  <td>
                    <strong>{doc.name}</strong>
                  </td>
                  <td>{doc.scope}</td>
                  <td>{doc.parser}</td>
                  <td>
                    <span className="wv-status-badge">{doc.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </WorkspaceShell>
  )
}
