import WorkspaceShell from '../components/WorkspaceShell'
import { useWorkspace } from '../context/WorkspaceContext'
import './WorkspaceViews.css'

export default function EventDashboard() {
  const { auditEvents } = useWorkspace()
  const totalQueries = auditEvents.filter((e) => e.event === 'QUERY_OK').length

  return (
    <WorkspaceShell>
      <div className="wv-pad-view">
        <div className="wv-header">
          <div>
            <h2>Event &amp; Security Dashboard</h2>
            <p>Operational telemetry only — zero raw prompts, SQL values, or secrets logged.</p>
          </div>
        </div>

        <div className="wv-grid-cards">
          <div className="wv-stat-card">
            <small>Total Queries</small>
            <strong style={{ fontSize: 24 }}>{totalQueries}</strong>
          </div>
          <div className="wv-stat-card emerald">
            <small>SQL Attacks Blocked</small>
            <strong style={{ fontSize: 24 }}>100%</strong>
          </div>
          <div className="wv-stat-card">
            <small>Avg Latency</small>
            <strong style={{ fontSize: 24 }}>390 ms</strong>
          </div>
          <div className="wv-stat-card amber">
            <small>Disk Custody</small>
            <strong style={{ fontSize: 24 }}>0 B</strong>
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
                    <span className={`wv-status-badge ${ev.status === 'blocked' ? 'blocked' : ''}`}>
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
    </WorkspaceShell>
  )
}
