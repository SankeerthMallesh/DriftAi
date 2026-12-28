// Minimal in-memory DOM host for React DOM. No layout, rendering engine, network or browser.
class NodeLike {
  constructor(tag,doc,type=1){Object.assign(this,{nodeType:type,ownerDocument:doc,nodeName:tag.toUpperCase(),tagName:tag.toUpperCase(),childNodes:[],attrs:{},style:{setProperty(){},removeProperty(){}},dataset:{},value:'',scrollHeight:40,scrollTop:0,offsetTop:0,namespaceURI:'http://www.w3.org/1999/xhtml'})}
  addEventListener(){} removeEventListener(){} scrollIntoView(){} blur(){}
  focus(){document.activeElement=this}
  showModal(){this.open=true}
  get isConnected(){return document.contains(this)}
  closest(s){return (s==='[hidden]'?this.props.hidden:this.matches(s))?this:this.parentNode?.closest(s)}
  get firstChild(){return this.childNodes[0]||null}
  get lastChild(){return this.childNodes.at(-1)||null}
  get options(){return this.childNodes.filter(x=>x.nodeName==='OPTION')}
  get textContent(){return this.nodeType===3?this.nodeValue:this.childNodes.map(n=>n.textContent).join('')}
  set textContent(t){this.childNodes=[];if(t)this.appendChild(document.createTextNode(t))}
  setAttribute(n,v){this.attrs[n]=String(v)} setAttributeNS(_,n,v){this.setAttribute(n,v)}
  getAttribute(n){return this.attrs[n]??null} removeAttribute(n){delete this.attrs[n]}
  appendChild(n){this.insertBefore(n,null);return n}
  insertBefore(n,b){n.parentNode?.removeChild(n);this.childNodes.splice(b?this.childNodes.indexOf(b):this.childNodes.length,0,n);n.parentNode=this}
  removeChild(n){this.childNodes.splice(this.childNodes.indexOf(n),1);n.parentNode=null;return n}
  contains(n){return n===this||this.childNodes.some(c=>c.contains(n))}
  get props(){return this[Object.keys(this).find(x=>x.startsWith('__reactProps$'))]||{}}
  get all(){return this.childNodes.flatMap(n=>[n,...n.all])}
  matches(s){if(s==='[data-open-setup]')return 'data-open-setup' in this.props;return s.startsWith('.')?this.props.className?.split?.(' ').includes(s.slice(1)):s.startsWith('#')?this.props.id===s.slice(1):this.nodeName===s.toUpperCase()}
  querySelectorAll(s){return this.all.filter(n=>s.split(',').some(part=>{const [a,b]=part.split(' ');return b?n.matches(b)&&n.parentNode?.matches(a):n.matches(a)}))}
  querySelector(s){return this.querySelectorAll(s)[0]||null}
}
const document=new NodeLike('#document',null,9)
Object.assign(document,{createElement:t=>new NodeLike(t,document),createElementNS:(ns,t)=>Object.assign(new NodeLike(t,document),{namespaceURI:ns}),createTextNode:t=>Object.assign(new NodeLike('#text',document,3),{nodeValue:t}),getElementById:id=>document.querySelector('#'+id)})
const window={document,HTMLIFrameElement:class{},HTMLElement:NodeLike,Node:NodeLike,innerWidth:400,addEventListener(){},removeEventListener(){},setTimeout,clearTimeout,setInterval,clearInterval,matchMedia:()=>({matches:true})}
Object.assign(globalThis,{document,window,HTMLElement:NodeLike,Node:NodeLike,matchMedia:window.matchMedia,requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,IS_REACT_ACT_ENVIRONMENT:true})
document.defaultView=window
document.documentElement=document.appendChild(document.createElement('html'))
document.activeElement=document.body=document.documentElement.appendChild(document.createElement('body'))
