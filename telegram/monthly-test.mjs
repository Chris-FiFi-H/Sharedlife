import assert from 'node:assert/strict'
import {monthly,reportPeriod} from '../supabase/functions/telegram-ledger/index.ts'
assert.equal(reportPeriod('月報','2027-01-01'),'2026-12')
assert.equal(reportPeriod('11月月報','2027-01-01'),'2026-11')
assert.equal(reportPeriod('月報 2027-02','2027-01-01'),null)
const fixture={
 asset_categories:[{id:1,section:'investment',name:'國泰'},{id:2,section:'bank',name:'國泰'}],
 monthly_assets:[{year:2024,month:2,category_id:1,current_value:120,cost:100,currency:'USD',exchange_rate:32}],
 transactions:[{transaction_date:'2024-02-29',type:'expense',amount:290,category:'飲食'}]
}
const report=async(reminder=false)=> (await monthly(async t=>fixture[t],'2024-02','2024-03-01',reminder)).text
assert.match(await report(),/暫定/)
assert.match(await report(true),/銀行｜國泰/)
assert.match(await report(),/日均支出 10/)
assert.match(await report(),/損益 \+640/)
fixture.monthly_assets.push({year:2024,month:2,category_id:2,current_value:0,currency:'TWD'})
assert.match(await report(),/淨資產 3,840/)
assert.doesNotMatch(await report(),/暫定/)
fixture.monthly_assets[0].exchange_rate=null
assert.match(await report(),/暫定/)
import {dispatchMonthly} from '../supabase/functions/telegram-ledger/index.ts'
const env={TELEGRAM_BOT_TOKEN:'9167180377:'+'x'.repeat(30),TELEGRAM_OWNER_ID:'42',SUPABASE_SERVICE_ROLE_KEY:'test',SUPABASE_URL:'https://example.invalid',SHAREDLIFE_USER_ID:'member'}
let state='pending',count=0
const ticket=crypto.randomUUID()
const run=async(t=ticket)=>dispatchMonthly(new Request('https://example.invalid',{method:'POST',body:JSON.stringify({ticket:t})}),env,async(url,args)=>{
 if(url.includes('telegram_monthly_jobs')){
 if(!url.includes('state=eq.'+state))return Response.json([])
 if(args.body)state=JSON.parse(args.body).state
 return Response.json([{period:'2024-02',kind:'report'}])
 }
 if(url.startsWith('https://api.telegram.org/')){
 assert.equal(JSON.parse(args.body).chat_id,'42')
 count++
 return Response.json({ok:true})
 }
 return Response.json(fixture[new URL(url).pathname.split('/').at(-1)])
})
assert.equal((await run('invalid')).status,403)
await Promise.all([run(),run()])
assert.equal(count,1)
assert.equal(state,'sent')
assert.equal((await run()).status,403)

const samples = {
  ...fixture,
  monthly_assets: [1, 2].map((month) => ({
    year: 2024, month, category_id: 1, current_value: 100 * month, currency: 'TWD',
  })),
  asset_categories: [fixture.asset_categories[0]],
}
const sampleRead = async (table) => samples[table]
let calls = 0
const ai = {
  key: 'mock-secret',
  async send(url, options) {
    calls++
    assert.match(url, /gemini-3\.5-flash-lite:generateContent$/)
    const summary = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text)
    assert.deepEqual(summary, {
      month: '2024-02', previousMonth: '2024-01', netChange: 100, complete: true,
      categories: [{category: '證券／投資', previous: 100, current: 200, change: 100}],
      investments: [{currency: 'TWD', currentTwd: 200, changeTwd: 100, fxEffectTwd: 0}],
    })
    return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: '證券市值上升。'}]}}]})
  },
}
assert.match((await monthly(sampleRead, '2024-02', '2024-03-01', false, {...ai, assetOnly: true})).text, /Gemini 觀察｜證券市值上升/)
assert.match((await monthly(sampleRead, '2024-02', '2024-03-01', false, ai)).text, /Gemini 資產觀察/)
assert.equal(calls, 2)
const fallback = await monthly(sampleRead, '2024-02', '2024-03-01', false, {
  ...ai, assetOnly: true, send: async () => new Response(null, {status: 429}),
})
assert.match(fallback.text, /淨資產 100 → 200/)
assert.match(fallback.text, /暫時無法取得/)
samples.monthly_assets.pop()
assert.match((await monthly(sampleRead, '2024-02', '2024-03-01', false, {...ai, assetOnly: true})).text, /資料未齊/)
assert.equal(calls, 2)

samples.monthly_assets = [1, 2, 3].map((month) => ({
  year: 2024, month, category_id: 1, current_value: [5, 10, 8][month - 1], currency: 'USD', exchange_rate: month === 1 ? 20 : 25,
}))
const range = ['2024-01', '2024-02', '2024-03']
let rangeCalls = 0
const rangeAi = {...ai, range, async send(_url, options) {
  rangeCalls++
  const input = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text)
  assert.deepEqual(input.months.map(m => [m.month, m.net, m.provisional]), [
    ['2024-01', 100, false], ['2024-02', 250, false], ['2024-03', 200, true],
  ])
  assert.deepEqual(input.months[1].investments, [{currency: 'USD', currentTwd: 250, changeTwd: 150, fxEffectTwd: 50}])
  assert.equal(input.months[1].categories['證券／投資'], 250)
  assert.doesNotMatch(JSON.stringify(input), /國泰|category_id/)
  return Response.json({candidates: [{finishReason: 'STOP', content: {parts: [{text: '先升後降。'}]}}]})
}}
const analyzeRange = async () => (await monthly(sampleRead, '2024-03', '2024-03-15', false, rangeAi)).text
assert.match(await analyzeRange(), /先升後降/)
samples.monthly_assets.splice(1, 1)
assert.match(await analyzeRange(), /2024-02 ｜ 資料未齊/)
assert.equal(rangeCalls, 1)
