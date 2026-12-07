import { useEffect, useState } from 'react';
import { api } from './api.js';
import { clearSession, getUser, setSession } from './auth-store.js';

function Tip({ children }) {
  return <div className="tip">{children}</div>;
}

function AdminGate({ toast, children }) {
  const [user, setUser] = useState(getUser());
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');

  if (user?.role === 'admin') return children({ user, setUser });

  return (
    <div className="panel">
      <h3>管理员登录</h3>
      <p className="muted">账号 / 审批 / 开箱 / 巡检 CI 需要 admin。默认 admin / admin123</p>
      <div className="field">
        <label>用户名</label>
        <input value={username} onChange={(e) => setUsername(e.target.value)} />
      </div>
      <div className="field">
        <label>密码</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button
        type="button"
        className="btn primary"
        onClick={() =>
          api
            .login(username, password)
            .then((r) => {
              if (r.user.role !== 'admin') {
                toast('请使用管理员账号');
                return;
              }
              setSession(r.token, r.user);
              setUser(r.user);
              toast(`已登录 ${r.user.displayName}`);
            })
            .catch((e) => toast(e.message))
        }
      >
        登录
      </button>
    </div>
  );
}

export function UsersPage({ toast }) {
  return (
    <AdminGate toast={toast}>
      {({ setUser }) => <UsersInner toast={toast} onLogout={() => {
        clearSession();
        setUser(null);
        api.logout().catch(() => {});
      }} />}
    </AdminGate>
  );
}

