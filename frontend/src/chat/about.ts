/** What the person wants Drift to know in every chat. Kept in this browser, for this account. */
export const MAX_ME = 800
const key = (scope: string) => `drift-chat-about:${scope}`
export const readMe = (scope: string) => { try { return (localStorage.getItem(key(scope)) ?? '').slice(0, MAX_ME) } catch { return '' } }
/** False when the browser won't keep it. */
export const saveMe = (scope: string, text: string) => { try { if (text.trim()) localStorage.setItem(key(scope), text.trim()); else localStorage.removeItem(key(scope)); return true } catch { return false } }
