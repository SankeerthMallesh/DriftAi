import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import WorkspaceEntry from './WorkspaceEntry'
import { AuthProvider, useAuth } from './auth.tsx'
import './index.css'
import './atelier.css'
import PublicTour from './PublicTour'
import ErrorBoundary from './ErrorBoundary'
import { leaveBoot } from './motion/boot'

function ScopedWorkspace() {
  const { user,restoring,leaving,restoreError,retrySession } = useAuth()
  if(leaving)return <main className="setup" role="status">Signing you out…</main>
  // Render the public site while session verification runs; keep the workspace gated.
  if (restoring || user?.provider !== 'google' || !user.verified) return <ErrorBoundary>{import.meta.env.VITE_OFFLINE_MODE !== 'true' && restoreError && restoreError !== 'Session expired. Sign in again.'&&<div className="session-warning" role="alert">{restoreError} <button onClick={retrySession}>Retry session</button></div>}<PublicTour/></ErrorBoundary>
  const scope = 'google:' + user.sub
  return <WorkspaceEntry key={scope} scope={scope} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <ScopedWorkspace />
    </AuthProvider>
  </StrictMode>,
)

import './horizon.css'
import './focus.css'

requestAnimationFrame(leaveBoot)
import './theme.css'
