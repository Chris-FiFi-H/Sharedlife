export const categories = {
  expense: ['飲食', '交通', '娛樂', '購物', '房租水電', '醫療', '教育', '其他支出'],
  income: ['薪水', '獎金', '投資', '禮金', '其他收入'],
};

export function taipeiToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date());
}

export function nextMonth(month) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
}

export const money = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 }).format;

export function summarize(rows) {
  const summary = { income: 0, expense: 0, groups: new Map() };
  for (const row of rows) {
    const cents = Math.round(Number(row.amount) * 100);
    summary[row.type] += cents;
    if (row.type === 'expense') {
      const category = row.category || '未分類';
      summary.groups.set(category, (summary.groups.get(category) || 0) + cents);
    }
  }
  return {
    income: summary.income / 100,
    expense: summary.expense / 100,
    balance: (summary.income - summary.expense) / 100,
    groups: [...summary.groups].sort((a, b) => b[1] - a[1]).map(([name, cents]) => [name, cents / 100]),
  };
}
