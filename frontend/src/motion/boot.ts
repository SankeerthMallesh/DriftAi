import { calm } from './effects.ts'

/** Lifts the loading screen from index.html as soon as the page is ready. It never holds the page back. */
export function leaveBoot() {
  const html = document.documentElement, boot = document.getElementById('boot')
  if (!boot) return html.removeAttribute('data-boot')
  html.removeAttribute('data-boot')
  boot.dataset.leaving = ''
  setTimeout(() => boot.remove(), calm() ? 0 : 320)
}
