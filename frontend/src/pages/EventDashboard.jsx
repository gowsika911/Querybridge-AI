import { Activity, Clock, Database, ShieldCheck } from 'lucide-react'
import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './WorkspaceViews.css'

export default function EventDashboard() {
  const { auditEvents } = useWorkspace()
  const totalQueries = auditEvents.filter((e) => e.event === 'QUERY_OK').length

  return (
    <WorkspaceShell>
      <div className="wv-pad-view">
        <div className="wv-inner">
          <div className="wv-header">
            <div>
              <h2>Security &amp; Activity Logs</h2>
              <p>Operational telemetry only — no raw prompts, query results, or secrets stored.</p>
            </div>
            <span className="wv-verified-pill">
              <ShieldCheck size={14} />
              <span>Read-Only Guard Active</span>
            </span>
          </div>

          <div className="wv-grid-metrics">
            <div className="wv-metric-card">
              <div className="wv-metric-top">
                <span>Total Queries</span>
                <Activity size={14} color="#6929c4" />
              </div>
              <strong>{totalQueries}</strong>
            </div>

            <div className="wv-metric-card">
              <div className="wv-metric-top">
                <span>Unsafe SQL Blocked</span>
                <ShieldCheck size={14} color="var(--qb-emerald)" />
              </div>
              <strong className="emerald">100%</strong>
            </div>

            <div className="wv-metric-card">
              <div className="wv-metric-top">
                <span>Avg Response Time</span>
                <Clock size={14} color="#6929c4" />
              </div>
              <strong>390 ms</strong>
            </div>

            <div className="wv-metric-card">
              <div className="wv-metric-top">
                <span>Credential Disk Footprint</span>
                <Database size={14} color="var(--qb-emerald)" />
              </div>
              <strong>0 B</strong>
            </div>
          </div>

          <div className="wv-tbl-wrap">
            <table className="wv-tbl">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Route</th>
                  <th>Scope</th>
                  <th>Status</th>
                  <th>Latency</th>
                </tr>
              </thead>
              <tbody>
                {auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td>{ev.time}</td>
                    <td>
                      <strong>{ev.event}</strong>
                    </td>
                    <td>{ev.route}</td>
                    <td>{ev.scope}</td>
                    <td>
                      <span
                        className={`wv-status-badge ${ev.status === 'blocked' ? 'blocked' : ''}`}
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td>{ev.latency}</td>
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
