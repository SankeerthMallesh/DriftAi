/** Which of the three desk pages an address opens. Connecting an app comes back to "#connections=connected:notion". */
export type DeskPage = 'dashboard' | 'skills' | 'connections'
export const deskAt = (hash: string) => (/^#(dashboard|skills|connections)(=|$)/.exec(hash)?.[1] ?? null) as DeskPage | null
/** The address to show once `view` is open, or null when it is already right. An old one would reopen the wrong page later. */
export const addressAfter = (hash: string, view: string) => { const at = deskAt(hash); return at === null || at === view ? null : deskAt('#' + view) ? '/#' + view : '/' }
