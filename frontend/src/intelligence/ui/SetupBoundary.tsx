import { Component, type ReactNode } from 'react'

/** Keep the studio, its conversation and the manual form mounted if optional setup fails. */
export default class SetupBoundary extends Component<{children: ReactNode; retry: () => void}> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }

  render() {
    if (!this.state.failed) return this.props.children
    return <div className="setup-recovery">
      <p role="alert">AI setup could not open. Your work is still here. You can keep editing by hand.</p>
      <button autoFocus type="button" onClick={this.props.retry}>Retry setup</button>
    </div>
  }
}
