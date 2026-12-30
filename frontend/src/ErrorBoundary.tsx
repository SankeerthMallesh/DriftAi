import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallbackTitle?: string
}

interface State {
  hasError: boolean
  message: string
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Drift UI ErrorBoundary caught:', error, info)
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div
        role="alert"
        className="drift-error mx-auto my-8 flex max-w-lg flex-col items-center gap-4 rounded-2xl border border-bad/40 bg-bad-bg px-6 py-8 text-center"
      >
        <div className="grid size-11 place-items-center rounded-full border border-bad/30 bg-panel text-bad">
          <AlertTriangle size={20} aria-hidden />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-[16px] font-semibold text-ink">
            {this.props.fallbackTitle ?? 'This page could not be drawn'}
          </h2>
          <p className="text-[13px] text-soft">Part of it stopped working while it loaded. What you saved is safe. Try opening it again.</p>
        </div>
        <button
          type="button"
          onClick={this.handleRetry}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-cta px-4 text-[13px] font-medium text-cta-ink transition-opacity hover:opacity-90"
        >
          <RotateCcw size={14} aria-hidden /> Try again
        </button>
      </div>
    )
  }
}
