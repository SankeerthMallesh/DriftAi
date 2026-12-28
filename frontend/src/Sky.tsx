import {useEffect,useRef} from 'react'
import {galaxyMarks} from './galaxyMarks.ts'
import {markPositions} from './markPositions.ts'
import './field.css'
import './Transit.css'

export function Sky(){return <div aria-hidden="true" className="foothills"/>}

interface Options {light:boolean;paused:boolean;reduced:boolean;studio?:boolean;access?:boolean}
export function Transit(props:Options){
  return <div className="transit" aria-hidden="true"><Network {...props}/></div>
}

// Decorative waypoints only. Never inspect plans, integrations or accounts.
export function Network({light,paused,reduced,studio,access}:Options){
  const ref=useRef<HTMLCanvasElement>(null)
  const phase=useRef(0)
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    const layer=canvas.parentElement!
    const colors=light?['#245abe','#953887','#603eb7','#244687','#b85032','#3c73ca']:
      ['#93bcff','#ffa487','#b699ff','#7fd4ff','#ff97c7','#d2cbff']
    const base=document.createElement('canvas')
    const bg=base.getContext('2d')!
    let frame=0,t=phase.current,last=-100,visible=true,w=0,h=0,scale=1
    let nodes:{x:number;y:number;phase:number;depth:number}[]=[]
    let edges:[number,number,boolean][]=[]
    // Decode each local mark once and reuse it at multiple mesh vertices.
    // The sign-in canvas has no marks or landing-page layout dependencies.
    const welcome=access?null:layer.parentElement?.querySelector('.welcome')
    const protectedElements=Array.from(welcome?.querySelectorAll(
      '.hero-guide,.guide-label,h1,.home-lead,.tpl-picker,.preview-offline'
    )??[])
    const marks=access||!welcome?[]:galaxyMarks(light).map(({svg})=>{
      const image=new Image()
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      return image
    })
    let anchors:ReturnType<typeof markPositions>=[]
    let scroll=0,progress=0
    const readScroll=()=>{scroll=Math.min(1,Math.max(0,window.scrollY/Math.max(h*.62,1)))}
    const prepare=()=>{
      w=canvas.clientWidth;h=canvas.clientHeight
      if(!w||!h)return
      scale=access?Math.min(devicePixelRatio,2,Math.sqrt(2400000/(w*h))):
        Math.min(devicePixelRatio,3,Math.sqrt(6500000/(w*h)))
      readScroll()
      base.width=canvas.width=Math.round(w*scale)
      base.height=canvas.height=Math.round(h*scale)
      bg.setTransform(scale,0,0,scale,0,0)
      const wash=bg.createLinearGradient(0,0,0,h)
      const stops=access?['#070b17','#0b1227','#141332']:light?
        ['#cfdfff','#e7ebff','#d7d3ff']:['#020409','#04070f','#070a14']
      stops.forEach((color,i)=>wash.addColorStop(i/2,color))
      bg.fillStyle=wash;bg.fillRect(0,0,w+1,h+1)
      function haze(x:number,y:number,r:number,col:string){
        const g=bg.createRadialGradient(x,y,0,x,y,r)
        g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00')
        bg.fillStyle=g;bg.fillRect(0,0,w+1,h+1)
      }
      haze(0,h*.69,w*.61,light?'#8bbcff77':'#16305c38')
      haze(w,h*.52,w*.53,light?'#b492fb66':'#1d2f5a30')
      let seed=access?281:537
      const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
      for(let i=0;i<w*h/3150;i++){
        bg.fillStyle=light?'#3850a544':'#bfcfff55'
        bg.fillRect(rand()*w,rand()*h,1,1)
      }
      if(!access){
        haze(w*.61,h*1.17,w*.53,light?'#ac8eff67':'#23407a3d')
        haze(w*.97,h*.95,w*.25,light?'#adbbff89':'#1c396b3a')
      }
      // Pick neighbours only on resize, never per animation frame.
      const count=Math.min(285,Math.max(65,Math.floor(w*h/(access?5350:4140))))
      nodes=Array.from({length:count},()=>({x:rand()*1.08-.04,y:rand()*1.08-.04,phase:rand()*6.28,depth:rand()}))
      const origin=welcome?canvas.getBoundingClientRect():{left:0,top:0}
      const foreground=protectedElements.map(el=>{
        const box=el.getBoundingClientRect()
        return {left:box.left-origin.left,right:box.right-origin.left,
          top:box.top-origin.top,bottom:box.bottom-origin.top}
      })
      anchors=access||!welcome?[]:markPositions(w,h,foreground)
      anchors.forEach(({x,y},i)=>{nodes[i].x=x/w;nodes[i].y=y/h})
      const links=nodes.map(({x,y},i)=>nodes.map((p,j)=>({j,d:((p.x-x)*w)**2+((p.y-y)*h)**2}))
        .filter(e=>e.j!==i).sort((a,b)=>a.d-b.d).slice(0,access?16:22).filter((_,k)=>k<3||k===7||k===15&&i%2===0||k===21).map(e=>e.j))
      edges=links.flatMap((near,i)=>near.filter(j=>j>i||!links[j].includes(i)).map(j=>[i,j,!access&&j===near.at(-1)] as [number,number,boolean]))
    }
    const clamp=(v:number)=>Math.max(0,Math.min(1,v))
    // Soft area behind the headline. Keep the lower field visible on short phones.
    const exposure=(x:number,y:number)=>{
      if(access)return 1
      const u=Math.abs(x/w-.5),v=y/h
      return .055+.945*clamp(Math.max((u-(w<920?.375:.275))*6,(v-.705)*8,(.22-v)*6,studio?.45:0))
    }
    const draw=(time:number)=>{
      if(!w||!h||document.hidden||!visible)return
      if(!paused&&!reduced)frame=requestAnimationFrame(draw)
      if(time-last<32)return
      if(!paused&&!reduced)t+=Math.min(65,time-last)/1000
      phase.current=t;last=time
      ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(base,0,0)
      ctx.setTransform(scale,0,0,scale,0,0)
      const pos=nodes.map(({x,y,phase:p,depth:z},i)=>{
        if(i<anchors.length){
          const {drift}=anchors[i]
          return [x*w+drift*Math.sin(.35*t+p),y*h+drift*Math.cos(.29*t+p*2),z,1]
        }
        const u=x*w+(9+16*z)*Math.sin(.27*t+p),v=y*h+(10+11*z)*Math.cos(.33*t+p*2)
        return [u,v,z,exposure(u,v)]
      })
      // Connect nearby clusters as the visitor scrolls. Never change the sign-in scene.
      progress=paused||reduced?scroll:progress+(scroll-progress)*.108
      ctx.lineWidth=access?.72:.68
      // Lines that share a colour and strength are drawn together: about forty strokes a frame, not a thousand.
      const groups=new Map<number,number[]>(),dots:number[][]=[]
      for(const [i,j,long] of edges){
        const [x,y,z,e]=pos[i],[u,v,,a]=pos[j]
        const amount=long&&!reduced?clamp(progress*1.65-(i%11)*.06):1
        const build=amount*amount*(3-2*amount)
        if(!build)continue
        const alpha=(.12+.22*z)*Math.min(e,a,exposure((x+u)/2,(y+v)/2))
        const violet=!light&&!access&&i%3===1,key=Math.max(1,Math.round(alpha*96))*2+(violet?1:0)
        let group=groups.get(key)
        if(!group)groups.set(key,group=[])
        group.push(x,y,x+(u-x)*build,y+(v-y)*build)
        if(!access&&long&&build>.015&&build<.985)dots.push([x+(u-x)*build,y+(v-y)*build,1.3,alpha*2,0])
        if(build===1&&(i+j)%16===0){
          const q=(t*.153+j*.12)%1,px=x+(u-x)*q,py=y+(v-y)*q
          dots.push([px,py,1.18,.82*Math.min(e,a,exposure(px,py)),1])
        }
      }
      for(const [key,group] of groups){
        ctx.strokeStyle=light?'#4362b6':key%2?'#baa4ff':'#adc5ff'
        ctx.globalAlpha=(key>>1)/96
        ctx.beginPath()
        for(let n=0;n<group.length;n+=4){ctx.moveTo(group[n],group[n+1]);ctx.lineTo(group[n+2],group[n+3])}
        ctx.stroke()
      }
      for(const [x,y,r,alpha,signal] of dots){
        ctx.fillStyle=signal?light?'#345bc1':'#e0ecff':light?'#483eab':'#e5dcff';ctx.globalAlpha=alpha
        ctx.beginPath();ctx.arc(x,y,r,0,6.29);ctx.fill()
      }
      ctx.globalAlpha=1
      pos.forEach(([x,y,z,e],i)=>{
        if(i<anchors.length)return
        const pulse=(1+Math.sin(t*1.25+i*9.34))/2
        ctx.save();ctx.translate(x,y)
        ctx.globalAlpha=(.32+.41*z+.26*pulse)*e
        ctx.fillStyle=light?'#355999':'#c4d6ff'
        if(i%(access?3:24)!==0){
          ctx.beginPath();ctx.arc(0,0,.64+1.26*z,0,6.29);ctx.fill()
        }else{
          const n=i/(access?3:24),mark=colors[(n*5+Math.floor(n/4))%colors.length]
          ctx.strokeStyle=mark;ctx.lineWidth=1.55;ctx.lineCap='round';ctx.lineJoin='round'
          const size=.68+.46*z+.32*pulse
          ctx.scale(size,size)
          if(access&&!light&&n%3===0){ctx.shadowColor=mark;ctx.shadowBlur=6}
          ctx.beginPath()
          if(n%4===0){
            ctx.rotate(.25+i)
            ctx.moveTo(-5,5);ctx.lineTo(0,-6);ctx.lineTo(5,5);ctx.lineTo(0,2);ctx.closePath()
          }else if(n%4===1){
            ctx.moveTo(4,-2);ctx.lineTo(1.6,-4.2);ctx.lineTo(-1.8,-4.2);ctx.lineTo(-4.2,-1.8);ctx.lineTo(-4.2,1.8);ctx.lineTo(-1.8,4.2);ctx.lineTo(1.6,4.2);ctx.lineTo(4,2)
            ctx.fillStyle=mark;ctx.fillRect(-1,-1,2,2)
          }else if(n%4===2){
            ctx.moveTo(-5,0);ctx.lineTo(5,0);ctx.moveTo(0,-5);ctx.lineTo(0,5)
          }else{
            for(let k=-1;k<=1;k++){
              ctx.moveTo(-4,k*3);ctx.bezierCurveTo(0,k*3-4,1,k*3+4,5,k*3)
            }
          }
          ctx.stroke()
        }
        ctx.restore()
      })
      // Restore just the sky under each mark so no links show through its
      // transparent areas. Use the same physical pixels as the cached backdrop.
      ctx.setTransform(1,0,0,1,0,0)
      anchors.forEach(({size,icon},i)=>{
        const image=marks[icon]
        if(!image.complete||!image.naturalWidth)return
        const [x,y]=pos[i]
        const pixels=Math.round(size*scale)
        const left=x*scale-pixels/2,top=y*scale-pixels/2
        const pad=Math.ceil(2*scale),span=pixels+pad*2
        const sx=Math.floor(left)-pad,sy=Math.floor(top)-pad
        ctx.drawImage(base,sx,sy,span,span,sx,sy,span,span)
        ctx.drawImage(image,left,top,pixels,pixels)
      })
    }
    const refresh=()=>{
      cancelAnimationFrame(frame);last=-100
      layer.dataset.still=String(!visible||document.hidden)
      draw(performance.now())
    }
    marks.forEach(image=>{image.onload=refresh})
    const visibility=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()})
    const resize=new ResizeObserver(()=>{prepare();refresh()})
    resize.observe(canvas)
    if(welcome)resize.observe(welcome)
    protectedElements.forEach(el=>resize.observe(el))
    visibility.observe(layer)
    if(!access&&!paused&&!reduced)window.addEventListener('scroll',readScroll,{passive:true})
    document.addEventListener('visibilitychange',refresh)
    return ()=>{marks.forEach(image=>{image.onload=null});window.removeEventListener('scroll',readScroll);resize.disconnect();visibility.disconnect();cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',refresh)}
  },[paused,reduced,light,studio,access])
  return <canvas aria-hidden="true" ref={ref}/>
}
