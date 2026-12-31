// Original, self-contained four-ink illustrations. All coordinates, outlines and
// colors are from this module and trusted palettes. No network or linked content.
import type {Genre,SiteId} from './siteData.ts'
import {sceneModel,solidModel} from './intelligence/site/solids.ts'

type Illustration = SiteId | Genre
type Palette = readonly [string,string,string,string]
const series=(n:number,draw:(i:number)=>string)=>Array.from({length:n},(_,i)=>draw(i)).join('')
const P='var(--paper)',I='var(--ink)',A='var(--accent)',T='var(--tint)'
const path=(d:string,fill=I)=>`<path d="${d}" fill="${fill}"/>`
const line=(d:string,color=I,w=3)=>`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const oval=(x:number,y:number,a:number,b:number,c=I)=>`<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${c}"/>`
const dot=(x:number,y:number,r:number,c=I)=>oval(x,y,r,r,c)
const group=(tx:string,kids:string)=>`<g transform="${tx}">${kids}</g>`
/** The thing itself, apart from its backdrop: a page can give this part thickness (see THICK_ART). */
const thing=(kids:string)=>`<g class="o">${kids}</g>`
const at=(x:number,y:number,kids:string,s=1,r=0)=>group(`translate(${x} ${y}) rotate(${r}) scale(${s})`,kids)
const star=(x:number,y:number,s=1,color=P)=>at(x,y,path('M0 -20 Q1 0 20 0 Q1 1 0 20 Q-1 1 -20 0 Q-1 -1 0 -20',color),s)
const bean=(x:number,y:number,r:number)=>at(x,y,oval(0,0,10,16)+line('M0 -13C8 1 -7 1 0 13',T,2),1,r)
const sun=(x:number,y:number,s:number,fill:string)=>at(x,y,
  series(20,i=>group('rotate('+i*18+')',line('M0 -58V-78',fill,2.5)))+dot(0,0,49,fill),s)
const coffee=()=>{
  const steam=series(3,i=>at(i*27,0,line('M0 0C23 -26 -27 -30 2 -61',P,6)))
  return dot(337,121,101,A)+
    path('M0 278L500 222V380H0Z',P)+
    series(11,i=>line('M'+(i*50-190)+' 395l126 -122',T,2))+
    series(5,i=>line('M-10 '+(300+i*22)+'l530 -60',T,2))+
    oval(254,301,199,32)+thing(oval(228,289,165,31,A)+oval(228,286,154,23,P)+oval(225,287,124,15,T)+
    line('M349 171C445 119 442 264 326 242',I,34)+line('M349 169C444 117 439 254 326 238',P,23)+
    path('M89 147H367C367 205 341 254 290 275L288 289Q221 305 163 289L160 275C114 253 89 202 89 147Z')+
    path('M94 146H361C348 261 216 309 143 256Q96 219 94 146',P)+
    path('M107 182Q230 237 344 179L340 190Q230 249 110 194',A)+
    path('M116 206Q220 254 327 204L322 213Q217 263 121 215',A)+
    oval(228,146,139,45)+oval(228,146,134,41,P)+oval(228,148,123,34,A)+oval(228,152,120,29)+
    path('M233 166C125 127 242 124 231 147C239 120 349 133 233 166',P)+
    line('M171 144Q154 155 212 163M293 144Q310 155 253 163',P,3)+
    at(194,100,steam)+star(65,92,1,A)+star(91,66,.48,A)+star(382,96,1.05)+star(363,70,.48)+
    bean(378,348,47)+bean(415,332,105)+bean(94,338,160))
}
const vase=()=>dot(185,166,144,A)+
  path('M0 292L500 241V380H0Z',P)+path('M0 328L500 270V285L0 343',T)+
  oval(209,327,161,19)+oval(350,294,122,20)+thing(
  line('M330 51Q327 114 278 185M364 143Q273 91 210 69M346 152Q347 105 443 45',I,3)+
  path('M327 77Q303 68 339 12Q353 57 327 77M367 107Q359 52 396 31Q408 79 367 107M391 83Q417 44 469 50Q443 91 391 83M374 99Q409 92 460 124Q398 133 374 99')+
  path('M302 112Q299 59 249 26Q245 98 302 112M272 95Q231 67 178 72Q207 113 272 95M306 115Q249 128 207 106Q268 95 306 115',P)+
  path('M282 129H392Q368 168 401 188C479 238 400 291 388 297H290Q223 243 275 194C298 172 299 161 282 129Z')+
  path('M291 130H376C354 168 370 182 380 197Q425 248 359 298H288C199 230 277 199 288 177Q304 157 291 130',T)+
  oval(336,130,56,8,I)+
  series(5,i=>at(261,215+i*11,line('M0 0Q31 -32 66 0T157 -3',A,5)))+
  path('M72 105H207Q163 166 225 201C265 225 272 297 199 322H84Q8 272 65 207Q120 168 72 105Z')+
  path('M79 105H188Q153 157 205 202Q265 263 173 323H84Q9 272 65 207Q120 168 79 105',P)+
  oval(140,105,67,11,I)+oval(137,105,51,5,T)+
  path('M91 147Q133 165 191 141L191 155Q148 176 89 161',A)+
  at(136,238,series(10,i=>group('rotate('+i*36+')',oval(0,-40,8,27,A)))+dot(0,0,19))+
  path('M229 277H414Q409 328 354 340V351H281V337Q236 321 229 277',A)+
  oval(321,277,93,14,I)+oval(319,277,84,10,T)+line('M249 305Q302 325 392 303',P,4))

