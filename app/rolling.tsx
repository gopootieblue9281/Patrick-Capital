"use client"
import {useRef,useLayoutEffect} from "react"
// Animate changed glyphs only. Never count through invented intermediate prices
// or retain the previous value in a hidden layer when the user masks amounts.
export function Rolling({text}:{text:string}){
 const ref=useRef<HTMLSpanElement>(null)
 const last=useRef(text)
 useLayoutEffect(()=>{
  const before=last.current
  last.current=text
  if(!ref.current||before===text||!ref.current.animate||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return
  Array.from(ref.current.children).forEach((node,i)=>{
   const char=text[i]
   if(!/\d/.test(char)||char===before[before.length-text.length+i])return
   node.animate([{opacity:.52,transform:"translateY(.18em)"},{opacity:1,transform:"none"}],
    {duration:230,easing:"cubic-bezier(.22,.75,.2,1)"})
  })
 },[text])
 return <span className="rollMoney" ref={ref} aria-label={text} role="img">{Array.from(text,(c,i)=><span key={text.length-i} aria-hidden="true">{c}</span>)}</span>
}
