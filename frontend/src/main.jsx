import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { client, demo, loadLedger, saveLedger, deleteLedger } from './data.js';
import { categories, money, summarize, taipeiToday } from './ledger.js';
import './style.css';

function useSession() {
  const [session, setSession] = useState(demo ? { user: { id: 'demo' } } : undefined);
  useEffect(() => {
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_, value) => setSession(value));
    return () => subscription.unsubscribe();
  }, []);
  return session;
}

function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      const { error: failure } = await client.auth.signInWithPassword({ email: form.get('email'), password: form.get('password') });
      if (failure) setError('登入失敗，請確認電子郵件與密碼後再試。');
    } catch {
      setError('登入服務暫時無法連線。');
    } finally { setBusy(false); }
  }
  return <main className="login-shell"><section className="paper login">
    <Brand/><h1>登入 Sharedlife</h1><p>使用你現有的 Sharedlife 帳號。</p>
    <form onSubmit={submit}>
      <label>電子郵件<input name="email" type="email" required autoComplete="username"/></label>
      <label>密碼<input name="password" type="password" required autoComplete="current-password"/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? '登入中…' : '登入'}</button>
    </form>
  </section></main>;
}

function Brand() {
  return <div className="brand"><span className="mark" aria-hidden="true">S</span>Sharedlife</div>;
}

function EntryForm({ initial, month, onSave, onCancel, onDelete, busy }) {
  const [type, setType] = useState(initial?.type || 'expense');
  const [category, setCategory] = useState(initial?.category || categories[type][0]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const options = [...new Set([...categories[type], category])];
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      type, category, amount: Number(form.get('amount')),
      description: String(form.get('description')).trim() || null,
      transaction_date: form.get('date'),
    }, initial?.id);
  }
  return <section className="paper editor" aria-labelledby="editor-title">
    <div className="section-head"><h2 id="editor-title">{initial ? '編輯記帳' : '新增記帳'}</h2>
      <button type="button" className="text-button" onClick={onCancel} disabled={busy}>關閉</button></div>
    <form onSubmit={submit}>
      <div className="fields">
        <label>類型<select value={type} onChange={(event) => {
          const value = event.target.value;
          setType(value); setCategory(categories[value][0]);
        }}><option value="expense">支出</option><option value="income">收入</option></select></label>
        <label>金額<input name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" inputMode="decimal" required defaultValue={initial?.amount}/></label>
        <label>分類<select value={category} onChange={(event) => setCategory(event.target.value)}>
          {options.map((name) => <option key={name}>{name}</option>)}
        </select></label>
        <label>日期<input name="date" type="date" required defaultValue={initial?.transaction_date || (taipeiToday().startsWith(month) ? taipeiToday() : month + '-01')}/></label>
      </div>
      <label>備註<input name="description" maxLength="100" defaultValue={initial?.description || ''}/></label>
      {confirmDelete ? <div className="form-actions" role="group" aria-label="確認刪除">
        <span>確定刪除這筆記帳？</span>
        <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>取消刪除</button>
        <button type="button" className="danger" disabled={busy} onClick={() => onDelete(initial.id)}>確認刪除</button>
      </div> : <div className="form-actions">
        <button className="primary" disabled={busy}>{busy ? '儲存中…' : '儲存'}</button>
        {initial && <button type="button" className="text-button" disabled={busy} onClick={() => setConfirmDelete(true)}>刪除這筆</button>}
      </div>}
    </form>
  </section>;
}

function Records({ rows, onEdit, title }) {
  return <section className="paper records">
    <div className="section-head"><h2>{title}</h2><span>{rows.length} 筆</span></div>
    {rows.length ? <ul>{rows.map((row) => <li key={row.id}>
      <button className="record" onClick={() => onEdit(row)}>
        <span className={'record-icon ' + row.type} aria-hidden="true">{row.type === 'income' ? '↙' : '↗'}</span>
        <span className="record-name"><strong>{row.description || row.category || '未分類'}</strong>
          <small>{row.category || '未分類'} · {row.transaction_date}</small></span>
        <strong className={'amount ' + row.type}>{row.type === 'income' ? '+' : '−'}{money(row.amount)}</strong>
        <span aria-hidden="true" className="chevron">›</span>
      </button>
    </li>)}</ul> : <p className="empty">目前沒有符合條件的記帳。</p>}
  </section>;
}

function Spend({ groups, expense }) {
  const colors = ['#9d5b42', '#ce936c', '#8a7993', '#647683', '#a78c74'];
  return <section className="paper spend">
    <div className="section-head"><h2>支出分布</h2></div>
    {groups.length ? <ul>{groups.map(([name, value], index) => <li key={name}>
      <div><span>{name}</span><strong>NT$ {money(value)}</strong></div>
      <progress aria-label={name + '占總支出比例'} max={expense} value={value}
        style={{ '--bar': colors[index % colors.length] }}/>
    </li>)}</ul> : <p className="empty">這個月份還沒有支出。</p>}
  </section>;
}

const legacyBase = 'https://sharedlife-fifi.streamlit.app/';
const legacyPages = ['資產模板', '圖表分析', '收支與預測', '我的日誌', '公開總覽'];

function LegacyLinks() {
  return <section className="paper legacy" aria-labelledby="legacy-title">
    <div className="section-head"><h2 id="legacy-title">原站功能</h2></div>
    <p>這些功能仍在原版 Sharedlife。開啟後可能需要登入原站。</p>
    <ul>{legacyPages.map((name) => <li key={name}>
      <a href={new URL(encodeURIComponent(name), legacyBase).href} target="_blank" rel="noopener noreferrer">
        {name}<span aria-hidden="true">↗</span>
      </a>
    </li>)}</ul>
    <a className="all-records" href={legacyBase} target="_blank" rel="noopener noreferrer">前往原站首頁 ↗</a>
  </section>;
}

