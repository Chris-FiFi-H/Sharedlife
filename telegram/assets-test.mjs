// Run from repository root with Node 24 and jsdom 31 installed.
import {JSDOM} from 'jsdom'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const rows=['bank','investment','credit_card','other'].map((section,id)=>({
 section,id:String(id),version:'v'+id,name:['國泰','國泰','信用卡','<b>現金</b>'][id],
 value:['100',null,'-50','0'][id],currency:id===1?'USD':'TWD',
 rate:id===1?null:'1',cost:null,previous:null,
 source:id===1?{date:'2026-11-30',value:'500',cost:'400',rate:'32'}:null
}))
const calls=[]
const {window:w}=new JSDOM(fs.readFileSync('telegram/assets.html','utf8'),{
 url:'https://example.invalid/?target=2026-12#tgWebAppData=test',runScripts:'dangerously',
 beforeParse(w){
  w.fetch=async(_,opts)=>{
   const body=JSON.parse(opts.body)
   calls.push(body)
   return Response.json({period:body.target,rows})
  }
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  w.HTMLDialogElement.prototype.close=function(){this.open=false}
  w.HTMLElement.prototype.scrollIntoView=()=>{}
 }
})
const ready=()=>new Promise(resolve=>setImmediate(resolve))
await ready()
const get=s=>w.document.querySelector(s)
const change=(s,value,event='input')=>{
 get(s).value=value
 get(s).dispatchEvent(new w.Event(event,{bubbles:true}))
}
assert.equal(w.document.querySelectorAll('details').length,4)
assert.equal(get('article b b'),null)
assert.equal(get('article').querySelectorAll('input').length,1)
assert.match(get('article').textContent,/銀行存款｜國泰/)
assert.match(get('article').textContent,/帳戶餘額/)
assert.match(get('#sl-totals').textContent,/NT\$ 50/)
change('#sl-mode','date','change')
change('#sl-date','2026-12-09')
get('#sl-load').click()
await ready()
assert.equal(calls.at(-1).target,'2026-12-09')
get('#sl-fill').click()
const inv='details:nth-child(2)'
assert.match(get(inv).textContent,/損益 USD \+100/)
assert.match(get(inv).textContent,/NT\$ 16,000/)
change(inv+' input','550')
change('article input','200')
get('#sl-toggle').click()
assert.equal(get('details').open,false)
change(inv+' input[aria-label*="匯率"]','')
get('footer button').click()
assert.equal(get(inv).open,true)
assert.equal(get('dialog').open,false)
change(inv+' input[aria-label*="匯率"]','32')
get('footer button').click()
assert.ok(get('dialog').open)
assert.equal(calls.length,2)
const review=get('dialog').textContent
assert.match(review,/銀行存款｜國泰 · TWD/)
assert.match(review,/證券／投資｜國泰 · USD/)
assert.match(review,/已填合計 NT\$ 50 → 17,750/)
assert.match(review,/目前市值 未填 → 550/)
get('dialog button:last-child').click()
await ready()
assert.deepEqual(calls.at(-1).edits,[
 {id:'0',version:'v0',rate:'1',value:'200',cost:null},
 {id:'1',version:'v1',rate:'32',value:'550',cost:'400'}
])
w.close()
console.log('Asset form OK')
