-- =====================================================================
-- 記帳日誌 App - Schema v6:週期性收支(月薪/定期定額/月支出)
-- 在 Supabase Dashboard → SQL Editor 整份貼上,點 RUN
-- =====================================================================

create table if not exists public.recurring_flows (
  id bigint primary key generated always as identity,
  user_id uuid references auth.users on delete cascade not null,

  -- 基本資訊
  name text not null,                       -- 「月薪」、「0050 定期定額」、「房租」
  flow_type text not null check (flow_type in ('income', 'investment', 'expense')),
  amount numeric not null,                  -- 月額(投資/支出可填負數也可正數,顯示時統一)
  currency text default 'TWD' check (currency in ('TWD', 'USD')),
  exchange_rate numeric default 1,          -- USD 換 TWD 用

  -- 期間(都是月份精度)
  start_year int not null,
  start_month int not null check (start_month between 1 and 12),
  end_year int,                              -- NULL = 還在進行
  end_month int check (end_month between 1 and 12),

  -- 是否計入「預期月儲蓄」公式
  -- income / investment 預設 true,expense 預設 true(會被扣掉)
  is_active boolean default true,

  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_rf_user on recurring_flows (user_id);


-- ============ RLS ============
alter table public.recurring_flows enable row level security;

drop policy if exists "read_own_rf"   on public.recurring_flows;
drop policy if exists "insert_own_rf" on public.recurring_flows;
drop policy if exists "update_own_rf" on public.recurring_flows;
drop policy if exists "delete_own_rf" on public.recurring_flows;

-- 週期性收支屬於個人隱私,只有自己看得到
create policy "read_own_rf"
  on public.recurring_flows for select to authenticated
  using (auth.uid() = user_id);

create policy "insert_own_rf"
  on public.recurring_flows for insert to authenticated
  with check (auth.uid() = user_id);

create policy "update_own_rf"
  on public.recurring_flows for update to authenticated
  using (auth.uid() = user_id);

create policy "delete_own_rf"
  on public.recurring_flows for delete to authenticated
  using (auth.uid() = user_id);

-- =====================================================================
-- 用途說明:
--   income     : 例如月薪 80,000(填正數)
--   investment : 例如 0050 定期定額 10,000(填正數,代表「成本流入」)
--   expense    : 例如房租 15,000(填正數,系統會自動視為流出)
--
-- 預期月儲蓄 = sum(income) - sum(expense)
-- 預期月資產增加 = 預期月儲蓄 (投資累積算成本,不額外扣)
-- 實際 vs 預期 差額 = 投資未實現損益 + 額外收支
-- =====================================================================
