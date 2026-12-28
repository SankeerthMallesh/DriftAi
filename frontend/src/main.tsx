import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import WorkspaceEntry from './WorkspaceEntry'
import { AuthProvider, useAuth } from './auth.tsx'
import './index.css'
import './atelier.css'
import PublicTour from './PublicTour'
import ErrorBoundary from './ErrorBoundary'

function ScopedWorkspace() {
  const { user,restoring,restoreError,retrySession } = useAuth()
  if(restoring)return <main className="setup" role="status">Drift · Checking your session…</main>
  if (user?.provider !== 'google' || !user.verified) return <ErrorBoundary>{restoreError && restoreError !== 'Session expired. Sign in again.'&&<div className="session-warning" role="alert">{restoreError} <button onClick={retrySession}>Retry session</button></div>}<PublicTour/></ErrorBoundary>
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
import './theme.css'
