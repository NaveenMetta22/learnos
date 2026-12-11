import { DEVLOG } from '../devlog.ts'
import { ROSTER } from '../roster.ts'

const WORD = { built: 'built', partly: 'partly built', planned: 'not built yet' } as const

export default function DevLog() {
  return (
    <div className="shell">
      <header className="top">
        <div className="brand">learnos · build log</div>
        <nav>
          <a href="#/">Back to the app</a>
        </nav>
      </header>
      <div className="log">
        <section className="panel" aria-labelledby="roster-h">
          <h2 id="roster-h">Agents and engines</h2>
          <p className="muted small">Agents are bounded workers that return structured results. Engines are plain code that keeps state and enforces the rules. The learner sees neither, only questions, answers and findings.</p>
          {(['agent', 'engine'] as const).map((k) => (
            <div key={k}>
              <h3 className="sub">{k === 'agent' ? 'Agents' : 'Engines'} ({ROSTER.filter((p) => p.kind === k && p.status === 'built').length} of {ROSTER.filter((p) => p.kind === k).length} built)</h3>
              <ul className="plain">
                {ROSTER.filter((p) => p.kind === k).map((p) => (
                  <li key={p.name} className="between"><span><b>{p.name}</b>. {p.job}.{p.where ? <span className="muted small"> {p.where}</span> : null}</span><span className="small">{WORD[p.status]}</span></li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        {DEVLOG.map((e, i) => (
          <section key={i} className="panel">
            <div className="muted small">
              {e.when} · {e.status}
            </div>
            <h2>{e.title}</h2>
            <ul>
              {e.notes.map((n, j) => (
                <li key={j}>{n}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
