import {useEffect,useRef} from 'react'

import '../Transit.css'
import {branchLogos} from './logos'


/** `from`: which logo comes first, so two networks on one page don't show the same ones. */
interface Options {light:boolean;paused:boolean;reduced:boolean;access?:boolean;from?:number}
export function Transit(props:Options){
  return <div className="transit" aria-hidden="true"><Network {...props}/></div>
}

interface Shape {color:string;chip?:string;art:HTMLCanvasElement}
const painted=new Map<boolean,{shapes:Shape[];ready:Promise<unknown>}>()
/** Each logo is painted once per theme onto a small canvas. Copying that every frame is far cheaper than drawing the artwork again. */
function artwork(light:boolean){
  const kept=painted.get(light)
  if(kept)return kept
  const waits:Promise<void>[]=[]
  const shapes=branchLogos(light).map(({glow:color,chip,svg})=>{
    const art=document.createElement('canvas'),image=new Image()
    art.width=art.height=72
    waits.push(new Promise(done=>{
      image.onload=()=>{art.getContext('2d')?.drawImage(image,0,0,72,72);done()}
      image.onerror=()=>done()
    }))
    image.src='data:image/svg+xml,'+encodeURIComponent(svg)
    return {color,chip,art}
  })
  const made={shapes,ready:Promise.all(waits)}
  painted.set(light,made)
  return made
}

interface Point {x:number;y:number;phase:number;depth:number;mark?:number;lit:number}
const PALETTE={
  dark:{wash:['#07080c','#0a0c12','#0d1019'],glow:'#5f86d6',line:'#a9bce6',dot:'#c8d6f5',chip:'#11141c',rim:'#39425a',pulse:'#eaf1ff'},
  light:{wash:['#fbfcfe','#f5f7fc','#eef2fa'],glow:'#8fb2f2',line:'#4a66a8',dot:'#4a66a8',chip:'#ffffff',rim:'#cfd8ea',pulse:'#2450b8'},
}

/**
 * Branches that join up brand logos. Decoration only: it never reads plans or accounts.
 * Anything in the same section marked data-clear is kept free of logos, and the lines fade around it.
 * On wide screens the nearest logos also plug into the message box, and their light lands on its edge.
 */
