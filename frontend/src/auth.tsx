import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type AuthProviderKind = 'google' | 'email-local' | 'guest'

export interface AuthUser {
  sub: string
  name: string
  email: string
  picture?: string
  provider: AuthProviderKind
  /** True only when the Google ID token was verified by the backend API. */
  verified: boolean
  /** Raw Google Identity Services ID token (JWT), stored only for Google sign-ins. */
  credential?: string
  signedInAt: number
}

export interface GoogleCredentialResponse {
  credential: string
  select_by?: string
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string
    callback: (response: GoogleCredentialResponse) => void
    auto_select?: boolean
    cancel_on_tap_outside?: boolean
    context?: 'signin' | 'signup' | 'use'
  }) => void
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black'
      size?: 'large' | 'medium' | 'small'
      type?: 'standard' | 'icon'
      shape?: 'rectangular' | 'pill' | 'circle' | 'square'
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
      logo_alignment?: 'left' | 'center'
      width?: number | string
    },
  ) => void
  prompt: () => void
  disableAutoSelect: () => void
  cancel: () => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId
      }
    }
  }
}

export const AUTH_STORAGE_KEY = 'drift-auth-user'
export const GOOGLE_CLIENT_ID = ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '').trim()
export const isGoogleConfigured = GOOGLE_CLIENT_ID.length > 0

interface JwtPayload {
  sub?: string
  name?: string
  given_name?: string
  email?: string
  picture?: string
  exp?: number
}

/** Safely decodes a Google ID token JWT payload with proper UTF-8 handling. */
export function decodeJwtPayload(token: string): JwtPayload | null {
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    const parsed = JSON.parse(json) as JwtPayload
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function writeStoredAuthUser(user: AuthUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(AUTH_STORAGE_KEY)
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ ...user, credential: undefined }))
    }
  } catch {
    /* private browsing */
  }
}

function deriveNameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? 'Founder'
  const cleaned = local.replace(/[._+-]+/g, ' ').trim()
  if (!cleaned) return 'Founder'
  return cleaned
    .split(/\s+/)
    .slice(0, 2)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function waitForGsi(timeoutMs = 8000): Promise<GoogleAccountsId | null> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  return new Promise(resolve => {
    const start = Date.now()
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.id) {
        window.clearInterval(timer)
        resolve(window.google.accounts.id)
      } else if (Date.now() - start >= timeoutMs) {
        window.clearInterval(timer)
        resolve(null)
      }
    }, 100)
  })
}

