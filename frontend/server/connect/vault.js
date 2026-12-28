/**
 * Seals provider keys before they are stored, and the short-lived "connect in progress" cookie.
 * AES-256-GCM with a key held only as a server secret (DRIFT_CONNECT_KEY, 32 random bytes in base64).
 * `purpose` is bound into every seal, so one person's or one provider's record can't stand in for another's.
 */
const enc = new TextEncoder()
const to64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const from64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

export async function vault(env) {
  let raw
  try { raw = from64(String(env?.DRIFT_CONNECT_KEY ?? '').trim().replace(/=+$/, '')) } catch { return null }
  if (raw.length !== 32 || new Set(raw).size < 8) return null
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  return {
    async seal(value, purpose) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(purpose) }, key, enc.encode(JSON.stringify(value)))
      return `${to64(iv)}.${to64(new Uint8Array(data))}`
    },
    /** The sealed value, or null when it was changed, made for something else, or sealed with another key. */
    async open(sealed, purpose) {
      try {
        const [iv, data] = String(sealed).split('.')
        return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: from64(iv), additionalData: enc.encode(purpose) }, key, from64(data))))
      } catch { return null }
    },
  }
}
export const randomState = () => to64(crypto.getRandomValues(new Uint8Array(32)))