const portrait=()=>{
  // A sunlit profile framed within a photographer’s contact sheet.
  const corner=line('M-18 0H0V18',P,2)
  return path('M0 0H500V380H0',I)+dot(241,190,171,A)+dot(213,168,132,T)+
    series(9,i=>line('M50 '+(95+i*21)+'l130 -71',I,1.3))+
    thing(path('M71 380Q112 318 196 312Q232 302 216 237C156 184 175 84 243 65Q309 37 344 105L353 153Q372 183 384 194Q386 202 357 205L360 222L346 229Q361 238 355 241Q349 244 347 264Q343 281 288 268L290 300Q366 327 379 380Z',P)+
    path('M210 223Q222 260 289 268L290 300Q254 291 227 274L226 304L194 317Q228 288 210 223Z',T)+
    path('M210 219Q245 261 288 267L288 277Q241 270 210 219',I)+
    path('M293 140Q327 126 343 143Q315 137 293 140M308 157Q326 173 347 152Q334 183 308 157M344 222L360 222L346 231L325 228Z',I)+
    line('M247 173Q259 161 264 185Q251 175 248 190M312 159L328 162',I,2)+
    path('M252 154Q269 119 310 101Q328 94 339 106C294 -21 133 84 151 142Q113 139 118 183C69 220 120 286 160 268C218 290 258 235 244 211Q210 155 252 154')+
    line('M160 176Q157 100 233 77M168 186Q156 122 250 78M161 208Q115 205 129 236',A,3)+
    line('M243 193V230',T,4)+dot(243,231,12,T)+
    path('M51 380Q97 303 220 303Q243 338 321 312Q385 333 402 380Z',A)+
    line('M218 309Q254 349 321 317',I,5))+
    at(467,30,corner)+at(33,30,corner,1,-90)+at(467,350,corner,1,90)+at(33,350,corner,1,180)+
    star(362,69,.8)+star(381,88,.4)+star(114,299,.55)
}
const loaf=()=>sun(350,112,1.12,A)+
  path('M0 284L500 226V380H0Z',P)+
  series(10,i=>line('M'+(i*58-40)+' 388l55 -145',T,9))+
  oval(250,302,209,31)+
  thing(at(225,226,path('M-169 28Q-196 -54 -74 -102Q110 -150 173 -34Q212 56 123 77Q-147 105 -169 28',I)+
    path('M-165 24Q-183 -55 -71 -100Q119 -150 170 -35Q142 64 -19 68Q-143 74 -165 24',A)+
    series(4,i=>at(-91+i*61,-79+(i-1)*(i-1)*6,path('M0 0Q-30 58 29 110Q-68 53 0 0',T)+line('M1 0Q-15 53 23 89',P,3)))+
    series(24,i=>at((i*67)%248-126,(i*33)%105-62,oval(0,0,2,5,P),.62,i*43)),1,-11))+
  at(65,177,line('M0 94Q-10 25 7 -87',I,3)+series(6,i=>at(i*-1.25,-70+i*15,
    path('M0 12Q-27 4 -20 -17Q-1 -8 0 12M0 12Q25 4 19 -17Q0 -8 0 12',I))),1,-15)+
  star(180,67,1.15,P)+star(208,83,.6,P)+star(420,209,.9,I)
