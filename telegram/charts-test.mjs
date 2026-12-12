import {JSDOM} from 'jsdom'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {charts} from '../supabase/functions/telegram-ledger/index.ts'
const calls=[]
const {window:w}=new JSDOM(fs.readFileSync('telegram/charts.html','utf8'),{
 url:'https://example.invalid/?view=charts#tgWebAppData=test',runScripts:'dangerously',
 beforeParse(w){
  w.fetch=async(_,opts)=>{
   const body=JSON.parse(opts.body)
   calls.push(body)
   return Response.json(await charts(async table=>table==='transactions'?
   [{transaction_date:'2026-01-01',type:'expense',amount:'45',category:'早餐'}]:
   [{year:2026,month:1,current_value:20,currency:'TWD',asset_categories:{section:'bank'}}],body.target||'2026-01','2026-01-12'))
  }
 }
})
const wait=()=>new Promise(r=>setImmediate(r))
await wait()
const get=s=>w.document.querySelector(s)
const click=text=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===text).click()
assert.match(get('.plot').textContent,/早餐/)
click('每日支出')
get('.columns button:nth-child(2)').click()
assert.match(get('.plot').textContent,/2 日 · NT\$ 0/)
click('月份比較')
assert.match(get('.plot').textContent,/差額 NT\$ 45/)
click('收支趨勢')
click('12 個月')
assert.match(get('.plot').textContent,/2025-02/)
click('資產成長')
assert.match(get('.plot').textContent,/未填/)
click('資產配置')
assert.match(get('.plot').textContent,/銀行存款/)
click('‹')
await wait()
assert.deepEqual(calls.at(-1),{dashboard:true,target:'2025-12',init:'test'})
click('›')
await wait()
assert.equal(get('input').value,'2026-01')
assert.ok(get('nav button:last-child').disabled)
w.close()
console.log('Charts OK')
