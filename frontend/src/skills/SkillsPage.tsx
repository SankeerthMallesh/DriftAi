import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Download, FileUp, Globe, MessageCircle, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { AppView } from '../types'
import { choose, clean, fromFile, LIBRARY, MAX_ABOUT, MAX_MINE, MAX_NAME, MAX_TEXT, toFile, type Place, type Skill } from './library.ts'
import { saveSkills, switchedOn } from './store.ts'
import { useSkills } from './useSkills.ts'
import './skills.css'

const PLACE = { site: ['Website builder', Globe], chat: ['Business chat', MessageCircle] } as const
const fresh = { name: '', about: '', text: '', cues: '', places: ['site', 'chat'] as Place[] }
const FULL = 'This browser would not save that. Free up some space and try again.'

function Editor({ start, onSave, onClose }: { start?: Skill; onSave: (s: Skill) => boolean; onClose: () => void }) {
  const [f, setF] = useState(start ? { ...start, cues: start.cues.join(', ') } : fresh), [wrong, setWrong] = useState('')
  const flip = (p: Place) => setF({ ...f, places: f.places.includes(p) ? f.places.filter(x => x !== p) : [...f.places, p] })
  return <form className="sk-form" onSubmit={e => { e.preventDefault()
    if (!f.name.trim()) return setWrong('Give it a name.'); if (!f.text.trim()) return setWrong('Write what the AI should do.'); if (!f.places.length) return setWrong('Choose at least one place to use it.')
    const s = clean({ ...f, id: start?.id, cues: f.cues.split(',') }); if (s) setWrong(onSave(s) ? '' : FULL) }}>
    <button type="button" className="sk-back" onClick={onClose}><ArrowLeft size={16} aria-hidden/>Back</button>
    <h2>{start ? 'Edit skill' : 'New skill'}</h2>
    <label>Name<input autoFocus value={f.name} maxLength={MAX_NAME} placeholder="Our tone of voice" onChange={e => setF({ ...f, name: e.target.value })}/></label>
    <label>What it improves<input value={f.about} maxLength={MAX_ABOUT} placeholder="Friendly, a little dry, never pushy" onChange={e => setF({ ...f, about: e.target.value })}/></label>
    <label>Instructions<textarea rows={9} value={f.text} maxLength={MAX_TEXT} placeholder={'Write to one person, as “you”.\nNever use exclamation marks.\nMention that we close on Mondays only if I gave the opening times.'} onChange={e => setF({ ...f, text: e.target.value })}/><small>{f.text.length.toLocaleString('en-US')} of {MAX_TEXT.toLocaleString('en-US')} characters. Don’t put passwords or customer details here.</small></label>
    <label>Use it when I mention<input value={f.cues} placeholder="menu, opening times" onChange={e => setF({ ...f, cues: e.target.value })}/><small>Separate words with commas. Leave empty to use it every time.</small></label>
    <fieldset><legend>Where</legend>{(['site', 'chat'] as const).map(p => <label key={p}><input type="checkbox" checked={f.places.includes(p)} onChange={() => flip(p)}/>{PLACE[p][0]}</label>)}</fieldset>
    {wrong && <p className="sk-wrong" role="alert">{wrong}</p>}
    <button type="submit" className="wd-main">Save skill</button>
  </form>
}