function UsersInner({ toast, onLogout }) {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({
    username: '',
    displayName: '',
    role: 'user',
    password: '',
  });

  const load = () =>
    api
      .listUsers()
      .then((r) => setUsers(r.users || []))
      .catch((e) => toast(e.message));

  useEffect(() => {
    load();
  }, []);

  return (
    <section>
      <h1 className="page-title">账号管理</h1>
      <p className="page-desc">登录账号用于聊天端身份与审批节点推送。</p>
      <Tip>
        角色：admin 管后台；user 员工提问；approver 审批人。节点上的
        assigneeUsername 必须对应用户名。
      </Tip>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn" onClick={load}>
          刷新
        </button>
        <button type="button" className="btn" onClick={onLogout}>
          退出登录
        </button>
        <a className="btn" href="#/chat">
          打开聊天端
        </a>
      </div>
      <div className="panel">
        <h3>新建账号</h3>
        <div className="row">
          <input
            placeholder="用户名"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
          <input
            placeholder="显示名"
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          />
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
          >
            <option value="user">user</option>
            <option value="approver">approver</option>
            <option value="admin">admin</option>
          </select>
          <input
            placeholder="初始密码"
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              api
                .createUser(form)
                .then(() => {
                  toast('已创建');
                  setForm({
                    username: '',
                    displayName: '',
                    role: 'user',
                    password: '',
                  });
                  return load();
                })
                .catch((e) => toast(e.message))
            }
          >
            创建
          </button>
        </div>
      </div>
      <div className="panel">
        {users.map((u) => (
          <div className="fail-block" key={u.id}>
            <div className="row">
              <strong>
                {u.displayName}（{u.username}）
              </strong>
              <span className="pill">{u.role}</span>
              <span className="pill">{u.enabled ? '启用' : '停用'}</span>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  api
                    .updateUser(u.id, { enabled: !u.enabled })
                    .then(() => load())
                    .catch((e) => toast(e.message))
                }
              >
                {u.enabled ? '停用' : '启用'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const password = window.prompt('新密码');
                  if (!password) return;
                  api
                    .updateUser(u.id, { password })
                    .then(() => toast('密码已更新'))
                    .catch((e) => toast(e.message));
                }}
              >
                改密
              </button>
              <select
                value={u.role}
                onChange={(e) =>
                  api
                    .updateUser(u.id, { role: e.target.value })
                    .then(() => load())
                    .catch((ex) => toast(ex.message))
                }
              >
                <option value="user">user</option>
                <option value="approver">approver</option>
                <option value="admin">admin</option>
              </select>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ApprovalAdminPage({ toast }) {
  return (
    <AdminGate toast={toast}>
      {() => <ApprovalInner toast={toast} />}
    </AdminGate>
  );
}

function ApprovalInner({ toast }) {
  const [flows, setFlows] = useState([]);
  const [intro, setIntro] = useState('');
  const [instances, setInstances] = useState([]);

  const load = async () => {
    const [f, a] = await Promise.all([
      api.listApprovalFlows(),
      api.listApprovals().catch(() => ({ instances: [] })),
    ]);
    setFlows(f.flows || []);
    setIntro(f.intro || '');
    setInstances(a.instances || []);
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  return (
    <section>
      <h1 className="page-title">审批流</h1>
      <p className="page-desc">{intro}</p>
      <Tip>
        改节点 <code>assigneeUsername</code> 为公司真实账号；员工在聊天端说「申请请假…」或后台建单，会推送到负责人提醒。
      </Tip>
      {flows.map((f, fi) => (
        <div className="panel" key={f.id}>
          <div className="row">
            <strong>{f.name}</strong>
            <span className="pill">{f.id}</span>
            <label>
              <input
                type="checkbox"
                checked={f.enabled !== false}
                onChange={(e) => {
                  const next = [...flows];
                  next[fi] = { ...f, enabled: e.target.checked };
                  setFlows(next);
                }}
              />{' '}
              启用
            </label>
          </div>
          <p className="muted">{f.intro}</p>
          {(f.nodes || []).map((n, ni) => (
            <div className="row" key={n.id} style={{ marginBottom: 8 }}>
              <span>{n.label}</span>
              <input
                value={n.assigneeUsername || ''}
                placeholder="负责人用户名"
                onChange={(e) => {
                  const next = structuredClone(flows);
                  next[fi].nodes[ni].assigneeUsername = e.target.value;
                  setFlows(next);
                }}
              />
            </div>
          ))}
        </div>
      ))}
      <div className="row">
        <button
          type="button"
          className="btn primary"
          onClick={() =>
            api
              .saveApprovalFlows(flows)
              .then(() => toast('审批流已保存'))
              .catch((e) => toast(e.message))
          }
        >
          保存审批流
        </button>
        <button type="button" className="btn" onClick={() => load()}>
          刷新单据
        </button>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <h3>最近单据</h3>
        {instances.slice(0, 15).map((i) => (
          <div className="fail-block" key={i.id}>
            <div className="row">
              <strong>{i.title}</strong>
              <span className="pill">{i.status}</span>
              <span className="muted">
                当前：{i.currentAssigneeName || '-'}
              </span>
            </div>
            <div className="muted">{i.detail}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OnboardPage({ toast }) {
  return (
    <AdminGate toast={toast}>
      {() => <OnboardInner toast={toast} />}
    </AdminGate>
  );
}

function OnboardInner({ toast }) {
  const [presets, setPresets] = useState(null);
  const [promptPreset, setPromptPreset] = useState('zhice');
  const [pipelinePreset, setPipelinePreset] = useState('rag-basic');
  const [productName, setProductName] = useState('知策');
  const [result, setResult] = useState(null);

  useEffect(() => {
    api
      .onboardPresets()
      .then(setPresets)
      .catch((e) => toast(e.message));
  }, []);

  return (
    <section>
      <h1 className="page-title">开箱预设</h1>
      <p className="page-desc">
        一键套用 Prompt + 召回流程；随后只需导入知识库、改审批人，即可给员工用聊天端。
      </p>
      <Tip>{presets?.tip}</Tip>
      <div className="panel">
        <div className="field">
          <label>产品名</label>
          <input value={productName} onChange={(e) => setProductName(e.target.value)} />
        </div>
        <div className="field">
          <label>Prompt 预设</label>
          <select value={promptPreset} onChange={(e) => setPromptPreset(e.target.value)}>
            {Object.entries(presets?.prompts || {}).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} — {v.tip}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>业务流程预设</label>
          <select
            value={pipelinePreset}
            onChange={(e) => setPipelinePreset(e.target.value)}
          >
            {Object.entries(presets?.pipelines || {}).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} — {v.tip}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="btn primary"
          onClick={() =>
            api
              .onboardApply({ promptPreset, pipelinePreset, productName })
              .then((r) => {
                setResult(r);
                toast('开箱配置已应用');
              })
              .catch((e) => toast(e.message))
          }
        >
          一键应用
        </button>
      </div>
      {result?.nextSteps && (
        <div className="panel">
          <h3>接下来</h3>
          <ol>
            {result.nextSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <a className="btn primary" href="#/chat">
            打开员工聊天端
          </a>
        </div>
      )}
    </section>
  );
}

export function InspectCiPage({ toast }) {
  return (
    <AdminGate toast={toast}>
      {() => <InspectInner toast={toast} />}
    </AdminGate>
  );
}

function InspectInner({ toast }) {
  const [insp, setInsp] = useState(null);
  const [jobId, setJobId] = useState(null);
  const [job, setJob] = useState(null);

  const load = () =>
    api
      .getInspect()
      .then(setInsp)
      .catch((e) => toast(e.message));

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!jobId) return undefined;
    const t = setInterval(() => {
      api
        .getJob(jobId)
        .then((j) => {
          setJob(j);
          if (j.status === 'done' || j.status === 'error') {
            clearInterval(t);
            load();
          }
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(t);
  }, [jobId]);

  if (!insp) return <p className="muted">加载中…</p>;

  return (
    <section>
      <h1 className="page-title">在线巡检 · CI</h1>
      <p className="page-desc">定时冒烟/全量评测，并一键落盘 GitHub Actions 工作流。</p>
      <div className="panel">
        <h3>在线巡检</h3>
        <label>
          <input
            type="checkbox"
            checked={!!insp.enabled}
            onChange={(e) => setInsp({ ...insp, enabled: e.target.checked })}
          />{' '}
          启用定时巡检（本机进程内）
        </label>
        <div className="slider-row" style={{ marginTop: 12 }}>
          <label>间隔（分钟）</label>
          <input
            type="range"
            min={5}
            max={240}
            step={5}
            value={insp.intervalMin || 60}
            onChange={(e) =>
              setInsp({ ...insp, intervalMin: Number(e.target.value) })
            }
          />
          <div className="val">{insp.intervalMin}</div>
        </div>
        <div className="field">
          <label>模式</label>
          <select
            value={insp.mode || 'smoke'}
            onChange={(e) => setInsp({ ...insp, mode: e.target.value })}
          >
            <option value="smoke">冒烟</option>
            <option value="full">全量</option>
          </select>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              api
                .saveInspect(insp)
                .then((r) => {
                  setInsp(r);
                  toast('巡检配置已保存');
                })
                .catch((e) => toast(e.message))
            }
          >
            保存巡检
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              api
                .runInspect(insp.mode)
                .then((r) => {
                  setJobId(r.jobId);
                  toast('巡检已开始');
                })
                .catch((e) => toast(e.message))
            }
          >
            立即巡检一次
          </button>
        </div>
        <p className="muted">
          上次：{insp.lastRunAt || '无'} · 状态 {insp.lastStatus || '-'}
          {insp.lastSummary
            ? ` · 通过率 ${insp.lastSummary.rate}%`
            : ''}
        </p>
        {job && (
          <pre style={{ marginTop: 8 }}>
            {job.status} {job.summary ? JSON.stringify(job.summary) : job.error || ''}
          </pre>
        )}
      </div>
      <div className="panel">
        <h3>一键 CI</h3>
        <p className="muted">
          写入 <code>.github/workflows/zhice-eval-ci.yml</code>
          （手动/PR/推送 main；默认不含定时，避免占满 Actions）。
        </p>
        <div className="row">
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              api
                .installCi()
                .then((r) => toast(r.tip || `已写入 ${r.path}`))
                .catch((e) => toast(e.message))
            }
          >
            安装 CI 工作流
          </button>
          <a className="btn" href={api.ciTemplateUrl} download>
            下载 YAML
          </a>
        </div>
      </div>
    </section>
  );
}
