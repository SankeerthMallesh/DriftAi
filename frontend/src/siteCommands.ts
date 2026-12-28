import type { Edit, SiteDocument } from './intelligence/site/document.ts'
import { colors } from './intelligence/site/blankPage.ts'

// These commands are literal edits to authored content. No text is inferred or generated.
export function siteCommand(doc:SiteDocument, text:string): Edit | undefined {
  const title=/^(?:headline|title)\s*:\s*(.+)$/i.exec(text)
  const hero=doc.page.sections.find(s=>s.kind==='hero')
  if(title && hero) return {op:'replaceText',targetId:hero.id,field:'heading',value:title[1].trim()}
  const color=/^(?:(?:make it|change (?:it|the palette) to|use)\s+)?(violet|purple|pink|light|blue|dark)(?: palette)?[.!]?$/i.exec(text)
  if(color) {
    const value=color[1].toLowerCase()
    const {accent:_,...base}=doc.theme
    const choice=value==='light'||value==='blue'?value:value==='dark'?'':'violet'
    return {op:'setTheme',theme:{...base,...(value==='pink'?{palette:'rose' as const}:colors[choice])}}
  }
}
