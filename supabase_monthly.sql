-- Sharedlife personal project. Replace project URL before using elsewhere.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create table if not exists public.telegram_monthly_jobs(
 period text not null,kind text not null check(kind in ('reminder','report')),
 ticket uuid unique not null default gen_random_uuid(),
 expires timestamptz not null default now()+interval '1 hour',
 state text not null default 'pending' check(state in ('pending','sending','sent','unknown')),
 primary key(period,kind)
);
alter table public.telegram_monthly_jobs enable row level security;
revoke all on public.telegram_monthly_jobs from public,anon,authenticated;
grant select,update on public.telegram_monthly_jobs to service_role;
select cron.schedule('sharedlife-monthly-taipei','0,10,20,30,40,50 1,12 * * *',$job$
do $dispatch$
declare
 local_time timestamp := now() at time zone 'Asia/Taipei';
 d date := local_time::date;
 p text;
 k text;
 t uuid;
begin
 if extract(day from d)=1 and extract(hour from local_time)=9 then
   k:='report'; p:=to_char(d-1,'YYYY-MM');
 elsif extract(day from d+1)=1 and extract(hour from local_time)=20 then
   k:='reminder'; p:=to_char(d,'YYYY-MM');
 else return;
 end if;
 insert into public.telegram_monthly_jobs(period,kind) values(p,k) on conflict do nothing;
 select ticket into t from public.telegram_monthly_jobs where period=p and kind=k and state='pending' and expires>now();
 if t is not null then
   perform net.http_post(url:='https://wempeuocofqeqmyktixc.supabase.co/functions/v1/telegram-ledger?monthly=1',
    body:=jsonb_build_object('ticket',t),timeout_milliseconds:=45000);
 end if;
end;
$dispatch$;
$job$);
commit;
select jobname,schedule,active from cron.job where jobname='sharedlife-monthly-taipei';
