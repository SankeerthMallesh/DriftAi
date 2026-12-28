import BotAvatar from '../../BotAvatar'
import type {Bot} from '../../types'
import type {SiteDocument} from '../site/document'
import './website-assembly.css'

/** Decorative staging of actual validated elements; never part of the exported HTML. */
export default function WebsiteAssembly({doc,bots}:{doc:SiteDocument;bots:Bot[]}){
  const title=doc.page.sections[0]?.heading??doc.name
  // Keep each word together so short titles can be delivered letter by letter and long titles wrap.
  let n=0
  return <div className="wa-stage" aria-label="Assembling the validated draft">
    <div className="wa-page" aria-hidden="true">
      <div className="wa-top"><span>{doc.name}</span><i/><i/></div>
      <div className="wa-letters">{title.split(/(\s+)/).map((word,w)=>/^\s+$/.test(word)?' ':<span className="wa-word" key={w}>{Array.from(word).map((letter,i)=>{
        const index=n++, bot=bots[index%bots.length]
        return <span className="wa-letter" key={i} style={{'--wa-delay':Math.min(index,20)*38+'ms','--wa-side':index%2?1:-1} as React.CSSProperties}><span>{letter}</span>{bot&&<span className="wa-carrier"><BotAvatar bot={bot} size={28}/></span>}</span>
      })}</span>)}</div>
      <div className="wa-pieces">{doc.page.sections.slice(1,4).map((s,i)=><div key={s.id} className="wa-piece" style={{'--wa-delay':(180+i*180)+'ms'} as React.CSSProperties}>{bots[i+bots.length-3]&&<BotAvatar bot={bots[i+bots.length-3]} size={31}/>}<span>{s.heading}</span></div>)}</div>
    </div>
    <p role="status">Draft validated. Opening your preview…</p>
  </div>
}
