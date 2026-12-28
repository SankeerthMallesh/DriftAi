import type {CloudStatus} from '../cloudProvider.ts'
import {licenceCredit, pickCheck, type AiStatus, type Credits} from '../workersAi.ts'
export const SITE_TIERS = ['Spark','Flow','Deep'] as const
export type SiteTier = typeof SITE_TIERS[number]
export type TierChoice = {kind:'cloud'; alias:string; disclosure:string} | {kind:'workers'; alias:string; modelLabel:string; cap:number; credits:Credits|null; disclosure:string}
const WORKER: Record<SiteTier,string> = {Spark:'gpt-oss-120b',Flow:'qwen2.5-coder-32b',Deep:'gpt-oss-20b'}
/** The disclosure names the company that receives the words, never the model.
 * Only choices reported by the existing server; a capability flag is not a successful inference. */
export function resolveSiteTier(tier:SiteTier, cloud:CloudStatus|null, workers:AiStatus|null, signedIn:boolean, aiDraft:boolean):TierChoice|null {
  const id=WORKER[tier]
  const m=workers?.models.find(x=>x.id===id&&x.available)
  if(signedIn&&workers?.ready&&workers.signedIn&&!workers.signInCheckFailed&&m){
    const checked=pickCheck(workers,id,aiDraft)
    if(!checked.blocked&&checked.range) return {kind:'workers',alias:id,modelLabel:tier,cap:checked.range.max,credits:workers.credits,
      disclosure:`${tier} runs on Cloudflare · up to ${checked.range.max} trial credits per message. Your brief, current draft, recent conversation and matched skills leave this device when you send. No image AI by default.`}
  }
  // A guest can use only the actual guest-capable endpoint. Do not silently select a
  // higher/lower tier, sign-in-only Workers endpoint or a browser model.
  if(tier==='Flow'&&cloud?.ready&&cloud.modelAlias&&(cloud.provider==='groq'||cloud.provider==='google'||(signedIn&&cloud.provider==='cloudflare'))){
    const provider=cloud.provider==='groq'?'Groq':cloud.provider==='google'?'Google':'Cloudflare'
    const owed=licenceCredit(cloud.modelAlias)
    const fallback=cloud.fallback==='google'?'; Google free-tier fallback may receive the same message':''
    return {kind:'cloud',alias:cloud.modelAlias,disclosure:`${tier} runs on ${provider}${fallback}. Your brief, current draft, recent conversation and matched skills leave this device when you send. ${cloud.provider==='google'||cloud.fallback==='google'?'Google may use free-tier messages to improve its products. ':''}Free allowance; availability can change. No image AI by default.${owed&&` ${owed}.`}`}
  }
  return null
}
