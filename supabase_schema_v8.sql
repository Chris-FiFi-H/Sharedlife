begin;
-- Only the authenticated webhook backend can supply a member.
create or replace function public.telegram_assets_v8(member uuid, edits jsonb default '[]', event_key_in text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  period date := date_trunc('month', now() at time zone 'Asia/Taipei')::date;
  y int := extract(year from period);
  m int := extract(month from period);
  prior date := (period - interval '1 month')::date;
  item jsonb;
  snapshot jsonb;
  cid bigint;
  v numeric;
  cost_in numeric;
  rate numeric;
  cur text;
  record_before public.monthly_assets%rowtype;
  cat public.asset_categories%rowtype;
begin
  if member is null or jsonb_typeof(edits) is distinct from 'array' or jsonb_array_length(edits)>250 then
    raise exception 'Invalid batch';
  end if;
  if jsonb_array_length(edits)>0 then
    perform pg_advisory_xact_lock(hashtextextended('sharedlife.monthly_assets:' || member::text, 0));
    if event_key_in is null or length(event_key_in)>150 then raise exception 'Missing event'; end if;
    insert into public.telegram_receipts(event_key) values ('asset:'||event_key_in)
      on conflict do nothing;
    if not found then return jsonb_build_object('duplicate',true); end if;
    for item in select value from jsonb_array_elements(edits) order by (value->>'id')::bigint loop
      cid := (item->>'id')::bigint;
      select * into strict cat from public.asset_categories where user_id=member and id=cid and is_active for share;
      select * into record_before from public.monthly_assets
        where user_id=member and category_id=cid and year=y and month=m for update;
      if item->>'version' is distinct from md5(period::text || to_jsonb(cat)::text ||
        case when record_before.id is null then 'null' else to_jsonb(record_before)::text end) then
        raise exception 'Stale snapshot';
      end if;
      cur := coalesce(record_before.currency,cat.default_currency,'TWD');
      v := (item->>'value')::numeric;
      rate := (item->>'rate')::numeric;
      cost_in := (item->>'cost')::numeric;
      if v is null or not (abs(v)<1e15) or rate is null or not (rate>0 and rate<100000)
        or (cur='TWD' and rate<>1) or (cost_in is not null and not (cost_in>=0 and cost_in<1e15))
        or (record_before.cost is not null and cost_in is null) then raise exception 'Invalid asset'; end if;
      if record_before.id is null then
        insert into public.monthly_assets(user_id,category_id,year,month,currency,current_value,exchange_rate,cost)
        values(member,cid,y,m,cur,v,rate,cost_in);
      else
        update public.monthly_assets set current_value=v, exchange_rate=rate,cost=cost_in,updated_at=now()
          where user_id=member and id=record_before.id;
      end if;
    end loop;
  end if;
  select jsonb_build_object('period',to_char(period,'YYYY-MM'),'rows',coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id::text,'name',c.name,'section',c.section,'currency',coalesce(a.currency,c.default_currency,'TWD'),
    'value',a.current_value::text,'rate',case when coalesce(a.currency,c.default_currency,'TWD')='TWD' then '1' else a.exchange_rate::text end,
    'cost',a.cost::text,'previous',p.current_value::text,'previousCurrency',p.currency,'previousRate',p.exchange_rate::text,
    'version',md5(period::text || to_jsonb(c)::text || coalesce(to_jsonb(a)::text,'null'))
    ) order by c.display_order,c.id),'[]'::jsonb)) into snapshot
    from public.asset_categories c
    left join public.monthly_assets a on a.user_id=member and a.category_id=c.id and a.year=y and a.month=m
    left join public.monthly_assets p on p.user_id=member and p.category_id=c.id and p.year=extract(year from prior) and p.month=extract(month from prior)
    where c.user_id=member and c.is_active;
  return snapshot;
end;
$$;
revoke all on function public.telegram_assets_v8(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.telegram_assets_v8(uuid,jsonb,text) to service_role;
commit;
