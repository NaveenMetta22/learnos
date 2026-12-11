import { Component, type ReactNode } from 'react'
import { appVersion, friendly, getCrashView, reportText } from '../crash.ts'

type S = { err: unknown; failed: boolean; copied: boolean }
export default class ErrorBoundary extends Component<{ children: ReactNode }, S> {
  state: S = { err: null, failed: false, copied: false }
  private retried = false
  static getDerivedStateFromError(e: unknown): Partial<S> {
    return { err: e ?? new Error('Unknown error'), copied: false }
  }
  componentDidCatch(e: unknown) {
    console.error('learnos crash:', e) // full detail stays in the console
    if (this.retried) this.setState({ failed: true }) // Try again threw straight away: stop offering it
  }
  tryAgain = () => {
    this.retried = true
    this.setState({ err: null, failed: false })
    setTimeout(() => { this.retried = false }, 1000)
  }
  copy = async () => {
    const t = reportText(this.state.err, getCrashView(), navigator.userAgent, appVersion())
    try { await navigator.clipboard.writeText(t); this.setState({ copied: true }) } catch { /* clipboard blocked: nothing else to do */ }
  }
  render() {
    if (this.state.err == null) return this.props.children
    const { failed, copied, err } = this.state
    return (
      <div className="shell">
        <div className="card narrow">
          <h2>Something went wrong on this screen</h2>
          <p className="muted small">{friendly(err)}</p>
          <div className="row">
            {!failed && <button className="primary" onClick={this.tryAgain}>Try again</button>}
            <button className={failed ? 'primary' : ''} onClick={() => { location.href = '/' }}>Go to my courses</button>
            <button onClick={() => location.reload()}>Reload the app</button>
          </div>
          <p className="small"><button className="link" onClick={this.copy}>Copy details for a bug report</button>{copied && <span className="muted small" role="status"> Copied.</span>}</p>
        </div>
      </div>
    )
  }
}