async function verifyCredentialWithBackend(credential: string): Promise<{ verified: boolean; user?: { id: string; email: string; name: string; picture?: string } }> {
  try {
    const res = await fetch('/api/auth-session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential }),
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return { verified: false }
    const data = (await res.json()) as { verified?: boolean; user?: { id: string; email: string; name: string; picture?: string } }
    return { verified: data.verified === true, user: data.user }
  } catch {
    return { verified: false }
  }
}

interface AuthContextValue {
  restoring: boolean
  /** The server is still closing the session after Sign out. */
  leaving: boolean
  restoreError: string
  retrySession: ()=>void
  user: AuthUser | null
  googleConfigured: boolean
  verifying: boolean
  googleReady: boolean
  signInWithGoogleCredential: (credential: string) => Promise<AuthUser | null>
  signOut: () => void
  renderGoogleButton: (element: HTMLElement | null, options?: { theme?: 'outline' | 'filled_black'; width?: number }) => void
  googleError: string | null
  clearGoogleError: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [restoring,setRestoring]=useState(true)
  const [leaving,setLeaving]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const [restoreError,setRestoreError]=useState('')
  const retrySession=useCallback(()=>{setRestoring(true);setAttempt(n=>n+1)},[])
  const [user, setUser] = useState<AuthUser | null>(null)
  const [verifying,setVerifying]=useState(false)
  const [googleReady, setGoogleReady] = useState(false)
  const [googleError, setGoogleError] = useState<string | null>(null)

  const persistUser = useCallback((next: AuthUser | null) => {
    writeStoredAuthUser(next)
    setUser(next)
  }, [])

  const signInWithGoogleCredential = useCallback(
    async (credential: string): Promise<AuthUser | null> => {
      setGoogleError(null)
      const payload = decodeJwtPayload(credential)
      if (!payload?.sub) {
        setGoogleError('Google returned an unreadable credential. Please try again.')
        return null
      }

      // Construct a candidate profile; do not sign in until verified.
      const initialUser: AuthUser = {
        sub: payload.sub,
        name: payload.name || payload.given_name || (payload.email ? deriveNameFromEmail(payload.email) : 'Google User'),
        email: payload.email || '',
        picture: payload.picture,
        provider: 'google',
        verified: false,
        signedInAt: Date.now(),
      }

      // Require backend verification before accepting Google sign-in.
      setVerifying(true)
      const check = await verifyCredentialWithBackend(credential)
      setVerifying(false)
      if (check.verified && check.user?.id === payload.sub) {
        const verifiedUser: AuthUser = {
          ...initialUser,
          sub: check.user?.id || initialUser.sub,
          email: check.user?.email || initialUser.email,
          name: check.user?.name || initialUser.name,
          picture: check.user?.picture || initialUser.picture,
          verified: true,
        }
        persistUser(verifiedUser)
        return verifiedUser
      }
      setGoogleError('Google sign-in could not be verified. Please try again.')
      return null
    },
    [persistUser],
  )

  const signOut = useCallback(() => {
    persistUser(null)
    setLeaving(true)
    void fetch('/api/auth-session',{method:'DELETE',signal:AbortSignal.timeout(12000)})
      .then(res=>{if(!res.ok)throw Error();setRestoreError('')})
      .catch(()=>setRestoreError('Sign-out unconfirmed. Reloading could reopen your session.'))
      .finally(()=>setLeaving(false))
    try {
      window.google?.accounts?.id?.disableAutoSelect()
    } catch {
      /* ignore if GSI not initialized */
    }
  }, [persistUser])

  useEffect(() => {
    let active = true

    const stop=new AbortController()
    const timer=window.setTimeout(()=>stop.abort(),12000)
    setRestoreError('')
    void fetch('/api/auth-session', { cache: 'no-store',signal:stop.signal }).then(async res => {
      if(res.status===401){
        if(active){writeStoredAuthUser(null);setRestoreError('Session expired. Sign in again.')}
        return
      }
      if (!res.ok) throw Error()
      const data = await res.json()
      if(!active)return
      if(data.verified===false){writeStoredAuthUser(null);return}
      if(data.verified!==true||!data.user?.id)throw Error()
      setUser(current => {
        if (current) return current
        const restored: AuthUser = { sub: data.user.id, name: data.user.name || 'Google User', email: data.user.email || '', picture: data.user.picture, provider: 'google', verified: true, signedInAt: Date.now() }
        writeStoredAuthUser(restored)
        return restored
      })
    }).catch(()=>{if(active)setRestoreError('Could not check your session. Your workspace is locked.')})
      .finally(()=>{clearTimeout(timer);if(active)setRestoring(false)})
    return ()=>{active=false;stop.abort();clearTimeout(timer)}
  }, [attempt])

  useEffect(()=>{
    function expired(){persistUser(null);setRestoreError('Session expired. Sign in again.')}
    window.addEventListener('drift-expired',expired)
    return ()=>window.removeEventListener('drift-expired',expired)
  },[persistUser])

  useEffect(() => {
    if (!isGoogleConfigured) return
    let active = true
    const src='https://accounts.google.com/gsi/client'
    if(!window.google?.accounts?.id && !Array.from(document.scripts).some(s=>s.src===src)){
      const script=document.createElement('script')
      script.src=src
      script.async=true
      document.head.appendChild(script)
    }
    void waitForGsi().then(gsi => {
      if (!active) return
      if (!gsi) { setGoogleError('Google sign-in could not load. Check your connection and reload the page.'); return }
      try {
        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: response => {
            if (response?.credential) {
              void signInWithGoogleCredential(response.credential)
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          context: 'signin',
        })
        setGoogleReady(true)
      } catch (err) {
        console.warn('Google Identity Services init failed:', err)
        setGoogleError('Could not initialize Google Sign-In. Please reload or contact the workspace owner.')
      }
    })
    return () => {
      active = false
    }
  }, [signInWithGoogleCredential])

  const renderGoogleButton = useCallback(
    (element: HTMLElement | null, options?: { theme?: 'outline' | 'filled_black'; width?: number }) => {
      if (!element || !isGoogleConfigured || !googleReady || !window.google?.accounts?.id) return
      try {
        element.innerHTML = ''
        window.google.accounts.id.renderButton(element, {
          theme: options?.theme ?? 'outline',
          size: 'medium',
          type: 'standard',
          shape: 'rectangular',
          text: 'continue_with',
          logo_alignment: 'center',
          width: options?.width ?? 360,
        })
      } catch (err) {
        setGoogleReady(false);setGoogleError('Could not display Google sign-in. Reload to try again.')
      }
    },
    [googleReady],
  )

  const clearGoogleError = useCallback(() => setGoogleError(null), [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,restoring,leaving,retrySession,restoreError,verifying,
      googleConfigured: isGoogleConfigured,
      googleReady,
      signInWithGoogleCredential,
      signOut,
      renderGoogleButton,
      googleError,
      clearGoogleError,
    }),
    [user, verifying,restoring,leaving,restoreError,retrySession, googleReady, signInWithGoogleCredential, signOut, renderGoogleButton, googleError, clearGoogleError],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

export function userInitials(user: AuthUser): string {
  const source = user.name.trim() || user.email.trim() || 'D'
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

export function UserAvatar({ user, size = 24 }: { user: AuthUser; size?: number }) {
  const [imgFailed, setImgFailed] = useState(false)
  if (user.picture && !imgFailed) {
    return (
      <img
        src={user.picture}
        alt={user.name}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="shrink-0 rounded-full border border-line object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-full border border-rail bg-surface-2 font-mono text-[11px] font-medium text-ink"
      style={{ width: size, height: size }}
    >
      {userInitials(user)}
    </span>
  )
}
