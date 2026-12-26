// Run with @electric-sql/pglite installed locally. No production connection.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const db = new PGlite();
const user = crypto.randomUUID(), other = crypto.randomUUID();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
create table auth.users(id uuid primary key);insert into auth.users values('${user}'),('${other}');
create table telegram_receipts(event_key text primary key);
create table transactions(id bigserial primary key,user_id uuid,amount numeric,type text,category text,description text,transaction_date date);`);
await db.exec(readFileSync("supabase_schema_v10.sql", "utf8"));
const run = async (task, event = crypto.randomUUID(), member = user) =>
  (await db.query("select telegram_ledger_v10($1,$2,$3) as r", [member, event, JSON.stringify(task)])).rows[0]
    .r;
const day = (await db.query("select (now() at time zone 'Asia/Taipei')::date::text as d")).rows[0].d;
const entry = { kind: "expense", memo: "午餐", total: "120", day_recorded: day, category_name: "飲食" };
const add = { action: "add", items: [entry] };
const first = await run(add, "1");
assert.equal(first.summary.today, 120);
assert.equal((await run(add, "1")).status, "repeat");
const batch = await run({ action: "add", items: [entry, { ...entry, total: "70" }] });
assert.equal(batch.duplicate, true);
const ok = { action: "confirm", code: batch.code };
assert.equal((await run(ok, "2", other)).status, "expired");
assert.equal((await run(ok)).summary.today, 310);
assert.equal((await run(ok)).status, "expired");
const undo = { action: "undo", id: 1, items: [] };
const pending = await run(undo);
const edit = await run({ action: "edit", id: 1, items: [{ ...entry, total: "80" }] });
assert.equal((await run({ ...ok, code: edit.code })).summary.today, 270);
assert.equal((await run({ ...ok, code: pending.code })).status, "stale");
assert.equal((await run({ ...ok, code: (await run(undo)).code })).summary.today, 190);
await assert.rejects(run({ action: "add", items: [entry, { ...entry, total: "-1" }] }));
assert.equal((await db.query("select * from transactions")).rows.length, 2);
const partial=await run({action:"edit",id:2,items:[],amount:"40"})
assert.equal((await run({...ok,code:partial.code})).summary.today,110)
const recat=await run({action:"edit",id:2,items:[],category:"交通"})
assert.equal((await run({...ok,code:recat.code})).rows[0].category,"交通")
const cancel=await run({...undo,id:2})
assert.equal((await run({action:"cancel",code:cancel.code})).status,"cancelled")
assert.equal((await run({...ok,code:cancel.code})).status,"expired")
await db.exec(readFileSync("supabase_schema_v11.sql", "utf8"));
const force = { action: "add", items: [{ ...entry, total: "30" }], force_confirmation: true };
const preview = (await db.query("select telegram_ledger_v11($1,$2,$3) as r",
  [user, "preset-event", JSON.stringify(force)])).rows[0].r;
assert.equal(preview.status, "preview");
assert.equal((await db.query("select * from transactions where amount=30")).rows.length, 0);
assert.equal((await run({ ...ok, code: preview.code }, undefined, other)).status, "expired");
assert.equal((await run({ ...ok, code: preview.code })).status, "saved");
assert.equal((await run({ ...ok, code: preview.code })).status, "expired");
assert.equal((await db.query("select * from transactions where amount=30")).rows.length, 1);
await db.exec("set role service_role");
const save = () => db.query("insert into telegram_saved_items values($1,'food','node/123','餐廳') on conflict do nothing", [user]);
await save();
await save();
assert.equal((await db.query("select * from telegram_saved_items")).rows.length, 1);
await db.exec("reset role; set role authenticated");
await assert.rejects(db.query("select * from telegram_saved_items"), /permission denied/);
await db.close()
console.log("ledger SQL passed")