export function Network({light,paused,reduced,access,from=0}:Options){
  const ref=useRef<HTMLCanvasElement>(null)
  const phase=useRef(0)
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    ctx.imageSmoothingQuality='high'
    const layer=canvas.parentElement!,scene=layer.parentElement!
    const tone=light?PALETTE.light:PALETTE.dark
    const {shapes,ready}=artwork(light)
    const still=paused||reduced
    let gone=false,frame=0,t=phase.current,last=-100,visible=true,w=0,h=0,scale=1,small=false
    let points:Point[]=[],links:number[][]=[],clear:number[][]=[]
    let ports:{x:number;y:number;hub:number;out:number;at:number;lit:number}[]=[]
    let scroll=0,grown=0
    const mouse={x:-999,y:-999,dx:0,dy:0,tx:0,ty:0}
    let wash:CanvasGradient,glow:CanvasGradient
    const clamp=(v:number)=>Math.max(0,Math.min(1,v))
    /** 0 on top of the words, 1 once well away from them. */
    const room=(x:number,y:number)=>{
      let far=1
      for(const [l,top,r,b,fade] of clear)far=Math.min(far,clamp(Math.hypot(Math.max(l-x,0,x-r),Math.max(top-y,0,y-b))/fade))
      return far*far*(3-2*far)
    }
    const readScroll=()=>{scroll=clamp(-scene.getBoundingClientRect().top/Math.max(h*.8,1))}
    const prepare=()=>{
      w=canvas.clientWidth;h=canvas.clientHeight
      if(!w||!h)return
      small=w<700
      scale=Math.min(devicePixelRatio,2,Math.sqrt(5200000/(w*h)))
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
      const box=canvas.getBoundingClientRect()
      clear=[...scene.querySelectorAll('[data-clear]')].map(el=>{
        const r=el.getBoundingClientRect()
        return [r.left-box.left,r.top-box.top,r.right-box.left,r.bottom-box.top,small?34:110]
      })
      readScroll()
      wash=ctx.createLinearGradient(0,0,0,h)
      tone.wash.forEach((color,i)=>wash.addColorStop(i/2,color))
      // Eased stops, so the light has no visible edge.
      glow=ctx.createRadialGradient(w/2,h*.46,0,w/2,h*.46,Math.max(w,h)*.62)
      for(const [at,alpha] of [[0,.2],[.19,.148],[.34,.108],[.47,.076],[.565,.056],[.65,.039],[.73,.025],[.802,.015],[.861,.008],[.91,.004],[1,0]])
        glow.addColorStop(at,tone.glow+Math.round(alpha*(light?1.15:1)*255).toString(16).padStart(2,'0'))
      let seed=access?281:537
      const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
      // Logos first, each as far from the others as it can get. Then small joints between them.
      const hubs=Math.round(Math.min(40,Math.max(access?12:18,w*h/(small?15500:30000)))),edge=small?30:34
      points=[]
      for(let i=0;i<hubs;i++){
        let best:Point|undefined,score=0
        for(let k=0;k<90;k++){
          const x=edge+rand()*(w-edge*2),y=(access?edge:92)+rand()*(h-edge-(access?edge:92))
          if(room(x,y)<(small?.6:.5))continue
          const gap=Math.min(1e6,...points.map(p=>Math.hypot(p.x-x,p.y-y)))
          if(gap>score){score=gap;best={x,y,phase:rand()*6.28,depth:.35+rand()*.65,lit:0,mark:(i+from)%shapes.length}}
        }
        if(best&&score>(small?42:66))points.push(best)
      }
      ports=[]
      const slot=scene.querySelector('.tpl-picker .talk-box')?.getBoundingClientRect()
      if(slot&&w>=1000){
        const free=points.map((p,i)=>({p,i})),home=canvas.getBoundingClientRect(),top=slot.top-home.top
        for(const out of [-1,1]){
          const x=(out<0?slot.left:slot.right)-home.left
          // The five logos closest to this side, joined top to bottom so the lines never cross.
          free.filter(({p})=>(p.x-x)*out>70).sort((a,b)=>Math.hypot(a.p.x-x,(a.p.y-top-slot.height/2)*.8)-Math.hypot(b.p.x-x,(b.p.y-top-slot.height/2)*.8))
            .slice(0,5).sort((a,b)=>a.p.y-b.p.y).forEach(({i},n)=>ports.push({x,y:top+slot.height*(.24+n*.13),hub:i,out,at:rand(),lit:0}))
        }
      }
      const joints=Math.min(150,Math.max(34,Math.floor(w*h/(small?7000:9200))))
      for(let i=0;i<joints;i++)points.push({x:(rand()*1.1-.05)*w,y:(rand()*1.1-.05)*h,phase:rand()*6.28,depth:rand(),lit:0})
      links=points.map((p,i)=>points.map((q,j)=>({j,d:(p.x-q.x)**2+(p.y-q.y)**2}))
        .filter(e=>e.j!==i).sort((a,b)=>a.d-b.d).slice(0,14)
        .filter((_,k)=>k<(p.mark===undefined?2:4)||k===6||k===13&&i%2===0).map(e=>e.j))
    }
    const draw=(time:number)=>{
      if(!w||!h||document.hidden||!visible)return
      if(!still)frame=requestAnimationFrame(draw)
      if(time-last<(small||access?30:15))return
      if(!still)t+=Math.min(65,time-last)/1000
      phase.current=t;last=time
      ctx.setTransform(scale,0,0,scale,0,0);ctx.globalAlpha=1
      ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);ctx.fillStyle=glow;ctx.fillRect(0,0,w,h)
      mouse.dx+=(mouse.tx-mouse.dx)*.06;mouse.dy+=(mouse.ty-mouse.dy)*.06
      grown=still?1:grown+(Math.max(scroll,.001)-grown)*.09
      // Near points move more than far ones, with the pointer and with the page.
      const at=points.map(({x,y,phase:p,depth:z})=>{
        const u=x+(5+9*z)*Math.sin(.27*t+p)+mouse.dx*z*18,v=y+(5+8*z)*Math.cos(.33*t+p*2)+mouse.dy*z*14-(still?0:scroll*z*70)
        return [u,v,room(u,v)]
      })
      for(const p of points)p.lit*=.955
      ctx.lineCap='round'
      points.forEach((p,i)=>{
        const [x,y,e]=at[i]
        links[i].forEach((j,k)=>{
          if(j<i&&links[j].includes(i))return
          const q=points[j],[u,v,a]=at[j]
          // The longest branches grow as the page scrolls.
          const long=k===links[i].length-1&&!access
          const g=long?clamp(grown*2-(i%9)*.09):1,build=g*g*(3-2*g)
          if(!build)return
          const mx=(x+u)/2,my=(y+v)/2,open=Math.min(e,a,room(mx,my))
          if(open<.02)return
          const logo=p.mark!==undefined||q.mark!==undefined
          const near=clamp(1-Math.hypot(mx-mouse.x,my-mouse.y)/210)
          ctx.strokeStyle=tone.line;ctx.lineWidth=logo?1:.8
          ctx.globalAlpha=Math.min(.9,((logo?.2:.09)+.13*Math.min(p.depth,q.depth))*(1+near*2.2))*open
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(u-x)*build,y+(v-y)*build);ctx.stroke()
          if(build===1&&logo&&(i*3+j)%4===0){
            const s=(t*.16+(i*.37+j*.12))%1,to=q.mark!==undefined,f=to?s:1-s
            const px=x+(u-x)*f,py=y+(v-y)*f
            ctx.globalAlpha=.9*Math.min(open,room(px,py));ctx.fillStyle=tone.pulse
            ctx.beginPath();ctx.arc(px,py,1.5,0,6.29);ctx.fill()
            if(s>.93)(to?q:p).lit=1
          }
        })
      })
      for(const o of ports){
        const [x,y,e]=at[o.hub],reach=Math.abs(x-o.x)*.5,ax=x-o.out*reach,bx=o.x+o.out*reach
        const line=ctx.createLinearGradient(x,0,o.x,0)
        line.addColorStop(0,tone.line+'66');line.addColorStop(1,tone.line+'cc')
        ctx.globalAlpha=Math.max(.5,e);ctx.strokeStyle=line;ctx.lineWidth=1.2
        ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(ax,y,bx,o.y,o.x,o.y);ctx.stroke()
        const s=(t*.2+o.at)%1.5,color=shapes[points[o.hub].mark!].color
        o.lit*=.94
        if(s<1){
          // A short tail of light in the logo's own colour.
          for(let k=0;k<9;k++){
            const f=Math.max(0,s-k*.012),g=1-f
            const px=g*g*g*x+3*g*g*f*ax+3*g*f*f*bx+f*f*f*o.x,py=g*g*g*y+3*g*g*f*y+3*g*f*f*o.y+f*f*f*o.y
            ctx.globalAlpha=(1-k/9)*.95;ctx.fillStyle=color;ctx.beginPath();ctx.arc(px,py,2.3-k*.17,0,6.29);ctx.fill()
          }
          if(s>.97)o.lit=1
          if(s<.05)points[o.hub].lit=1
        }
        if(o.lit>.03){
          const halo=ctx.createRadialGradient(o.x,o.y,0,o.x,o.y,34)
          halo.addColorStop(0,color);halo.addColorStop(1,'transparent')
          ctx.globalAlpha=o.lit*.55;ctx.fillStyle=halo;ctx.fillRect(o.x-34,o.y-34,68,68)
        }
        ctx.globalAlpha=1;ctx.fillStyle=o.lit>.3?color:tone.line
        ctx.beginPath();ctx.arc(o.x,o.y,3.2,0,6.29);ctx.fill()
      }
      points.forEach((p,i)=>{
        const [x,y,e]=at[i]
        if(p.mark===undefined){
          ctx.globalAlpha=(.25+.45*p.depth)*e;ctx.fillStyle=tone.dot
          ctx.beginPath();ctx.arc(x,y,.7+1.1*p.depth,0,6.29);ctx.fill()
          return
        }
        const {color,chip,art}=shapes[p.mark],near=clamp(1-Math.hypot(x-mouse.x,y-mouse.y)/120)
        const on=Math.max(p.lit,near),r=(small?14:17+5*p.depth)*(1+near*.12),s=r*1.04
        ctx.save();ctx.translate(x,y);ctx.globalAlpha=(.55+.45*Math.max(p.depth,on))*e
        ctx.fillStyle=chip??tone.chip;ctx.beginPath();ctx.arc(0,0,r,0,6.29);ctx.fill()
        ctx.lineWidth=1;ctx.strokeStyle=tone.rim;ctx.stroke()
        if(on>.02){ctx.globalAlpha*=on;ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.stroke();ctx.globalAlpha/=on}
        ctx.drawImage(art,-s/2,-s/2,s,s);ctx.restore()
      })
      ctx.globalAlpha=1
    }
    const refresh=()=>{cancelAnimationFrame(frame);last=-100;draw(performance.now())}
    const rebuild=()=>{prepare();refresh()}
    const move=(e:PointerEvent)=>{
      if(e.pointerType==='touch'||!visible)return
      const box=canvas.getBoundingClientRect()
      mouse.x=e.clientX-box.left;mouse.y=e.clientY-box.top
      mouse.tx=mouse.x/w-.5;mouse.ty=mouse.y/h-.5
    }
    const visibility=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()})
    const resize=new ResizeObserver(rebuild)
    resize.observe(canvas);visibility.observe(layer)
    // The canvas outlives a theme or motion change, so a late arrival must not restart the old drawing.
    void ready.then(()=>{if(!gone&&canvas.isConnected)refresh()})
    document.fonts?.ready.then(()=>{if(!gone&&canvas.isConnected)rebuild()})
    scene.querySelectorAll('[data-clear]').forEach(el=>resize.observe(el))
    if(!still){
      window.addEventListener('scroll',readScroll,{passive:true})
      window.addEventListener('pointermove',move,{passive:true})
    }
    document.addEventListener('visibilitychange',refresh)
    return ()=>{gone=true;window.removeEventListener('scroll',readScroll);window.removeEventListener('pointermove',move);resize.disconnect();visibility.disconnect();cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',refresh)}
  },[paused,reduced,light,access,from])
  return <canvas aria-hidden="true" ref={ref}/>
}
