import {useEffect,useRef,useState} from 'react'
import {Mic,Square,X} from 'lucide-react'
import {getStatus,sendClip} from '../chat/chatApi'
import {canRecord,startRecording,type Recording} from '../chat/recorder'
import type {ChatStatus} from '../chat/contract'
import './website-dictation.css'

/** Uses the existing gated advisor transcription service, not browser speech recognition or a model download. */
export default function WebsiteDictation({disabled,onText}:{disabled?:boolean;onText:(text:string)=>void}){
  const [phase,setPhase]=useState<'idle'|'checking'|'consent'|'asking'|'recording'|'transcribing'>('idle')
  const [status,setStatus]=useState<ChatStatus|null>(null)
  const [note,setNote]=useState('')
  const run=useRef(0), recording=useRef<Recording|null>(null), timer=useRef<number>(), request=useRef<AbortController|null>(null)
  const latest=useRef(onText);latest.current=onText
  const live=useRef(true)
  function cancel(reset=true){
    ++run.current;window.clearTimeout(timer.current);recording.current?.cancel();recording.current=null;request.current?.abort();request.current=null
    if(reset&&live.current){setPhase('idle');setNote('Dictation stopped. Your text is unchanged. A clip already sent may count toward the allowance.')}
  }
  useEffect(()=>{live.current=true;return()=>{live.current=false;cancel(false)}},[])
  useEffect(()=>{if(disabled&&phase!=='idle')cancel()},[disabled])
  async function check(){
    const mine=++run.current
    setPhase('checking');setNote('')
    if(!canRecord()){setPhase('idle');setNote('This browser cannot record here. You can type instead.');return}
    const s=await getStatus()
    if(mine!==run.current||!live.current)return
    if(!s.ready||!s.signedIn||!s.voice.open||!s.consent.voice||!s.voice.company||!s.companies.length||s.voicePrice<=0||!s.credits||s.credits.remaining<s.voicePrice){
      setPhase('idle');setNote('Server dictation is not available for this session or allowance. You can type instead.');return
    }
    setStatus(s);setPhase('consent')
  }
  async function start(s:ChatStatus){
    const mine=++run.current
    setPhase('asking');setNote('')
    try{
      const r=await startRecording(Math.min(30,s.voice.maxSeconds))
      if(mine!==run.current||!live.current){r.cancel();return}
      recording.current=r;setPhase('recording')
      timer.current=window.setTimeout(()=>void stop(s,mine),Math.min(30,s.voice.maxSeconds)*1000)
    }catch{
      if(mine!==run.current||!live.current)return
      setPhase('idle');setNote('Microphone access was denied or unavailable. Allow it in browser settings or type instead.')
    }
  }
  async function stop(s:ChatStatus,mine=run.current){
    const r=recording.current
    if(!r)return
    recording.current=null;window.clearTimeout(timer.current);setPhase('transcribing')
    const wav=await r.stop().catch(()=>null)
    if(mine!==run.current||!live.current)return
    if(!wav){setPhase('idle');setNote('No audible speech was captured. Nothing was sent.');return}
    const ctrl=new AbortController();request.current=ctrl
    const reply=await sendClip(wav,{consent:s.consent.voice,providers:s.companies.map(c=>c.id),maxCredits:Math.ceil((wav.length-44)/32000/30)*s.voicePrice,signal:ctrl.signal})
    if(mine!==run.current||!live.current)return
    request.current=null;setPhase('idle')
    if(!reply?.ok){setNote(reply?.message??'Dictation stopped.');return}
    latest.current(reply.text);setNote('Transcription added to your draft. Review and edit it before sending.')
  }
  return <div className="dictate">
    {phase==='idle'?<button type="button" disabled={disabled} className="dictate-main" aria-label="Dictate text" onClick={()=>void check()}><Mic size={17} aria-hidden="true"/> Dictate</button>:
    phase==='consent'&&status?<div className="dictate-consent"><p>Microphone recording is optional. Up to {Math.min(30,status.voice.maxSeconds)} seconds of audio will be sent to {status.voice.company} for transcription when you stop or reach the limit, using up to {status.voicePrice} trial credits. No chat message is sent automatically.</p><button type="button" onClick={()=>void start(status)}>Allow and record</button><button type="button" onClick={()=>cancel()}>Cancel</button></div>:
    <div className="dictate-record"><span role="status">{phase==='recording'?'Recording · microphone on':phase==='asking'?'Waiting for microphone permission…':phase==='transcribing'?'Transcribing off-device…':'Checking dictation availability…'}</span>{phase==='recording'&&status&&<button type="button" aria-label="Stop recording and transcribe" onClick={()=>void stop(status)}><Square size={14}/> Stop</button>}<button type="button" aria-label="Cancel dictation" onClick={()=>cancel()}><X size={16}/></button></div>}
    {note&&<p role="status" className="dictate-note">{note}</p>}
  </div>
}
