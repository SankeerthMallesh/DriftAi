import { colors, type ColorChoice } from './blankPage.ts'
const KEY='drift:website-brief:v1'
export type BriefHandoff={version:1; text:string; color:ColorChoice; created:number}
const MAX_AGE=30*60*1000
function valid(value:unknown,now:number):value is BriefHandoff {
  const b=value as BriefHandoff|null
  return !!b&&b.version===1&&typeof b.text==='string'&&!!b.text.trim()&&b.text.length<=650&&typeof b.color==='string'&&Object.hasOwn(colors,b.color)&&Number.isFinite(b.created)&&b.created<=now&&now-b.created<=MAX_AGE
}
export function readBrief(storage?:Storage,now=Date.now()):BriefHandoff|null {
  try{const b=JSON.parse((storage??sessionStorage).getItem(KEY)??'null');return valid(b,now)?b:null}catch{return null}
}
export function saveBrief(text:string,color:ColorChoice,storage?:Storage,now=Date.now()):boolean {
  const b:BriefHandoff={version:1,text,color,created:now}
  if(!valid(b,now))return false
  try{const s=storage??sessionStorage;s.setItem(KEY,JSON.stringify(b));return s.getItem(KEY)===JSON.stringify(b)}catch{return false}
}
export function consumeBrief(expected:BriefHandoff,storage?:Storage,now=Date.now()):boolean {
  try{const s=storage??sessionStorage,b=readBrief(s,now);if(!b||JSON.stringify(b)!==JSON.stringify(expected))return false;s.removeItem(KEY);return true}catch{return false}
}
