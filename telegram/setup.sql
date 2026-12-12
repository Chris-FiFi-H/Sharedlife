begin;
create table if not exists public.telegram_receipts (
  event_key text primary key,
  created_at timestamptz not null default now()
);
alter table public.telegram_receipts enable row level security;
revoke all on public.telegram_receipts from public, anon, authenticated;
grant insert, select on public.telegram_receipts to service_role;

create or replace function public.record_telegram(
  event text, member uuid, total numeric, kind text, category_name text,
  memo text, day_recorded date
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.telegram_receipts(event_key) values(event)
  on conflict do nothing;
  if not found then return false; end if;
  insert into public.transactions(user_id,amount,type,category,description,transaction_date)
  values(member,total,kind,category_name,memo,day_recorded);
  return true;
end;
$$;
revoke all on function public.record_telegram(text,uuid,numeric,text,text,text,date)
from public, anon, authenticated;
grant execute on function public.record_telegram(text,uuid,numeric,text,text,text,date)
to service_role;
commit;
