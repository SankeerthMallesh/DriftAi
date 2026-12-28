export type Foreground = { left:number; right:number; top:number; bottom:number }
/** One place for each logo in galaxyMarks.ts, in the same order. */
export const BRANDS = 37
type Mark = { x:number; y:number; size:number; drift:number; icon:number }

// Keep the original seven waypoints. Both the other vertices and these marks
// use stable positions so reloading or switching themes won't reshuffle them.
export function markPositions(width:number, height:number, foreground:Foreground[] = []) {
  const wide=width>=1000
  const edge=Math.min(86,width*.07)
  const side=Math.min(width*.22,(width-730)/2)
  const points=wide ? [
    [side*.88,height*.28], [width-side*.78,height*.16], [edge,height*.61],
    [width-edge,height*.43], [width-side*.93,height*.71],
    [width*.34,height*.08], [width*.27,height-74],
  ] : [
    [width*.13,58], [width*.85,79], [width*.24,height-56],
    [width*.89,158], [width*.1,140],
    [width*.72,height-80], [width*.52,height-30],
  ]
  const marks:Mark[]=[]
  const compact=width<600
  const spacing=compact?46:wide?84:66
  // A little extra height for the wide YouTube and Mistral artwork.
  const sizes=[...(compact?[10,11,12,10,11,12,12,11,11]:[12,13,14,11,12,14,13,13,13]),
    ...Array.from({length:BRANDS-9},()=>compact?11:13)]
  const drift=wide?12:5
  let seed=537
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)

  // Called at layout time only. Include the whole excursion of a moving icon
  // when testing the measured bounds of the hero, text and expanding composer.
  function clear({x,y,size,drift}:Mark) {
    const gap=size/2+drift+14
    return x>=gap && x<=width-gap && y>=gap && y<=height-gap &&
      foreground.every(r=>x+gap<=r.left || x-gap>=r.right || y+gap<=r.top || y-gap>=r.bottom)
  }

  const missing:number[]=[]
  points.forEach(([x,y],icon)=>{
    const mark={x,y,icon,size:sizes[icon],drift}
    if(clear(mark) && marks.every(m=>Math.hypot(x-m.x,y-m.y)>=spacing*.7))marks.push(mark)
    else missing.push(icon)
  })

  // Every brand appears once at most. The marks without a waypoint, and any
  // that were blocked, take the widest openings. A cramped layout shows fewer.
  for(let icon=points.length;icon<BRANDS;icon++)missing.push(icon)
  for(const icon of missing){
    const size=sizes[icon]
    let best:Mark|undefined
    let score=0
    for(let trial=0;trial<160;trial++){
      const candidate={x:random()*width,y:random()*height,size,icon,drift:wide?8:4}
      if(!clear(candidate))continue
      let nearest=Infinity
      for(const m of marks){
        const dx=candidate.x-m.x,dy=candidate.y-m.y
        nearest=Math.min(nearest,dx*dx+dy*dy)
      }
      if(nearest>=spacing*spacing && nearest>score){
        best=candidate
        score=nearest
      }
    }
    if(best)marks.push(best)
  }
  return marks
}
