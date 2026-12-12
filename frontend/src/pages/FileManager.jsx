import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, FileText, FolderOpen, Upload } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './WorkspaceViews.css'

export default function FileManager() {
  const navigate = useNavigate()
  const fileRef = useRef(null)
  const { artifacts, documents, connected, hasSupabase, setSupabaseGateOpen, uploadFile, openThread } =
    useWorkspace()
  const [scope, setScope] = useState('confidential')

  function handleSelectUpload() {
    if (!hasSupabase) {
      setSupabaseGateOpen(true)
      return
    }
    fileRef.current?.click()
  }

  async function handleUpload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    await uploadFile(file, scope)
  }

  return (
    <WorkspaceShell>
      <div className="wv-pad-view">
        <div className="wv-inner">
          <input
            ref={fileRef}
            type="file"
            style={{ display: 'none' }}
            accept=".pdf,.docx,.xlsx,.csv,.jpg,.jpeg,.png"
            onChange={handleUpload}
          />

          <div className="wv-header">
            <div>
              <h2>Files &amp; Output Folders</h2>
              <p>Saved chat reports and uploaded documents indexed privately in your workspace.</p>
            </div>

            <div className="wv-scope-toggle" role="group" aria-label="Storage Scope">
              <button
                type="button"
                className={scope === 'confidential' ? 'active' : ''}
                onClick={() => setScope('confidential')}
              >
                Private Supabase
              </button>
              <button
                type="button"
                className={scope === 'general' ? 'active' : ''}
                onClick={() => setScope('general')}
              >
                Workspace General
              </button>
            </div>
          </div>

          <div className="wv-upload-box">
            <div className="wv-upload-left">
              <span className="wv-upload-ico">
                <Upload size={17} />
              </span>
              <div>
                <h3>Upload PDFs, Scanned Docs, Word, or Spreadsheets</h3>
                <p>
                  {connected && !hasSupabase
                    ? 'You connected a Data DB only. Create & connect an empty Supabase to store uploaded files.'
                    : 'Supports PDF, DOCX, XLSX, CSV, and images — stored inside your private Supabase.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="wv-primary-btn"
              onClick={handleSelectUpload}
            >
              <Upload size={14} />
              <span>{hasSupabase ? 'Upload Files' : 'Connect Empty Supabase'}</span>
            </button>
          </div>

          <div className="wv-sec-head">
            <FolderOpen size={15} color="#6929c4" />
            <h3 className="wv-sec-title">Saved Output Folders</h3>
          </div>
          <div className="wv-grid-cards">
            {artifacts.map((art) => (
              <div key={art.id} className="wv-card">
                <span className="wv-card-tag">{art.tag}</span>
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
                  <span>Open Thread</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            ))}
          </div>

          <div className="wv-sec-head">
            <FileText size={15} color="#6929c4" />
            <h3 className="wv-sec-title">Indexed Knowledge Files</h3>
          </div>
          <div className="wv-tbl-wrap">
            <table className="wv-tbl">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Storage Scope</th>
                  <th>Processing</th>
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
      </div>
    </WorkspaceShell>
  )
}
