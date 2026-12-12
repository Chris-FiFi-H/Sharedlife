begin;
create table public.telegram_asset_days (
 user_id uuid not null references auth.users(id) on delete cascade,
 category_id bigint not null references public.asset_categories(id) on delete cascade,
 day date not null,
 currency text not null check(currency in ('USD','TWD')),
 current_value numeric not null,
 cost numeric,
 exchange_rate numeric not null check(exchange_rate>0),
 updated_at timestamptz not null default now(),
 primary key(user_id,category_id,day)
);
alter table public.telegram_asset_days enable row level security;
revoke all on public.telegram_asset_days from public,anon,authenticated;
grant select,insert,update on public.telegram_asset_days to service_role;

create function public.telegram_assets_v9(member uuid, target text default null, edits jsonb default '[]', event_key_in text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 today date := (now() at time zone 'Asia/Taipei')::date;
 label text := coalesce(target,to_char(today,'YYYY-MM'));
 daily boolean := length(label)=10;
 d date;
 first_day date;
 next_month date;
 y int;
 m int;
 entry jsonb;
 snapshot jsonb := '[]';
 cat public.asset_categories%rowtype;
 monthly public.monthly_assets%rowtype;
 exact_day public.telegram_asset_days%rowtype;
 last_day date;
 last_source_day date;
 source record;
 prev public.monthly_assets%rowtype;
 v numeric;
 k numeric;
 rate numeric;
 cur text;
 version_key text;
 applied int := 0;
 sync_month boolean;
begin
 if member is null or label !~ '^[1-9][0-9]{3}-[0-9]{2}(-[0-9]{2})?$'
   or jsonb_typeof(edits) is distinct from 'array' or jsonb_array_length(edits)>250 then raise exception 'Invalid input'; end if;
 d := (case when daily then label else label||'-01' end)::date;
 first_day := date_trunc('month',d)::date;
 next_month := (first_day+interval '1 month')::date;
 y := extract(year from d); m := extract(month from d);
 if jsonb_array_length(edits)>0 then
   perform pg_advisory_xact_lock(hashtextextended('sharedlife.monthly_assets:'||member::text,0));
   if target is null or event_key_in is null or length(event_key_in)>150 then raise exception 'Missing event or date'; end if;
   insert into public.telegram_receipts(event_key) values ('asset:'||event_key_in) on conflict do nothing;
   if not found then return jsonb_build_object('duplicate',true); end if;
 end if;
 for cat in select * from public.asset_categories where user_id=member and is_active order by display_order,id loop
   select value into entry from jsonb_array_elements(edits) where value->>'id'=cat.id::text;
   if entry is not null then
     perform 1 from public.asset_categories where id=cat.id and user_id=member and is_active for share;
     if not found then raise exception 'Category changed'; end if;
     perform 1 from public.monthly_assets where user_id=member and category_id=cat.id and year=y and month=m for update;
   end if;
   select * into monthly from public.monthly_assets where user_id=member and category_id=cat.id and year=y and month=m;
   select * into exact_day from public.telegram_asset_days where daily and user_id=member and category_id=cat.id and day=d;
   select max(day) into last_day from public.telegram_asset_days where user_id=member and category_id=cat.id and day>=first_day and day<next_month;
   sync_month := not daily or last_day is null or d>=last_day;
   select * into prev from public.monthly_assets where user_id=member and category_id=cat.id
     and year=extract(year from first_day-1) and month=extract(month from first_day-1);
   -- A monthly balance has no known day. Only completed earlier months qualify.
   select * into source from (
     select a.year*100+a.month as ym,32 as ordinal, lpad(a.year::text,4,'0')||'-'||lpad(a.month::text,2,'0') as stamp,
            a.currency,a.current_value,a.cost,a.exchange_rate
     from public.monthly_assets a where a.user_id=member and a.category_id=cat.id and (a.year,a.month)<(y,m)
     union all
     select extract(year from t.day)::int*100+extract(month from t.day)::int,extract(day from t.day)::int,
       to_char(t.day,'YYYY-MM-DD'),t.currency,t.current_value,t.cost,t.exchange_rate
     from public.telegram_asset_days t where t.user_id=member and t.category_id=cat.id
       and t.day < case when daily then d else first_day end
   ) b order by ym desc,ordinal desc limit 1;
   if source.stamp is not null and length(source.stamp)=7 then
     -- Show an exact source date only if the last daily amount still matches the monthly balance.
     select max(t.day) into last_source_day from public.telegram_asset_days t
       where t.user_id=member and t.category_id=cat.id and to_char(t.day,'YYYY-MM')=source.stamp;
     if exists(select 1 from public.telegram_asset_days t where t.user_id=member and t.category_id=cat.id
       and t.day=last_source_day and (t.currency,t.current_value,t.cost,t.exchange_rate) is not distinct from
       (source.currency,source.current_value,source.cost,source.exchange_rate)) then
       source.stamp:=to_char(last_source_day,'YYYY-MM-DD');
     end if;
   end if;
   if daily then
     v:=exact_day.current_value; k:=exact_day.cost; rate:=exact_day.exchange_rate;
     cur:=coalesce(exact_day.currency,monthly.currency,cat.default_currency,'TWD');
   else
     v:=monthly.current_value; k:=monthly.cost; rate:=monthly.exchange_rate;
     cur:=coalesce(monthly.currency,cat.default_currency,'TWD');
   end if;
   if cur='TWD' then rate:=1; end if;
   version_key:=md5(jsonb_build_array(label,cat,monthly,exact_day,last_day,source)::text);
   if entry is not null then
     if entry->>'version' is distinct from version_key then raise exception 'Stale snapshot'; end if;
     if k is not null and entry->>'cost' is null then raise exception 'Missing cost'; end if;
     v:=(entry->>'value')::numeric; k:=(entry->>'cost')::numeric; rate:=(entry->>'rate')::numeric;
     if v is null or not(abs(v)<1e15) or rate is null or not(rate>0 and rate<100000)
       or (cur='TWD' and rate<>1) or (k is not null and not(k>=0 and k<1e15)) then raise exception 'Invalid asset'; end if;
     if daily then
       insert into public.telegram_asset_days(user_id,category_id,day,currency,current_value,cost,exchange_rate)
       values(member,cat.id,d,cur,v,k,rate)
       on conflict(user_id,category_id,day) do update set current_value=excluded.current_value,
           cost=excluded.cost,exchange_rate=excluded.exchange_rate,updated_at=now();
     end if;
     if sync_month then
       if monthly.id is null then
         insert into public.monthly_assets(user_id,category_id,year,month,currency,current_value,exchange_rate,cost)
          values(member,cat.id,y,m,cur,v,rate,k);
       else
         update public.monthly_assets set current_value=v,currency=cur,exchange_rate=rate,
          cost=coalesce(k,cost),updated_at=now() where id=monthly.id and user_id=member;
       end if;
     end if;
     applied:=applied+1;
   end if;
   snapshot:=snapshot||jsonb_build_array(jsonb_build_object(
     'id',cat.id::text,'name',cat.name,'section',cat.section,'currency',cur,'value',v::text,'cost',k::text,'rate',rate::text,
     'previous',prev.current_value::text,'previousCurrency',prev.currency,'previousRate',prev.exchange_rate::text,
     'source',case when source.stamp is not null and source.currency=cur then jsonb_build_object(
       'date',source.stamp,'value',source.current_value::text,'cost',source.cost::text,'rate',source.exchange_rate::text) end,
     'syncMonth',sync_month,'version',version_key));
 end loop;
 if applied<>jsonb_array_length(edits) then raise exception 'Unknown or repeated category'; end if;
 if applied>0 then return public.telegram_assets_v9(member,label); end if;
 return jsonb_build_object('period',label,'today',to_char(today,'YYYY-MM-DD'),'rows',snapshot);
end;
$$;
revoke all on function public.telegram_assets_v9(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.telegram_assets_v9(uuid,text,jsonb,text) to service_role;
commit;
