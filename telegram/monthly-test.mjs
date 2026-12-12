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
