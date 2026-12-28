import spec from './suppliedRules.ts'
import type {ChatReply} from './types.ts'
export type Evidence = keyof typeof spec.evidence

export function lastBasis(reply?:ChatReply):Evidence {
  switch(reply?.source){
    case 'reported': case 'supplied': case 'purchases': case 'guidance': return reply.source
    case 'server-model': case 'device-model': case 'ai-wording': return 'plan'
    default: return 'unknown'
  }
}
const money=(c:number)=>(c<0?'-':'')+'$'+Math.floor(Math.abs(c)/100).toLocaleString('en-US')+'.'+String(Math.abs(c)%100).padStart(2,'0')
/** Reuse the exact calculator validation for follow-ups. Money is in cents. */
export function suppliedFigures(message: string) {
  const text = message.trim().replace(/\s+/g,' ').replace(new RegExp(spec.rules.ignore,'gi'),'')
  const has = (key: keyof typeof spec.rules) => new RegExp(spec.rules[key], 'i').test(text)
  if (!has('scenario')) return
  if(has('invalid')||has('ambiguous')||!has('unit'))return undefined
  let rest=text.replace(/(?<=\d),(?=\d{3}\b)/g,'')
  const values:number[]=[]
  for(const [key,patterns] of Object.entries(spec.fields)){
    const match=patterns.map(p=>rest.match(new RegExp(p,'i'))).find(Boolean)
    if(!match)return undefined
    const [whole,decimal='']=match[1].split('.')
    values.push(key==='quantity'?Number(whole):Number(whole)*100+Number(decimal.padEnd(2,'0')))
    rest=rest.replace(match[0],' ')
  }
  const [q,p,v,f]=values
  if(/[\d$]/.test(rest)||Math.max(...values)>100000000||q>1000000)return undefined
  return {q,p,v,f}
}

type Result = Pick<ChatReply,'source'|'reply'>
export function supplied(message:string,context:Evidence='unknown'):Result|undefined{
  const text=message.trim().replace(/\s+/g,' ').replace(new RegExp(spec.rules.ignore,'gi'),'')
  const has=(k:keyof typeof spec.rules)=>text.match(new RegExp(spec.rules[k],'i'))
  const records=has('list')
  const listHelp:Result={source:'clarify',reply:spec.list_help}
  if(records&&has('repeat')){
    if(/[,→]/.test(text.slice(records.index!+records[0].length))||/\b(?:excluding|except|ignore)\b/i.test(text))return listHelp
    const ids=records[1].split(/\s*[,→]\s*/)
    const counts=new Map<string,number>()
    ids.forEach(id=>counts.set(id,(counts.get(id)??0)+1))
    const repeats=[...counts].filter(([,n])=>n>=2).map(([id,n])=>id+' × '+n)
    const detail=repeats.length?' ('+repeats.join(', ')+')':''
    return {source:'purchases',reply:repeats.length+' distinct repeat '+(repeats.length===1?'customer':'customers')+detail+'. I counted each ID with at least two purchases once across your '+ids.length+' entries. IDs are case-sensitive. No connected history used.'}
  }
  if(has('repeat')&&/[,→].{0,16}[,→]/.test(text))return listHelp
  if(has('scenario')&&/\d/.test(text)){
    const clarify:Result={source:'clarify',reply:spec.clarify}
    const figures = suppliedFigures(text)
    if (!figures) return clarify
    const {q,p,v,f} = figures
    const net=q*(p-v)-f
    const period=/yesterday/i.test(text)?'yesterday':'one period'
    return {source:'supplied',reply:(net<0?'Loss':'Profit')+' of '+money(Math.abs(net))+' for '+period+'. Revenue '+q+' × '+money(p)+' = '+money(q*p)+'. Variable costs '+q+' × '+money(v)+' = '+money(q*v)+'. Net '+money(q*p)+' − '+money(q*v)+' − '+money(f)+' fixed = '+money(net)+'. Only your figures were used, with fixed costs counted once.'}
  }
  if(has('evidence'))return {source:'evidence',reply:spec.evidence[context]}
  if(has('unknown'))return {source:'guidance',reply:spec.no_records}
}
