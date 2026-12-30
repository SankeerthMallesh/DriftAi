/** The Plans page is left out of a build unless it is asked for. See docs/PAYMENTS.md */
export const PLANS_ON = import.meta.env?.VITE_DRIFT_PLANS === 'true'
/** Which desk page an address opens. Connecting an app comes back to "#connections=connected:notion". */
export type DeskPage = 'dashboard' | 'skills' | 'connections' | 'plans'
export const deskAt = (hash: string) => ((PLANS_ON ? /^#(dashboard|skills|connections|plans)(=|$)/ : /^#(dashboard|skills|connections)(=|$)/).exec(hash)?.[1] ?? null) as DeskPage | null
/** The address to show once `view` is open, or null when it is already right. An old one would reopen the wrong page later. */
export const addressAfter = (hash: string, view: string) => { const at = deskAt(hash); return at === null || at === view ? null : deskAt('#' + view) ? '/#' + view : '/' }