const flower=(x:number,y:number,s:number,c:string,b:string,n:number)=>at(x,y,
  series(n,i=>group('rotate('+i*360/n+')',oval(0,-44,17,35,c)))+
  dot(0,0,24,b)+series(9,i=>group('rotate('+i*40+')',dot(0,-15,2.4,c))),s)
const bouquet=()=>dot(253,190,164,P)+thing(
  line('M234 299Q277 192 261 74M246 303Q300 145 367 105M270 321Q230 201 106 111M242 259Q201 117 141 51',I,5)+
  path('M205 226Q114 259 44 185Q142 174 205 226M284 240Q411 206 416 134Q324 156 284 240M195 171Q217 93 161 67Q142 97 195 171M263 132Q308 18 367 17Q315 110 263 132M282 235Q366 237 425 204Q366 275 282 235')+
  flower(144,126,1.1,A,P,10)+flower(260,72,.78,I,T,9)+flower(376,116,.85,A,P,12)+flower(249,166,.69,T,I,7)+
  oval(253,350,157,14,I)+path('M184 233Q123 274 193 347H307Q380 266 317 233Z',A)+oval(251,232,67,9)+
  series(5,i=>line('M'+(209+i*20)+' 246q'+(i-2)*18+' 49 '+(i-2)*2+' 93',P,3)))+
  star(72,286,.95,A)+star(436,251,.8,P)
const barber=()=>dot(250,196,169,P)+
  at(250,196,series(11,i=>{
    const x=(i-5)*29, height=Math.sqrt(169**2-x**2)
    return line(`M${x} -${height}V${height}`,T,1.4)
  }),1,42)+
  thing(at(246,222,series(2,i=>group('rotate('+(i?35:-35)+')',
    path('M-13 81L-12 -19L9 -202Q29 -59 4 76Z',i?A:I)+
    line('M-2 -32L7 -146',P,3)+oval(-2,86,35,43,i?A:I)+oval(-2,86,25,32,P))))+
  dot(246,222,16,I)+dot(246,222,10,T)+line('M242 226L250 218',I,3))+
  star(250,78,1.2,A)+star(281,105,.6,A)+star(107,214,.7,A)+star(392,251,.95,I)

const training=()=>path('M0 72L500 -20V114L0 206Z',A)+
  series(6,i=>line('M0 '+(225+i*11)+'l500 -96',P,4))+
  thing(at(252,191,line('M-206 0H206',I,29)+line('M-182 -7H182',P,4)+
    series(2,i=>group(i?'scale(-1 1)':'scale(1 1)',
      path('M94 -85L130 -97L162 -80V76L130 94L94 82Z')+path('M94 -84L130 -97V94L94 82Z',P)+
      path('M165 -58L181 -64L196 -57V57L181 61L165 55Z',A)+line('M182 -58V55',T,5)))+
    series(16,i=>line('M'+(i*10-78)+' 9l5 -12',A,2)),1,-26))+
  star(433,230,1.15,P)+star(410,251,.4,I)+star(86,101,.85,P)
const abstract=(studio:boolean)=>thing(at(249,190,
  path('M-153 -153H0V0H-153Z',P)+
  path('M0 0V-153A153 153 0 0 1 153 0Z',I)+
  path('M-153 0H0V153A153 153 0 0 1 -153 0',A)+
  (studio?series(12,i=>line('M'+(13*i)+' 153L153 '+(i*13),I,5)):path('M0 0H153Q153 142 0 153Z',P))+
  (studio?at(-77,-77,series(14,i=>group('rotate('+i*360/14+')',oval(0,-33,8,36,A)))+dot(0,0,24)):dot(-77,-77,63,A))+
  series(6,i=>line('M0 '+(-22*(i+1))+'A'+(22*(i+1))+' '+(22*(i+1))+' 0 0 1 '+22*(i+1)+' 0',T,2))+
  star(-57,57,2.1,P)+(studio?'':star(64,70,2.6,I)),1,studio?0:-10))
