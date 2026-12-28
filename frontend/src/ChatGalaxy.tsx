import {memo} from 'react'
import './chat-galaxy.css'

/** Calm original background for business conversations. Pure decoration, no canvas or animation. */
export default memo(function ChatGalaxy({empty}:{empty:boolean}){
  return <div className="cg" data-empty={empty} aria-hidden="true"/>
})
