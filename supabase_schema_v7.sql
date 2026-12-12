-- Apply after the asset tables exist and before deploying the updated app.
begin;

create or replace function public.replace_monthly_assets(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  inserted_count integer;
begin
  if owner_id is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Expected an array of assets' using errcode = '22023';
  end if;

  if jsonb_array_length(p_rows) = 0 then
    raise exception 'At least one asset is required' using errcode = '22023';
  end if;

  -- Serialize concurrent replacements for this account.
  perform pg_advisory_xact_lock(hashtextextended('sharedlife.monthly_assets:' || owner_id::text, 0));

  if exists (
    select 1
    from jsonb_populate_recordset(null::public.monthly_assets, p_rows) as row_data
    where not exists (
      select 1 from public.asset_categories as category
      where category.id = row_data.category_id and category.user_id = owner_id
    )
  ) then
    raise exception 'Asset categories must belong to the signed-in user' using errcode = '42501';
  end if;

  delete from public.monthly_assets as asset
  where asset.user_id = owner_id
    and (asset.year, asset.month) in (
      select row_data.year, row_data.month
      from jsonb_populate_recordset(null::public.monthly_assets, p_rows) as row_data
    );

  insert into public.monthly_assets (
    user_id, category_id, year, month, currency, exchange_rate, current_value, cost, notes
  )
  select owner_id, category_id, year, month, currency, exchange_rate, current_value, cost, notes
  from jsonb_populate_recordset(null::public.monthly_assets, p_rows);

  get diagnostics inserted_count = row_count;
  return inserted_count;
end;
$$;

revoke all on function public.replace_monthly_assets(jsonb) from public, anon;
grant execute on function public.replace_monthly_assets(jsonb) to authenticated;

commit;