/** Small pictures of what the three examples sell, drawn on the same 240 by 180 card as the site drawings. */
const cup=()=>line('M152 76h12c12 0 19 9 19 19s-7 19-19 19h-13',A,9)+path('M72 60h84v48c0 22-15 36-34 36h-16c-19 0-34-14-34-36Z',T)+path('M72 88Q114 104 156 88V104Q114 120 72 104Z',A)+oval(114,60,42,9,A)
const bowl=()=>path('M94 132h52l6 14H88Z',A)+path('M42 74h156c0 40-32 64-64 64h-28c-32 0-64-24-64-64Z',T)+oval(120,74,78,13,A)+series(9,i=>dot(66+i*13,98+(i*7)%22,3,A))
const jar=()=>path('M100 34h40v16c0 14 30 24 30 56 0 26-18 40-50 40s-50-14-50-40c0-32 30-42 30-56Z',T)+path('M72 96Q120 114 168 96V108Q120 126 72 108Z',A)+oval(120,34,24,6,A)
const lens=()=>`<rect x="46" y="56" width="148" height="88" rx="14" fill="${T}"/><rect x="92" y="40" width="56" height="22" rx="7" fill="${A}"/>`+dot(120,100,33,P)+dot(120,100,23,A)+dot(120,100,10,I)+`<rect x="162" y="68" width="20" height="11" rx="4" fill="${P}"/>`
const pages=()=>path('M120 52c-22-13-50-15-76-8v92c26-7 54-5 76 8Z',T)+path('M120 52c22-13 50-15 76-8v92c-26-7-54-5-76 8Z',A)+line('M60 66c14-2 30 0 44 6M60 84c14-2 30 0 44 6M60 102c14-2 30 0 44 6',P,5)
const heart=()=>path('M120 148S56 108 56 70c0-20 15-34 33-34 15 0 25 8 31 21 6-13 16-21 31-21 18 0 33 14 33 34 0 38-64 78-64 78Z',T)+line('M82 68c2-10 8-14 17-14',P,6)
const goods:Partial<Record<Illustration,ReadonlyArray<()=>string>>>={forma:[cup,bowl,jar],solstice:[lens,pages,heart]}
/** One small picture per thing on offer, or none. The page's own colours come in through CSS. */
const goodsSolid:Partial<Record<Illustration,string[]>>={forma:[solidModel('coffee'),sceneModel('bowl'),solidModel('vase')],solstice:[solidModel('camera'),solidModel('book'),solidModel('heart')]}
/** Each site's main thing as a real object, for the 3D script. The flat picture stays for browsers without it. */
export const sceneArt:Record<Illustration,string>={
  ember:sceneModel('coffee'),forma:sceneModel('pottery'),solstice:solidModel('camera'),bakery:solidModel('cake'),florist:sceneModel('bouquet'),
  barber:solidModel('scissors'),fitness:solidModel('dumbbell'),design:sceneModel('shapes'),services:sceneModel('blocks'),
}
/** What the film goes round: the three things a place sells, or its one main thing seen three ways. */
export const filmArt=(kind:Illustration)=>kind==='ember'?[sceneModel('coffee'),sceneModel('glass'),solidModel('cake')]:goodsSolid[kind]??Array<string>(3).fill(sceneArt[kind])
export const goodsArt=(kind:Illustration)=>(goods[kind]??[]).map((draw,n)=>`<svg class="good" data-m="${goodsSolid[kind]![n]}" aria-hidden="true" viewBox="0 0 240 180">${draw()}</svg>`)
const graphics:Record<Illustration,()=>string>={
  ember:coffee,forma:vase,solstice:portrait,bakery:loaf,florist:bouquet,
  barber,fitness:training,design:()=>abstract(true),services:()=>abstract(false),
}
export function artwork(kind:Illustration,colors:Palette){
  if(typeof kind!=='string'||!Object.hasOwn(graphics,kind))throw Error('Unknown illustration.')
  if(colors.length!==4||colors.some(c=>typeof c!=='string'||!/^#[a-f0-9]{6}$/i.test(c)))throw Error('Invalid ink.')
  const [paper,ink,accent,tint]=colors
  const inks:Record<string,string>={[P]:paper,[I]:ink,[A]:accent,[T]:tint}
  const print=graphics[kind]().replace(/var\(--[a-z]+\)/g,c=>inks[c])
  return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 500 380"><rect width="500" height="380" fill="${tint}"/>${print}</svg>`
}
