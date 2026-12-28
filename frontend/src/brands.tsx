import { useState } from 'react'
import { Check, Share2 } from 'lucide-react'
import { TIKTOK } from './smallMarks'

const X = <path fill="currentColor" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>
const Instagram = <g fill="none" stroke="currentColor" strokeWidth="2.16"><rect x="1.08" y="1.08" width="21.84" height="21.84" rx="5.95"/><circle cx="12" cy="12" r="5.08"/><circle cx="18.406" cy="5.594" r="1.44" fill="currentColor" stroke="none"/></g>
const TikTok = <path fill="currentColor" d={TIKTOK}/>

/** Drift's own accounts. An icon appears only once its full https address is filled in, so none can lead to a stranger's page. */
const SOCIALS = [
  { name: 'X', url: 'https://x.com/driftaint', mark: X },
  { name: 'Instagram', url: 'https://www.instagram.com/driftai.studio', mark: Instagram },
  { name: 'TikTok', url: 'https://www.tiktok.com/@driftai.studio', mark: TikTok },
]

export function Socials() {
  const live = SOCIALS.filter(s => s.url.startsWith('https://'))
  return live.length ? <ul className="home-social" aria-label="Drift on social media">
    {live.map(s => <li key={s.name}><a href={s.url} target="_blank" rel="noreferrer me" aria-label={`Drift on ${s.name}, opens in a new tab`}><svg viewBox="0 0 24 24" aria-hidden="true">{s.mark}</svg></a></li>)}
  </ul> : null
}

export function ShareDrift() {
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const url = location.origin + '/'
    try {
      if (navigator.share) return await navigator.share({ title: 'Drift', url })
      await navigator.clipboard.writeText(url)
      setCopied(true); setTimeout(() => setCopied(false), 2200)
    } catch { /* The visitor closed the share sheet, or the browser blocked copying. */ }
  }
  return <button type="button" className="home-share" onClick={share}>{copied ? <Check size={15} aria-hidden/> : <Share2 size={15} aria-hidden/>}<span aria-live="polite">{copied ? 'Link copied' : 'Share'}</span></button>
}