function Dashboard({ session }) {
  const [route, setRoute] = useState(location.hash === '#ledger' ? 'ledger' : 'home');
  const [month, setMonth] = useState(taipeiToday().slice(0, 7));
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [editor, setEditor] = useState(null);
  const [snapshot, setSnapshot] = useState({ key: '', rows: [] });
  const [revision, refresh] = useState(0);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const userId = session.user.id;
  const snapshotKey = userId + ':' + month + ':' + revision;
  useEffect(() => {
    const onRoute = () => setRoute(location.hash === '#ledger' ? 'ledger' : 'home');
    addEventListener('hashchange', onRoute);
    return () => removeEventListener('hashchange', onRoute);
  }, []);
  useEffect(() => {
    let current = true;
    loadLedger(userId, month).then((rows) => {
      if (current) setSnapshot({ key: snapshotKey, rows });
    }).catch(() => {
      if (current) setSnapshot({ key: snapshotKey, rows: [], error: true });
    });
    return () => { current = false; };
  }, [userId, month, snapshotKey]);
  const ready = snapshot.key === snapshotKey && !snapshot.error;
  const rows = ready ? snapshot.rows : [];
  const summary = summarize(rows);
  const filtered = rows.filter((row) => (kind === 'all' || row.type === kind) &&
    (row.description + ' ' + row.category).toLowerCase().includes(query.trim().toLowerCase()));
  function edit(row) {
    setFailure(''); setNotice('');
    setEditor(row || {});
    location.hash = 'ledger';
    if (route === 'ledger') window.scrollTo({ top: 0 });
  }
  async function mutate(operation, success) {
    if (busy) return;
    setBusy(true); setFailure('');
    try {
      await operation();
      setEditor(null);
      setNotice(success);
      refresh((value) => value + 1);
    } catch {
      setFailure('無法完成操作。請重新整理確認帳目後再試。');
    } finally { setBusy(false); }
  }
  return <div className="shell">
    <aside className="side">
      <Brand/>
      <nav aria-label="主選單">
        <a href="#home" aria-current={route === 'home' ? 'page' : undefined}><span aria-hidden="true">◫</span> 財務首頁</a>
        <a href="#ledger" aria-current={route === 'ledger' ? 'page' : undefined}><span aria-hidden="true">≡</span> 我的記帳</a>
      </nav>
      {!demo && <button className="sign-out" onClick={async () => {
        const { error } = await client.auth.signOut();
        if (error) setFailure('目前無法登出，請重試。');
      }}>登出</button>}
    </aside>
    <main className="content">
      {demo && <div className="demo">示範資料 · 此預覽不連接正式帳本</div>}
      <header className="masthead">
        <div><h1>{route === 'home' ? '財務首頁' : '我的記帳'}</h1>
          <p>{route === 'home' ? '掌握每月收支與最近記錄。' : '新增、篩選或修改你的收支記錄。'}</p></div>
        <button className="primary" onClick={() => edit(null)} disabled={busy}>＋ 新增記帳</button>
      </header>
      {notice && <p className="notice" role="status">{notice}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {route === 'ledger' && editor && <EntryForm key={editor.id ?? 'new'} initial={editor.id != null ? editor : null}
        month={month} busy={busy} onCancel={() => { setEditor(null); setFailure(''); }}
        onSave={(values, id) => mutate(async () => {
          await saveLedger(userId, values, id);
          setMonth(values.transaction_date.slice(0, 7));
          setKind('all'); setQuery('');
        }, '已儲存記帳。')}
        onDelete={(id) => mutate(() => deleteLedger(userId, id), '已刪除記帳。')}/>}
      <div className="filter-bar">
        <label>帳目月份<input type="month" aria-label="帳目月份" value={month} onChange={(event) => {
          if (/^\d{4}-\d{2}$/.test(event.target.value)) setMonth(event.target.value);
        }}/></label>
        {route === 'ledger' && <>
          <label>收支類型<select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="all">全部</option><option value="expense">支出</option><option value="income">收入</option>
          </select></label>
          <label>搜尋<input type="search" value={query} placeholder="備註或分類" onChange={(event) => setQuery(event.target.value)}/></label>
        </>}
      </div>
      {!ready ? snapshot.key !== snapshotKey ? <p role="status">載入帳目…</p> :
        <p className="error" role="alert">帳目載入失敗。 <button onClick={() => refresh((value) => value + 1)}>重試</button></p>
        : route === 'home' ? <>
          <section className="metrics" aria-label="收支摘要">
            {[['本月結餘', 'balance'], ['總收入', 'income'], ['總支出', 'expense']].map(([label, field]) =>
              <article className={'metric ' + field} key={field}><span>{label}</span><strong><small>NT$</small> {money(summary[field])}</strong></article>)}
          </section>
          <div className="overview"><Records rows={rows.slice(0, 5)} title="最近記帳" onEdit={edit}/>
            <Spend groups={summary.groups} expense={summary.expense}/></div>
          <a className="all-records" href="#ledger">查看全部記帳 →</a>
          <LegacyLinks/>
        </> : <Records rows={filtered} title="記帳明細" onEdit={edit}/>}
    </main>
  </div>;
}

function App() {
  const session = useSession();
  if (!client && !demo) return <main className="login-shell"><section className="paper login">
    <Brand/><h1>網站尚未設定</h1><p>管理者需設定 Supabase 網址與公開金鑰。</p>
  </section></main>;
  if (session === undefined) return <main className="login-shell"><p role="status">載入登入狀態…</p></main>;
  return session ? <Dashboard key={session.user.id} session={session}/> : <Login/>;
}

createRoot(document.getElementById('root')).render(<App/>);
