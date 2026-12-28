/** The business profile. Kept in this browser only, one per signed-in person. Nothing here is sent anywhere. */
export interface Profile { business: string; about: string; place: string; hours: string; email: string; phone: string; website: string }
export const NO_PROFILE: Profile = { business: '', about: '', place: '', hours: '', email: '', phone: '', website: '' }
export const PROFILE_FIELDS: { key: keyof Profile; label: string; hint: string; max: number; type?: string; auto?: string }[] = [
  { key: 'business', label: 'Business name', hint: 'Willow Street Bakery', max: 80, auto: 'organization' },
  { key: 'about', label: 'What you do', hint: 'Fresh sourdough and cakes, baked every morning', max: 400 },
  { key: 'place', label: 'City or area', hint: 'Portland, Oregon', max: 80, auto: 'address-level2' },
  { key: 'hours', label: 'Opening hours', hint: 'Tue to Sun, 7am to 3pm', max: 80 },
  { key: 'email', label: 'Business email', hint: 'hello@yourbusiness.com', max: 120, type: 'email', auto: 'email' },
  { key: 'phone', label: 'Phone', hint: 'Optional', max: 40, type: 'tel', auto: 'tel' },
  { key: 'website', label: 'Website', hint: 'https://', max: 200, type: 'url', auto: 'url' },
]
const keyFor = (scope: string) => 'drift-profile:' + scope
export function readProfile(scope: string): Profile {
  try {
    const old = JSON.parse(localStorage.getItem(keyFor(scope)) ?? 'null')
    return Object.fromEntries(PROFILE_FIELDS.map(({ key, max }) => [key, typeof old?.[key] === 'string' ? old[key].slice(0, max) : ''])) as unknown as Profile
  } catch { return NO_PROFILE }
}
export function saveProfile(scope: string, p: Profile): boolean {
  try { if (Object.values(p).some(Boolean)) localStorage.setItem(keyFor(scope), JSON.stringify(p)); else localStorage.removeItem(keyFor(scope)); return true } catch { return false }
}

/** Cuts at a word, so a short bio never ends mid-word. */
export function fit(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max + 1), at = cut.lastIndexOf(' ')
  return cut.slice(0, at > max * 0.6 ? at : max).replace(/[\s,;:.]+$/, '')
}
export const handleFor = (name: string, max: number) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '').slice(0, max)

export interface Account { id: string; name: string; url: string; does: string; make: (p: Profile) => [string, string][] }
/** Accounts a person opens themselves on the service's own page. Drift fills nothing in there and signs up for nothing. */
export const ACCOUNTS: Account[] = [
  { id: 'google', name: 'Google Business Profile', url: 'https://business.google.com/', does: 'Shows you on Google Search and Maps.', make: p => [['Business name', p.business], ['Description', fit([p.about, p.place && `Based in ${p.place}.`].filter(Boolean).join(p.about && !/[.!?]$/.test(p.about) ? '. ' : ' '), 750)], ['Hours', p.hours], ['Phone', p.phone], ['Website', p.website]] },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/accounts/emailsignup/', does: 'Photos and short videos.', make: p => [['Username idea', handleFor(p.business, 30)], ['Name', fit(p.business, 30)], ['Bio', fit([p.about, p.place, p.hours].filter(Boolean).join(' | '), 150)], ['Email', p.email]] },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/signup', does: 'Short videos.', make: p => [['Username idea', handleFor(p.business, 24)], ['Name', fit(p.business, 30)], ['Bio', fit(p.about, 80)], ['Email', p.email]] },
  { id: 'x', name: 'X', url: 'https://x.com/i/flow/signup', does: 'Short updates.', make: p => [['Username idea', handleFor(p.business, 15)], ['Name', fit(p.business, 50)], ['Bio', fit([p.about, p.place].filter(Boolean).join(' | '), 160)], ['Email', p.email]] },
]