/** The library on the left, one skill on the right. A skill is text the AI gets with a request. */
export default function SkillsPage({ onNavigate }: { onNavigate: (v: AppView) => void }) {
  const { scope, saved } = useSkills(), all = useMemo(() => [...saved.mine, ...LIBRARY], [saved])
  const [id, setId] = useState(LIBRARY[0].id), [find, setFind] = useState(''), [edit, setEdit] = useState<'new' | 'this' | null>(null), [note, setNote] = useState(''), [sure, setSure] = useState(false), [tryIt, setTryIt] = useState(''), [opened, setOpened] = useState(false)
  const file = useRef<HTMLInputElement>(null), skill = all.find(s => s.id === id) ?? all[0], on = switchedOn(saved)
  const open = (s: Skill) => { setId(s.id); setEdit(null); setSure(false); setNote(''); setOpened(true) }
  const flip = (s: Skill) => { const now = saved.on.includes(s.id); setNote(saveSkills(scope, x => ({ ...x, on: now ? x.on.filter(i => i !== s.id) : [...x.on, s.id] })) ? '' : FULL) }
  const keep = (s: Skill, isNew: boolean) => { if (isNew && saved.mine.length >= MAX_MINE) return false; const ok = saveSkills(scope, x => ({ mine: isNew ? [s, ...x.mine] : x.mine.map(m => m.id === s.id ? s : m), on: isNew ? [...x.on, s.id] : x.on })); if (ok) { setId(s.id); setEdit(null); setNote(isNew ? 'Saved and switched on.' : 'Saved.') } return ok }
  const load = async (f?: File) => { if (!f) return; if (f.size > 60_000) return setNote('That file is too big for a skill.'); const r = fromFile(await f.text()); if ('error' in r) return setNote(r.error); if (keep(r.skill, true)) { setOpened(true); setNote(r.cut ? `Added. Only the first ${MAX_TEXT.toLocaleString('en-US')} characters fit, so read it through.` : 'Added and switched on. Read it through before you use it.') } else setNote(FULL) }
  const save = (s: Skill) => { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([toFile(s)], { type: 'text/markdown' })); a.href = url; a.download = `${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill'}.SKILL.md`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
  const shown = all.filter(s => (s.name + ' ' + s.about).toLowerCase().includes(find.trim().toLowerCase())), used = tryIt.trim() ? choose(on, skill.places.includes('site') ? 'site' : 'chat', tryIt) : []
  const row = (s: Skill) => <li key={s.id}><button type="button" className="sk-pick" aria-current={s.id === skill.id && !edit ? 'true' : undefined} onClick={() => open(s)}><strong>{s.name}</strong><span>{s.about || 'Your own instructions'}</span></button>
    <button type="button" role="switch" className="sk-switch" aria-checked={saved.on.includes(s.id)} aria-label={s.name} onClick={() => flip(s)}><i/></button></li>
  return <div className="sk" data-opened={opened || edit !== null || undefined}>
    <aside className="wd-card sk-list">
      <div className="wd-head"><h1 tabIndex={-1}>Skills</h1><div className="sk-tools"><button type="button" className="wd-round" aria-label="Add a skill file" title="Add a skill file" onClick={() => file.current?.click()}><FileUp size={17} aria-hidden/></button><button type="button" className="wd-round" aria-label="Write a skill" title="Write a skill" onClick={() => { setEdit('new'); setNote('') }}><Plus size={18} aria-hidden/></button></div></div>
      <p>Instructions that help Drift’s AI do a job your way. {on.length ? `${on.length} on.` : 'None are on yet.'}</p>
      <label className="sk-find"><Search size={16} aria-hidden/><input type="search" value={find} aria-label="Find a skill" placeholder="Find a skill" onChange={e => setFind(e.target.value)}/></label>
      <input ref={file} type="file" accept=".md,text/markdown,text/plain" className="sr-only" tabIndex={-1} aria-label="Add a skill file" onChange={e => { void load(e.target.files?.[0]); e.target.value = '' }}/>
      {(['mine', 'drift'] as const).map(k => { const part = shown.filter(s => !!s.mine === (k === 'mine')); return part.length > 0 && <section key={k} aria-labelledby={'sk-' + k}><h2 id={'sk-' + k}>{k === 'mine' ? 'Yours' : 'From Drift'}</h2><ul>{part.map(row)}</ul></section> })}
      {!shown.length && <p>No skill matches “{find.trim()}”.</p>}
    </aside>
    <main className="wd-card sk-one" id="desk-main">
      {note && <p className="sk-note" role="status">{note}</p>}
      {edit ? <Editor key={edit + skill.id} start={edit === 'this' ? skill : undefined} onClose={() => setEdit(null)} onSave={s => keep(s, edit === 'new')}/> : <>
        <button type="button" className="sk-back sk-phone" onClick={() => setOpened(false)}><ArrowLeft size={16} aria-hidden/>All skills</button>
        <div className="sk-top"><div><h2>{skill.name}</h2><p>{skill.about}</p></div><button type="button" role="switch" className="sk-switch" aria-checked={saved.on.includes(skill.id)} aria-label={'Use ' + skill.name} onClick={() => flip(skill)}><i/></button></div>
        <dl><div><dt>Used in</dt><dd>{skill.places.map(p => { const [t, Icon] = PLACE[p]; return <span key={p}><Icon size={15} aria-hidden/>{t}</span> })}</dd></div>
          <div><dt>Joins in</dt><dd>{skill.cues.length ? <>when you mention {skill.cues.slice(0, 6).join(', ')}{skill.cues.length > 6 ? ` or ${skill.cues.length - 6} more words` : ''}</> : 'every time'}</dd></div></dl>
        <h3>What the AI is told</h3><pre tabIndex={0} aria-label="Instructions">{skill.text}</pre>
        <label className="sk-try">Try a request<input value={tryIt} placeholder={skill.places.includes('site') ? 'A menu page for my bakery' : 'How do I answer a bad review?'} onChange={e => setTryIt(e.target.value)}/><span role="status">{tryIt.trim() ? used.length ? `Would go along: ${used.map(s => s.name).join(', ')}` : on.length ? 'No switched-on skill fits that.' : 'Switch a skill on first.' : 'See which skills would join in. Nothing is sent.'}</span></label>
        <div className="sk-acts">{skill.mine && <button type="button" className="wd-soft" onClick={() => setEdit('this')}><Pencil size={15} aria-hidden/>Edit</button>}<button type="button" className="wd-soft" onClick={() => save(skill)}><Download size={15} aria-hidden/>Download</button>
          {skill.mine && <button type="button" className="wd-soft" onClick={() => { if (!sure) return setSure(true); if (saveSkills(scope, x => ({ mine: x.mine.filter(m => m.id !== skill.id), on: x.on.filter(i => i !== skill.id) }))) { setSure(false); setId(LIBRARY[0].id); setNote('Deleted.') } else setNote(FULL) }}><Trash2 size={15} aria-hidden/>{sure ? 'Delete for good?' : 'Delete'}</button>}
          {skill.places.includes('site') && <button type="button" className="wd-soft" onClick={() => onNavigate('simulator')}>Open the builder</button>}</div>
        <p className="sk-fine">A skill is only text. It can’t run code, open links, connect accounts or publish. It goes to the AI together with a request it fits, and needs an AI model that is available. Business chat uses skills once its server accepts them. Kept in this browser.</p>
      </>}
    </main>
  </div>
}
