begin;
create table if not exists public.telegram_saved_items (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('food','preset')),
  item_key text not null check (length(item_key) between 1 and 80),
  value text not null check (length(value) between 1 and 140),
  primary key (owner_id, kind, item_key)
);
alter table public.telegram_saved_items enable row level security;
revoke all on public.telegram_saved_items from public, anon, authenticated;
grant select, insert, update, delete on public.telegram_saved_items to service_role;

create or replace function public.telegram_ledger_v11(member uuid,event_id text,request jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 op text:=request->>'action';
 task jsonb:=request;
 items jsonb;
 item jsonb;
 tx public.transactions%rowtype;
 saved jsonb:='[]';
 stamp text;
 confirmed boolean:=false;
 dup boolean:=false;
 today date:=(now() at time zone 'Asia/Taipei')::date;
 summary jsonb;
begin
 if member is null or event_id is null or op is null then raise exception 'Missing identity'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ledger:'||member::text,0));
 insert into public.telegram_receipts(event_key) values(event_id) on conflict do nothing;
 if not found then return '{"status":"repeat"}'; end if;
 delete from public.telegram_pending_v10 where owner_id=member and expires<=now();
 if op in ('confirm','cancel') then
   delete from public.telegram_pending_v10 where owner_id=member and code=(task->>'code') returning payload into task;
   if not found then return '{"status":"expired"}'; end if;
   if op='cancel' then return '{"status":"cancelled"}'; end if;
   confirmed:=true;
   op:=task->>'action';
 end if;
 items:=task->'items';
 if op not in ('add','edit','undo') or jsonb_typeof(items) is distinct from 'array'
   or jsonb_array_length(items)>10 or (op='add' and jsonb_array_length(items)=0)
   or (op='edit' and jsonb_array_length(items)>1) then raise exception 'Invalid task'; end if;
 if op<>'add' then
   select * into tx from public.transactions where user_id=member and id=(task->>'id')::bigint for update;
   if not found then return '{"status":"stale"}'; end if;
   if confirmed and task->'original' is distinct from to_jsonb(tx) then return '{"status":"stale"}'; end if;
   if op='edit' and not confirmed then
     if jsonb_array_length(items)=0 then
       if task ? 'category' and ((task->>'category' in ('薪水','獎金','投資','禮金','其他收入')) <> (tx.type='income')) then
         return '{"status":"wrong_kind"}';
       end if;
       items:=jsonb_build_array(jsonb_build_object('kind',tx.type,'total',coalesce(task->>'amount',tx.amount::text),
         'category_name',coalesce(task->>'category',tx.category),'memo',coalesce(nullif(tx.description,''),tx.category),
         'day_recorded',tx.transaction_date));
     elsif task->>'keep_day'='true' then
       items:=jsonb_set(items,'{0,day_recorded}',to_jsonb(tx.transaction_date));
     end if;
   end if;
   task:=task||jsonb_build_object('original',tx,'items',items);
 end if;
 for item in select value from jsonb_array_elements(items) loop
   if coalesce(item->>'total','') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' or (item->>'total')::numeric<=0
      or coalesce(item->>'kind','') not in ('income','expense') or coalesce(length(item->>'memo'),0) not between 1 and 100
      or (item->>'day_recorded')::date is null or item->>'category_name' is null then raise exception 'Invalid entry'; end if;
   if exists(select 1 from public.transactions t where t.user_id=member and t.transaction_date=(item->>'day_recorded')::date
     and t.amount=(item->>'total')::numeric and t.type=item->>'kind' and lower(t.description)=lower(item->>'memo')
     and t.id is distinct from tx.id) then dup:=true; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(items) x group by x->>'day_recorded',lower(x->>'memo'),x->>'kind',(x->>'total')::numeric having count(*)>1)
   then dup:=true; end if;
 if not confirmed and (op<>'add' or jsonb_array_length(items)>1 or dup or task->'force_confirmation' = 'true'::jsonb) then
   insert into public.telegram_pending_v10(owner_id,payload) values(member,task) returning code into stamp;
   return jsonb_build_object('status','preview','code',stamp,'duplicate',dup,'task',task);
 end if;
 if op='undo' then
   delete from public.transactions where id=tx.id and user_id=member;
   saved:=jsonb_build_array(tx);
 else
   for item in select value from jsonb_array_elements(items) loop
     if op='add' then
       insert into public.transactions(user_id,amount,type,category,description,transaction_date)
       values(member,(item->>'total')::numeric,item->>'kind',item->>'category_name',item->>'memo',(item->>'day_recorded')::date)
       returning * into tx;
     else
       update public.transactions set amount=(item->>'total')::numeric,type=item->>'kind',category=item->>'category_name',
         description=case when task ? 'amount' or task ? 'category' then tx.description else item->>'memo' end,transaction_date=(item->>'day_recorded')::date
       where id=tx.id and user_id=member returning * into tx;
     end if;
     saved:=saved||jsonb_build_array(tx);
   end loop;
 end if;
 select jsonb_build_object(
   'today',coalesce(sum(amount) filter(where transaction_date=today and type='expense'),0),
   'month',coalesce(sum(amount) filter(where type='expense'),0),
   'today_income',coalesce(sum(amount) filter(where transaction_date=today and type='income'),0),
   'month_income',coalesce(sum(amount) filter(where type='income'),0))
   into summary from public.transactions where user_id=member and transaction_date>=date_trunc('month',today)::date
   and transaction_date<(date_trunc('month',today)+interval '1 month')::date;
 return jsonb_build_object('status','saved','action',op,'rows',saved,'summary',summary);
end;
$$;
revoke all on function public.telegram_ledger_v11(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.telegram_ledger_v11(uuid,text,jsonb) to service_role;
commit;
