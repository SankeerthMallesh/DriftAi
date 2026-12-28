import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** Words that would be untrue in the demo, and one build setting. A line that isn't found stops the build. */
const SWAPS: Record<string, [string | RegExp, string][]> = {
  // Tailwind looks for class names in the build's root, which is this folder. The app's are in src.
  'src/index.css': [["@import 'tailwindcss'", `@import 'tailwindcss' source(".")`]],
  // Only the workspace chat is connected to Claude here, so every chat button on the homepage opens that one.
  'src/LandingPage.tsx': [['setMenu(false); setChatting(who) }', 'setMenu(false); void who; onStart() }']],
  'src/App.tsx': [['setOverviewVisited] = useState(!signedIn)', 'setOverviewVisited] = useState(true)'], ['onStart={() => go(null)}', "onStart={() => { go(null); setWorkspace('chat') }}"], ["useState<AppView>(signedIn ? (opening ?? deskAt(location.hash) ?? 'simulator') : 'landing')", "useState<AppView>(sessionStorage.getItem('drift-demo-in') ? 'simulator' : 'landing')"], ["useState<'dashboard' | 'chat'>('dashboard')", "useState<'dashboard' | 'chat'>('chat')"]],
  'src/chat/DriftChat.tsx': [
    ['useAuth().user?.name.trim()', "''"],
    [/What you send here \(messages.*?There is nothing to buy\./, 'This is a private demo. What you send here goes to Claude to be answered, through your own Claude account, and counts towards your Claude usage. Claude will ask you to allow it. On the real site, Drift’s own AI answers instead, so its answers will be different. If you use the microphone, your browser turns your voice into text, and may use its maker’s speech service (such as Google’s or Apple’s) to do it.'],
    ['voiceSeconds: status.voice?.maxSeconds ?? 0', 'voiceSeconds: 0'],
    [/Up to \{plural\(most\)\} a message\{balance \? [^}]*\{left\} left` : ''\}/, 'Demo answers come from Claude'],
    [', ${plural(deepModel.credits.advisor.hard)} each', ''],
    [', up to ${plural(mostFor(!!items[lastYou].photo) ?? 0)}', ''],
  ],
  'src/chat/CallScreen.tsx': [[/About \{perTurn\} credits.*?(?=<\/p>)/, 'Demo answers come from Claude'], ['const perTurn = answerCredits + 1', 'void [answerCredits, left]']],
  'src/chat/AboutDialog.tsx': [['Cloudflare’s AI', 'Claude']],
  'src/chat/ProjectDialog.tsx': [['Cloudflare’s AI', 'Claude']],
}
const words = (): Plugin => {
  const left = new Set(Object.keys(SWAPS))
  return {
    name: 'demo-words', enforce: 'pre',
    resolveId(source, from) { if (/^\.\.?\/recorder\.ts$/.test(source) && from?.includes('/src/chat/')) return join(import.meta.dirname, 'recorder.ts') },
    transform(code, id) {
      const file = Object.keys(SWAPS).find(f => id.split('?')[0].endsWith(`/${f}`))
      if (!file) return
      left.delete(file)
      for (const [from, to] of SWAPS[file]) {
        const next = code.replace(from, () => to)
        if (next === code) this.error(`Not found in ${file}: ${from}`)
        code = next
      }
      return { code, map: null }
    },
    buildEnd(e) { if (!e && left.size) this.error(`Never changed: ${[...left].join(', ')}`) },
  }
}

export default defineConfig({
  root: import.meta.dirname, base: './', publicDir: false,
  plugins: [words(), react(), tailwindcss()],
  define: { 'import.meta.env.VITE_DRIFT_INTELLIGENCE_ENABLED': '"false"', 'import.meta.env.VITE_DRIFT_FREE_CLOUD_ENABLED': '"false"', 'import.meta.env.VITE_GOOGLE_CLIENT_ID': '""' },
  build: { outDir: 'dist', emptyOutDir: true },
})
