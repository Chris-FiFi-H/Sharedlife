import { createClient } from '@supabase/supabase-js';
import { nextMonth, taipeiToday } from './ledger.js';

export const demo = import.meta.env.MODE === 'demo';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
function isPublicKey(value) {
  if (value?.startsWith('sb_publishable_')) return true;
  try { return JSON.parse(atob(value.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon'; }
  catch { return false; }
}
export const client = !demo && url && isPublicKey(key) ? createClient(url, key) : null;
const fixture = [
  [48000, 'income', '薪水', '本月薪資', '01'],
  [13800, 'expense', '房租水電', '房租', '05'],
  [1680, 'expense', '交通', '交通月票', '08'],
  [2480, 'expense', '購物', '生活用品', '12'],
  [560, 'expense', '飲食', '週末聚餐', '16'],
  [180, 'expense', '飲食', '午餐', '18'],
];
const monthNow = taipeiToday().slice(0, 7);
let demoRows = fixture.map(([amount, type, category, description, day], index) => ({
  id: index + 1, amount, type, category, description, transaction_date: monthNow + '-' + day,
}));
let nextId = demoRows.length + 1;

export async function loadLedger(userId, month) {
  if (demo) return demoRows.filter((row) => row.transaction_date.startsWith(month))
    .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.id - a.id);
  const rows = [];
  const pageSize = 500;
  for (let from = 0;; from += pageSize) {
    const { data, error } = await client.from('transactions')
      .select('id,amount,type,category,description,transaction_date')
      .eq('user_id', userId).gte('transaction_date', month + '-01').lt('transaction_date', nextMonth(month) + '-01')
      .order('transaction_date', { ascending: false }).order('id', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function saveLedger(userId, values, id) {
  if (demo) {
    if (id == null) demoRows = [{ id: nextId++, ...values }, ...demoRows];
    else demoRows = demoRows.map((row) => row.id === id ? { id, ...values } : row);
    return;
  }
  const query = client.from('transactions');
  const result = await (id == null ? query.insert({ user_id: userId, ...values })
    : query.update(values).eq('user_id', userId).eq('id', id)).select('id').single();
  if (result.error) throw result.error;
}

export async function deleteLedger(userId, id) {
  if (demo) {
    demoRows = demoRows.filter((row) => row.id !== id);
    return;
  }
  const { error } = await client.from('transactions').delete().eq('user_id', userId).eq('id', id).select('id').single();
  if (error) throw error;
}
