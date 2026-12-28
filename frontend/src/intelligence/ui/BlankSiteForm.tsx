import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { LIMITS } from '../contracts.ts'
import { composePage, type ColorChoice, type SectionInput } from '../site/blankPage.ts'
import type { SiteDocument } from '../site/document.ts'
import './blank-site.css'

type Props = {
  onCreate: (doc: SiteDocument, html: string) => Promise<void> | void
  color?: ColorChoice
  brief?: string
}
const emptySection = (): SectionInput => ({heading:'', body:'', layout:'editorial'})

/** The user supplies every visible word. A private brief is never copied into a site by default. */
export default function BlankSiteForm({onCreate, color = '', brief}: Props) {
  const [name,setName] = useState('')
  const [headline,setHeadline] = useState('')
  const [intro,setIntro] = useState('')
  const [layout,setLayout] = useState<'centered'|'split'>('centered')
  const [palette,setPalette] = useState(color)
  const [sections,setSections] = useState(() => [emptySection(),emptySection()])
  const [error,setError] = useState('')
  const [saving,setSaving] = useState(false)

  function update(i:number, changes:Partial<SectionInput>) {
    setSections(list => list.map((s,n) => n === i ? {...s,...changes} : s))
  }
  function swap(i:number, j:number) {
    setSections(list => list.map((s,n) => n === i ? list[j] : n === j ? list[i] : s))
  }
  async function submit(e:FormEvent) {
    e.preventDefault()
    if (saving) return
    setError('')
    setSaving(true)
    try {
      const {doc,html} = composePage({name,headline,intro,layout,sections,color:palette})
      await onCreate(doc,html)
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Could not create a preview. Check the fields and try again.')
    } finally { setSaving(false) }
  }

  return <form className="blank-site" onSubmit={submit} aria-label="Build from scratch">
    <p>Write the text visitors will see. Choose a layout for each section. Use plain text without links.</p>
    <fieldset disabled={saving}>
      <legend>Page introduction</legend>
      <label>Website name<input required maxLength={LIMITS.maxName} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Headline<input required maxLength={LIMITS.maxHeading} value={headline} onChange={e=>setHeadline(e.target.value)}/></label>
      <label>Introduction<textarea required rows={3} maxLength={LIMITS.maxBody} value={intro} onChange={e=>setIntro(e.target.value)}/></label>
      {brief && !intro && brief.length<=LIMITS.maxBody && <button type="button" className="use-brief" onClick={()=>setIntro(brief)}>Use my brief as the introduction</button>}
      <div className="blank-pair">
        <label>Layout<select value={layout} onChange={e=>setLayout(e.target.value as typeof layout)}>
          <option value="centered">Centered</option><option value="split">Split</option>
        </select></label>
        <label>Palette<select value={palette} onChange={e=>setPalette(e.target.value as ColorChoice)}>
          <option value="">Default</option><option value="violet">Violet</option><option value="blue">Blue</option><option value="light">Light</option>
        </select></label>
      </div>
    </fieldset>
    {sections.map((s,i)=><fieldset key={i} disabled={saving}>
      <legend>Section {i+1}</legend>
      <label>Heading<input required value={s.heading} maxLength={LIMITS.maxHeading} onChange={e=>update(i,{heading:e.target.value})}/></label>
      <label>Text<textarea rows={3} required value={s.body} maxLength={LIMITS.maxBody} onChange={e=>update(i,{body:e.target.value})}/></label>
      <div className="blank-pair">
        <label>Layout<select value={s.layout} onChange={e=>update(i,{layout:e.target.value as SectionInput['layout']})}>
          <option value="editorial">Editorial</option><option value="centered">Centered</option><option value="split">Split</option>
        </select></label>
        <div className="section-actions">
          <button type="button" disabled={!i} aria-label={'Move section '+(i+1)+' up'} onClick={()=>swap(i,i-1)}><ArrowUp size={16}/></button>
          <button type="button" disabled={i===sections.length-1} aria-label={'Move section '+(i+1)+' down'} onClick={()=>swap(i,i+1)}><ArrowDown size={16}/></button>
          {sections.length>2 && <button type="button" aria-label={'Remove section '+(i+1)} onClick={()=>setSections(all=>all.filter((_,n)=>i!==n))}><Trash2 size={16}/></button>}
        </div>
      </div>
    </fieldset>)}
    <div className="blank-pair">
      {sections.length<LIMITS.maxSections-1 && <button type="button" disabled={saving} onClick={()=>setSections(list=>[...list,emptySection()])}><Plus size={15}/> Add section</button>}
      <button type="submit" disabled={saving}>{saving ? 'Preparing…' : 'Preview my site'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </form>
}
