import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { clearSession, getUser, setSession } from './auth-store.js';

export default function ChatApp() {
  const [user, setUser] = useState(getUser());
  const [username, setUsername] = useState('alice');
  const [password, setPassword] = useState('alice123');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notifs, setNotifs] = useState([]);
  const [pending, setPending] = useState([]);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const bottomRef = useRef(null);

  const flash = (m) => {
    setToast(m);
    setTimeout(() => setToast(''), 2800);
  };

  const loadSide = async () => {
    const [n, a] = await Promise.all([api.notifications(), api.listApprovals()]);
    setNotifs(n.notifications || []);
    setPending(
      (a.instances || []).filter(
        (i) => i.status === 'pending' && i.currentAssigneeId === getUser()?.id,
      ),
    );
  };

  const loadChat = async () => {
    const h = await api.chatHistory();
    setMessages(h.messages || []);
  };

  useEffect(() => {
    if (!user) return;
    Promise.all([loadChat(), loadSide()]).catch((e) => setErr(e.message));
    const t = setInterval(() => {
      loadSide().catch(() => {});
    }, 8000);
    return () => clearInterval(t);
  }, [user?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const doLogin = async (e) => {
    e?.preventDefault();
    setErr('');
    try {
      const r = await api.login(username, password);
      setSession(r.token, r.user);
      setUser(r.user);
      flash(`欢迎，${r.user.displayName}`);
    } catch (ex) {
      setErr(ex.message);
    }
  };

  const doLogout = async () => {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    clearSession();
    setUser(null);
    setMessages([]);
  };

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setInput('');
    setBusy(true);
    setMessages((m) => [
      ...m,
      { id: `local-${Date.now()}`, role: 'user', content: q },
    ]);
    try {
      const r = await api.chat(q);
      setMessages((m) => [
        ...m,
        {
          id: `local-a-${Date.now()}`,
          role: 'assistant',
          content: r.reply,
          meta: {
            retrieval: r.retrieval,
            cacheHit: r.cacheHit,
          },
        },
      ]);
      await loadSide();
    } catch (ex) {
      setMessages((m) => [
        ...m,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: `出错了：${ex.message}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const act = async (id, action) => {
    try {
      await api.approvalAction(id, action, action === 'approve' ? '同意' : '驳回');
      flash(action === 'approve' ? '已通过并流转/结束' : '已驳回');
      await loadSide();
    } catch (ex) {
      flash(ex.message);
    }
  };

  if (!user) {
    return (
      <div className="chat-login">
        <form className="chat-login-card" onSubmit={doLogin}>
          <h1>知策 · 员工聊天</h1>
          <p className="muted">登录后可问答制度，并接收审批提醒。</p>
          <label>
            账号
            <input value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label>
            密码
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {err ? <p className="err">{err}</p> : null}
          <button type="submit" className="btn primary">
            登录
          </button>
          <p className="muted" style={{ fontSize: 12 }}>
            演示：alice/alice123（员工）· bob/bob123（上级）· hr/hr123 · admin/admin123
          </p>
          <a href="#/">返回管理后台</a>
        </form>
      </div>
    );
  }

  const unread = notifs.filter((n) => !n.read).length;

  return (
    <div className="chat-shell">
      {toast ? <div className="toast">{toast}</div> : null}
      <aside className="chat-side">
        <div className="chat-side-head">
          <strong>{user.displayName}</strong>
          <span className="pill">{user.role}</span>
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <a className="btn" href="#/">
            后台
          </a>
          <button type="button" className="btn" onClick={doLogout}>
            退出
          </button>
        </div>
        <h3>提醒 {unread ? <span className="pill ok">{unread}</span> : null}</h3>
        <div className="chat-notif-list">
          {notifs.slice(0, 12).map((n) => (
            <div key={n.id} className={`chat-notif ${n.read ? '' : 'unread'}`}>
              <strong>{n.title}</strong>
              <div className="muted">{n.body}</div>
            </div>
          ))}
          {!notifs.length ? <p className="muted">暂无提醒</p> : null}
        </div>
        <button
          type="button"
          className="btn"
          style={{ marginTop: 8 }}
          onClick={() =>
            api
              .markNotificationsRead([])
              .then(() => loadSide())
              .catch((e) => flash(e.message))
          }
        >
          全部标为已读
        </button>
        <h3 style={{ marginTop: 20 }}>待我审批</h3>
        {pending.map((p) => (
          <div key={p.id} className="chat-notif">
            <strong>{p.title}</strong>
            <div className="muted">{p.detail}</div>
            <div className="row" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="btn primary"
                onClick={() => act(p.id, 'approve')}
              >
                通过
              </button>
              <button type="button" className="btn danger" onClick={() => act(p.id, 'reject')}>
                驳回
              </button>
            </div>
          </div>
        ))}
        {!pending.length ? <p className="muted">没有待办</p> : null}
        <p className="muted" style={{ marginTop: 16, fontSize: 12 }}>
          试试发送：「申请请假 明天下午事假」会自动建单并推送给上级。
        </p>
      </aside>
      <main className="chat-main">
        <header className="chat-main-head">
          <h1>知策助手</h1>
          <p className="muted">公司知识问答 · 审批提醒一体化</p>
        </header>
        <div className="chat-msgs">
          {messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${m.role}`}>
              <div className="chat-bubble-body">{m.content}</div>
              {m.meta?.retrieval?.length ? (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  依据：{m.meta.retrieval.map((h) => h.title || h).join('、')}
                </div>
              ) : null}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        <div className="chat-input-row">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="问制度，或发送「申请请假 …」"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button type="button" className="btn primary" disabled={busy} onClick={send}>
            {busy ? '…' : '发送'}
          </button>
        </div>
      </main>
    </div>
  );
}
