import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
}

/**
 * Contains CAD rendering failures (kernel/SDK/Pyodide errors) so they never
 * blank the surrounding scene — the splat world keeps rendering without the
 * CAD objects.
 */
export class CadErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: unknown) {
    console.warn('CAD rendering failed; skipping CAD objects.', error)
  }

  render() {
    return this.state.hasError ? (this.props.fallback ?? null) : this.props.children
  }
}
