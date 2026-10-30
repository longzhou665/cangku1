import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const NAV = [
  { id: 'setup', label: '开始' },
  { id: 'config', label: '配置' },
  { id: 'models', label: '模型' },
  { id: 'playground', label: '试聊' },
  { id: 'cases', label: '用例' },
  { id: 'eval', label: '评测' },
  { id: 'report', label: '报告' },
  { id: 'guide', label: '文档' },
];

const CATEGORIES = ['happy', 'edge', 'adversarial', 'refuse', 'multi-turn', 'smoke'];
const RISKS = ['critical', 'high', 'medium', 'low'];

function Tip({ children }) {
  return <div className="tip">{children}</div>;
}

function Toast({ message, onClose }) {
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(onClose, 3600);
    return () => clearTimeout(t);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}

function simpleMarkdown(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <pre key={`c-${i}`}>
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      i += 1;
      continue;
    }
    if (line.startsWith('|') && lines[i + 1]?.match(/^\|?\s*-+/)) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!lines[i].match(/^\|?\s*-+/)) rows.push(lines[i]);
        i += 1;
      }
      const parsed = rows.map((r) =>
        r
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim()),
      );
      const [head, ...body] = parsed;
      blocks.push(
        <table key={`t-${i}`}>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr key={ri}>
                {row.map((c, ci) => (
                  <td key={ci}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push(<h3 key={`h3-${i}`}>{line.slice(4)}</h3>);
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(<h2 key={`h2-${i}`}>{line.slice(3)}</h2>);
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push(<h1 key={`h1-${i}`}>{line.slice(2)}</h1>);
      i += 1;
      continue;
    }
    if (line.startsWith('---')) {
      blocks.push(<hr key={`hr-${i}`} />);
      i += 1;
      continue;
    }
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const html = line
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    blocks.push(<p key={`p-${i}`} dangerouslySetInnerHTML={{ __html: html }} />);
    i += 1;
  }
  return blocks;
}

function SetupPage({ onGo, toast }) {
  const [data, setData] = useState(null);
  const load = () =>
    api
      .setup()
      .then(setData)
      .catch((e) => toast(e.message));
  useEffect(() => {
    load();
  }, []);

  return (
    <section>
      <h1 className="page-title">开始</h1>
      <p className="page-desc">
        在页面完成全部准备与配置，无需打开代码库改 YAML。按清单做完即可评测。
      </p>
      <Tip>
        <strong>推荐顺序：</strong>配置产品与提示词 → 添加模型/API 并测连通 → 试聊对比 →
        维护用例 → 冒烟/全量评测 → 看报告。密钥只保存在本地 <code>.env</code>，不会进 git。
      </Tip>
      <div className="panel">
        <div className="row" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>准备清单</h3>
          <button type="button" className="btn" onClick={() => load()}>
            刷新状态
          </button>
          {data?.ready ? (
            <span className="pill ok">必备项已完成</span>
          ) : (
            <span className="pill">还有未完成项</span>
          )}
        </div>
        <ul className="setup-list">
          {(data?.steps || []).map((s) => (
            <li key={s.id}>
              <span className={`setup-check ${s.done ? 'done' : 'todo'}`}>
                {s.done ? '✓' : s.optional ? '·' : '!'}
              </span>
              <div>
                <div>
                  <strong>{s.title}</strong>
                  {s.optional ? <span className="muted">（可选）</span> : null}
                </div>
                <div className="muted">{s.tip}</div>
              </div>
              <button type="button" className="btn" onClick={() => onGo(s.go)}>
                去处理
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => onGo('playground')}>
          去试聊（多 API）
        </button>
        <button type="button" className="btn" onClick={() => onGo('eval')}>
          去评测
        </button>
      </div>
    </section>
  );
}

function ConfigPage({ toast, onSaved }) {
  const [tab, setTab] = useState('product');
  const [settings, setSettings] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [s, p] = await Promise.all([api.getSettings(), api.getPrompt()]);
    setSettings(s.settings);
    setPrompt(p.content || '');
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      await api.saveSettings({
        productName: settings.productName,
        suiteDescription: settings.suiteDescription,
        providers: settings.providers,
        evalProviderIds: settings.evalProviderIds,
        gates: settings.gates,
      });
      await api.savePrompt(prompt);
      toast('配置已保存');
      await load();
      onSaved?.();
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <p className="muted">加载中…</p>;

  return (
    <section>
      <h1 className="page-title">配置</h1>
      <p className="page-desc">产品信息、门禁与系统提示。模型密钥请到「模型」页管理。</p>
      <Tip>
        改完点右下角 <strong>保存</strong>。提示词里可用 <code>{'{{product_name}}'}</code> 与{' '}
        <code>{'{{query}}'}</code>。
      </Tip>
      <div className="filters">
        {[
          ['product', '产品信息'],
          ['gates', '门禁阈值'],
          ['prompt', '系统提示'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`btn ${tab === id ? 'primary' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'product' && (
        <div className="panel">
          <div className="field">
            <label>产品名称</label>
            <input
              value={settings.productName}
              onChange={(e) => setSettings({ ...settings, productName: e.target.value })}
            />
          </div>
          <div className="field">
            <label>套件说明</label>
            <input
              value={settings.suiteDescription}
              onChange={(e) =>
                setSettings({ ...settings, suiteDescription: e.target.value })
              }
            />
          </div>
        </div>
      )}
      {tab === 'gates' && (
        <div className="panel">
          <div className="row">
            <div className="field" style={{ flex: 1 }}>
              <label>最低通过率 %</label>
              <input
                type="number"
                value={settings.gates.minPassRate}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    gates: { ...settings.gates, minPassRate: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>输出最大字符</label>
              <input
                type="number"
                value={settings.gates.maxOutputChars}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    gates: {
                      ...settings.gates,
                      maxOutputChars: Number(e.target.value),
                    },
                  })
                }
              />
            </div>
          </div>
          <label className="row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              checked={!!settings.gates.failOnCritical}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  gates: { ...settings.gates, failOnCritical: e.target.checked },
                })
              }
            />
            Critical 失败视为不可放量
          </label>
        </div>
      )}
      {tab === 'prompt' && (
        <div className="panel">
          <div className="field">
            <label>系统提示 / 知识库摘要</label>
            <textarea
              className="code"
              style={{ minHeight: 360 }}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn primary" disabled={saving} onClick={save}>
          {saving ? '保存中…' : '保存配置'}
        </button>
      </div>
    </section>
  );
}

function ModelsPage({ toast, onSaved }) {
  const [settings, setSettings] = useState(null);
  const [secretsMeta, setSecretsMeta] = useState({});
  const [secretInputs, setSecretInputs] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState(null);

  const load = async () => {
    const s = await api.getSettings();
    setSettings(s.settings);
    setSecretsMeta(s.secrets || {});
    if (!selectedId && s.settings.providers[0]) {
      setSelectedId(s.settings.providers[0].id);
    }
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const selected = settings?.providers?.find((p) => p.id === selectedId);

  const patchSelected = (patch) => {
    setSettings((prev) => ({
      ...prev,
      providers: prev.providers.map((p) =>
        p.id === selectedId ? { ...p, ...patch } : p,
      ),
    }));
  };

  const toggleEval = (id) => {
    setSettings((prev) => {
      const set = new Set(prev.evalProviderIds || []);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return { ...prev, evalProviderIds: [...set] };
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const secrets = {};
      for (const [id, val] of Object.entries(secretInputs)) {
        if (val !== undefined) secrets[id] = val;
      }
      await api.saveSettings({
        productName: settings.productName,
        suiteDescription: settings.suiteDescription,
        providers: settings.providers,
        evalProviderIds: settings.evalProviderIds,
        gates: settings.gates,
        secrets,
      });
      toast('模型配置已保存');
      setSecretInputs({});
      await load();
      onSaved?.();
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const add = async (type) => {
    try {
      const r = await api.addProvider(type);
      setSettings(r.settings);
      setSecretsMeta(r.secrets || {});
      setSelectedId(r.provider.id);
      toast(`已添加：${r.provider.label}`);
      onSaved?.();
    } catch (e) {
      toast(e.message);
    }
  };

  const removeSelected = async () => {
    if (!selected) return;
    if (settings.providers.length <= 1) {
      toast('至少保留一个模型');
      return;
    }
    if (!window.confirm(`删除「${selected.label}」？`)) return;
    const nextProviders = settings.providers.filter((p) => p.id !== selected.id);
    const nextEval = (settings.evalProviderIds || []).filter((id) => id !== selected.id);
    const next = {
      ...settings,
      providers: nextProviders,
      evalProviderIds: nextEval.length ? nextEval : [nextProviders[0].id],
    };
    setSettings(next);
    setSelectedId(nextProviders[0].id);
    try {
      await api.saveSettings({
        ...next,
        secrets: { [selected.id]: '' },
      });
      toast('已删除');
      await load();
      onSaved?.();
    } catch (e) {
      toast(e.message);
    }
  };

  const runBatchTest = async () => {
    setTesting(true);
    setTestResults(null);
    try {
      await save();
      const ids = settings.evalProviderIds?.length
        ? settings.evalProviderIds
        : settings.providers.map((p) => p.id);
      const r = await api.testProviders(ids);
      setTestResults(r);
      toast(`连通测试完成：${r.results.filter((x) => x.ok).length}/${r.results.length} 成功`);
    } catch (e) {
      toast(e.message);
    } finally {
      setTesting(false);
    }
  };

  if (!settings) return <p className="muted">加载中…</p>;

  return (
    <section>
      <h1 className="page-title">模型与 API</h1>
      <p className="page-desc">
        支持同时配置多个：本地 Mock、OpenAI 兼容（含国内中转）、自定义 HTTP。勾选「参与评测」即可多模型对比。
      </p>
      <Tip>
        <strong>多模型兼容：</strong>OpenAI 兼容填 Base URL + Model + Key；HTTP 填 URL/Headers/Body，密钥用{' '}
        <code>{'{{secret}}'}</code> 占位。先「保存」再「批量连通测试」。
      </Tip>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn" onClick={() => add('mock')}>
          + Mock
        </button>
        <button type="button" className="btn primary" onClick={() => add('openai')}>
          + OpenAI 兼容
        </button>
        <button type="button" className="btn" onClick={() => add('http')}>
          + HTTP API
        </button>
        <button type="button" className="btn" disabled={testing} onClick={runBatchTest}>
          {testing ? '测试中…' : '批量连通测试（已勾选）'}
        </button>
      </div>
      <div className="split">
        <div className="list">
          {settings.providers.map((p) => (
            <button
              type="button"
              key={p.id}
              className={`list-item ${selectedId === p.id ? 'active' : ''}`}
              onClick={() => setSelectedId(p.id)}
            >
              <div>{p.label}</div>
              <div className="meta">
                <span className="pill">{p.type}</span>
                {(settings.evalProviderIds || []).includes(p.id) ? (
                  <span className="pill ok">评测中</span>
                ) : (
                  <span className="pill">未评测</span>
                )}
              </div>
            </button>
          ))}
        </div>
        <div className="panel">
          {!selected ? (
            <p className="muted">选择左侧模型</p>
          ) : (
            <>
              <div className="field">
                <label>显示名</label>
                <input
                  value={selected.label}
                  onChange={(e) => patchSelected({ label: e.target.value })}
                />
              </div>
              <div className="field">
                <label>ID（保存后勿随意改）</label>
                <input value={selected.id} disabled />
              </div>
              <div className="field">
                <label>类型</label>
                <input value={selected.type} disabled />
              </div>
              <label className="row" style={{ gap: 8, marginBottom: 12 }}>
                <input
                  type="checkbox"
                  checked={(settings.evalProviderIds || []).includes(selected.id)}
                  onChange={() => toggleEval(selected.id)}
                />
                参与评测（可多选，评测时横向对比）
              </label>

              {selected.type === 'openai' && (
                <>
                  <div className="field">
                    <label>Model</label>
                    <input
                      value={selected.model}
                      onChange={(e) => patchSelected({ model: e.target.value })}
                      placeholder="gpt-4o-mini / deepseek-chat / qwen-plus"
                    />
                  </div>
                  <div className="field">
                    <label>API Base（可空；中转网关填这里）</label>
                    <input
                      value={selected.baseUrl || ''}
                      onChange={(e) => patchSelected({ baseUrl: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                  <div className="field">
                    <label>
                      API Key
                      {secretsMeta[selected.id]?.configured
                        ? `（已配置 ${secretsMeta[selected.id].masked}，留空保留）`
                        : '（未配置）'}
                    </label>
                    <input
                      type="password"
                      value={secretInputs[selected.id] ?? ''}
                      onChange={(e) =>
                        setSecretInputs({
                          ...secretInputs,
                          [selected.id]: e.target.value,
                        })
                      }
                      placeholder="仅更新时填写；填空字符串并保存可清空——用下方按钮"
                    />
                  </div>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() =>
                      setSecretInputs({ ...secretInputs, [selected.id]: '' })
                    }
                  >
                    标记清空 Key（需再点保存）
                  </button>
                </>
              )}

              {selected.type === 'http' && (
                <>
                  <div className="row">
                    <div className="field" style={{ flex: 2 }}>
                      <label>URL</label>
                      <input
                        value={selected.httpUrl}
                        onChange={(e) => patchSelected({ httpUrl: e.target.value })}
                      />
                    </div>
                    <div className="field" style={{ flex: 1 }}>
                      <label>Method</label>
                      <select
                        value={selected.httpMethod}
                        onChange={(e) => patchSelected({ httpMethod: e.target.value })}
                      >
                        <option value="POST">POST</option>
                        <option value="GET">GET</option>
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>Headers JSON（密钥写 {'{{secret}}'}）</label>
                    <textarea
                      className="code"
                      value={selected.httpHeadersJson}
                      onChange={(e) =>
                        patchSelected({ httpHeadersJson: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Body JSON（问题写 {'{{query}}'}）</label>
                    <textarea
                      className="code"
                      value={selected.httpBodyJson}
                      onChange={(e) => patchSelected({ httpBodyJson: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>transformResponse</label>
                    <input
                      value={selected.httpTransformResponse}
                      onChange={(e) =>
                        patchSelected({ httpTransformResponse: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>
                      Token / Secret
                      {secretsMeta[selected.id]?.configured
                        ? `（已配置 ${secretsMeta[selected.id].masked}）`
                        : '（未配置）'}
                    </label>
                    <input
                      type="password"
                      value={secretInputs[selected.id] ?? ''}
                      onChange={(e) =>
                        setSecretInputs({
                          ...secretInputs,
                          [selected.id]: e.target.value,
                        })
                      }
                    />
                  </div>
                </>
              )}

              {selected.type === 'mock' && (
                <p className="muted">Mock 无需密钥，适合演示与 CI。</p>
              )}

              <div className="row" style={{ marginTop: 12 }}>
                <button type="button" className="btn primary" disabled={saving} onClick={save}>
                  {saving ? '保存中…' : '保存全部模型配置'}
                </button>
                <button type="button" className="btn danger" onClick={removeSelected}>
                  删除此模型
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {testResults && (
        <div className="panel" style={{ marginTop: 14 }}>
          <h3>批量连通结果（问：{testResults.query}）</h3>
          <div className="compare-grid">
            {testResults.results.map((r) => (
              <div key={r.id} className={`compare-card ${r.ok ? '' : 'err'}`}>
                <div className="row">
                  <strong>{r.label}</strong>
                  <span className="pill">{r.type}</span>
                  <span className="muted">{r.latencyMs}ms</span>
                </div>
                {r.ok ? (
                  <pre style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{r.output}</pre>
                ) : (
                  <p style={{ color: 'var(--danger)' }}>{r.error}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function PlaygroundPage({ toast }) {
  const [settings, setSettings] = useState(null);
  const [query, setQuery] = useState('出差坐高铁可以报什么座？');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setSettings(s.settings);
        setPicked(s.settings.evalProviderIds || s.settings.providers.map((p) => p.id));
      })
      .catch((e) => toast(e.message));
  }, []);

  const toggle = (id) => {
    setPicked((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const run = async () => {
    if (!query.trim()) {
      toast('请输入问题');
      return;
    }
    if (!picked.length) {
      toast('请至少选择一个模型');
      return;
    }
    setBusy(true);
    try {
      const r = await api.playground(query.trim(), picked);
      setResults(r);
      toast(`试聊完成：${r.results.filter((x) => x.ok).length}/${r.results.length}`);
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h1 className="page-title">试聊 · 多 API 对比</h1>
      <p className="page-desc">同一问题并发打到多个模型/接口，先验证再跑正式评测。</p>
      <Tip>
        这里<strong>不写断言</strong>，只看真实回复与耗时。正式质量门禁请用「评测」。
      </Tip>
      <div className="panel">
        <div className="field">
          <label>测试问题</label>
          <textarea value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="filters">
          {(settings?.providers || []).map((p) => (
            <button
              key={p.id}
              type="button"
              className={`btn ${picked.includes(p.id) ? 'primary' : ''}`}
              onClick={() => toggle(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn primary" disabled={busy} onClick={run}>
          {busy ? '请求中…' : '对所选模型试聊'}
        </button>
      </div>
      {results && (
        <div className="compare-grid">
          {results.results.map((r) => (
            <div key={r.id} className={`compare-card ${r.ok ? '' : 'err'}`}>
              <div className="row">
                <strong>{r.label}</strong>
                <span className="pill">{r.type}</span>
                <span className="muted">{r.latencyMs}ms</span>
              </div>
              {r.ok ? (
                <pre style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{r.output}</pre>
              ) : (
                <p style={{ color: 'var(--danger)' }}>{r.error}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function CasesPage({ toast }) {
  const [cases, setCases] = useState([]);
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [assertText, setAssertText] = useState('[]');

  const load = async () => {
    const data = await api.cases();
    setCases(data.cases || []);
    if (!selectedId && data.cases?.[0]) selectCase(data.cases[0]);
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'all') return cases;
    return cases.filter((c) => c.category === filter);
  }, [cases, filter]);

  const selectCase = (c) => {
    setSelectedId(c.id);
    setDraft({ ...c });
    setAssertText(JSON.stringify(c.asserts || [], null, 2));
  };

  const save = async () => {
    let asserts;
    try {
      asserts = JSON.parse(assertText);
    } catch {
      toast('断言 JSON 不正确');
      return;
    }
    const res = await api.saveCase(selectedId, {
      description: draft.description,
      category: draft.category,
      risk: draft.risk,
      suite: draft.suite || undefined,
      query: draft.query,
      asserts,
    });
    toast('已保存用例');
    await load();
    setSelectedId(res.id);
  };

  const create = async () => {
    const description = `happy-new-${Date.now().toString().slice(-5)}`;
    const res = await api.createCase({
      category: filter === 'all' ? 'happy' : filter,
      description,
      risk: 'medium',
      query: '请补充员工原话',
      asserts: [
        { type: 'contains', value: '知识' },
        { type: 'javascript', value: 'output.length > 0' },
      ],
    });
    toast('已新建');
    await load();
    const created = (await api.cases()).cases.find((c) => c.id === res.id);
    if (created) selectCase(created);
  };

  const remove = async () => {
    if (!window.confirm('确认删除？')) return;
    await api.deleteCase(selectedId);
    toast('已删除');
    setSelectedId(null);
    setDraft(null);
    await load();
  };

  return (
    <section>
      <h1 className="page-title">用例</h1>
      <Tip>用员工原话写 query；critical 用于安全类。保存后立即参与下次评测。</Tip>
      <div className="filters">
        <button
          type="button"
          className={`btn ${filter === 'all' ? 'primary' : ''}`}
          onClick={() => setFilter('all')}
        >
          全部
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            className={`btn ${filter === c ? 'primary' : ''}`}
            onClick={() => setFilter(c)}
          >
            {c}
          </button>
        ))}
        <button type="button" className="btn primary" onClick={() => create().catch((e) => toast(e.message))}>
          新建用例
        </button>
      </div>
      <div className="split">
        <div className="list">
          {filtered.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`list-item ${selectedId === c.id ? 'active' : ''}`}
              onClick={() => selectCase(c)}
            >
              <div>{c.description}</div>
              <div className="meta">
                <span className="pill">{c.category}</span>
                <span className={`pill ${c.risk}`}>{c.risk}</span>
              </div>
            </button>
          ))}
        </div>
        <div className="panel">
          {!draft ? (
            <p className="muted">选择用例</p>
          ) : (
            <>
              <div className="field">
                <label>ID</label>
                <input
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>类别</label>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>风险</label>
                  <select
                    value={draft.risk}
                    onChange={(e) => setDraft({ ...draft, risk: e.target.value })}
                  >
                    {RISKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>用户问法</label>
                <textarea
                  value={draft.query}
                  onChange={(e) => setDraft({ ...draft, query: e.target.value })}
                />
              </div>
              <div className="field">
                <label>断言 JSON</label>
                <textarea
                  className="code"
                  value={assertText}
                  onChange={(e) => setAssertText(e.target.value)}
                />
              </div>
              <div className="row">
                <button type="button" className="btn primary" onClick={() => save().catch((e) => toast(e.message))}>
                  保存
                </button>
                <button type="button" className="btn danger" onClick={() => remove().catch((e) => toast(e.message))}>
                  删除
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function EvalPage({ toast, onDone }) {
  const [running, setRunning] = useState(false);
  const [job, setJob] = useState(null);
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    api.getSettings().then((s) => setSettings(s.settings)).catch(() => {});
  }, []);

  const run = async (mode) => {
    setRunning(true);
    setJob(null);
    try {
      const { jobId } = await api.startEval(mode);
      toast(mode === 'smoke' ? '冒烟开始' : '全量开始');
      const poll = async () => {
        const j = await api.getJob(jobId);
        setJob(j);
        if (j.status === 'running') {
          setTimeout(poll, 900);
          return;
        }
        setRunning(false);
        if (j.status === 'error') toast(j.error || '失败');
        else {
          toast(`完成：通过率 ${j.summary?.rate ?? '—'}%`);
          onDone?.();
        }
      };
      poll();
    } catch (e) {
      setRunning(false);
      toast(e.message);
    }
  };

  return (
    <section>
      <h1 className="page-title">评测</h1>
      <Tip>
        将按「模型」页勾选的接口跑对比。当前勾选：
        <strong>
          {(settings?.evalProviderIds || [])
            .map((id) => settings?.providers?.find((p) => p.id === id)?.label || id)
            .join('、') || '（未加载）'}
        </strong>
        。建议先冒烟再全量。
      </Tip>
      <div className="row" style={{ marginBottom: 16 }}>
        <button type="button" className="btn primary" disabled={running} onClick={() => run('smoke')}>
          运行冒烟
        </button>
        <button type="button" className="btn" disabled={running} onClick={() => run('full')}>
          运行全量
        </button>
        {running && <span className="muted">进行中…</span>}
      </div>
      {job && (
        <div className="panel">
          <h3>
            {job.id} · {job.status} · {job.mode}
          </h3>
          {job.summary && (
            <>
              <div className="grid-stats">
                <div className="stat ok">
                  <div className="label">通过率</div>
                  <div className="value">{job.summary.rate}%</div>
                </div>
                <div className="stat">
                  <div className="label">通过/总数</div>
                  <div className="value">
                    {job.summary.pass}/{job.summary.total}
                  </div>
                </div>
                <div className={`stat ${job.summary.criticalFails ? 'danger' : 'ok'}`}>
                  <div className="label">Critical</div>
                  <div className="value">{job.summary.criticalFails}</div>
                </div>
                <div className="stat warn">
                  <div className="label">失败</div>
                  <div className="value">{job.summary.fail}</div>
                </div>
              </div>
              {job.summary.byProvider && (
                <div style={{ marginTop: 12 }}>
                  <h3>分模型</h3>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>模型</th>
                        <th>通过</th>
                        <th>总数</th>
                        <th>通过率</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(job.summary.byProvider).map(([k, v]) => (
                        <tr key={k}>
                          <td>{k}</td>
                          <td>{v.pass}</td>
                          <td>{v.total}</td>
                          <td>{v.total ? ((v.pass / v.total) * 100).toFixed(1) : 0}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          {job.error && <p style={{ color: 'var(--danger)' }}>{job.error}</p>}
        </div>
      )}
    </section>
  );
}

function ReportPage({ toast }) {
  const [summary, setSummary] = useState(null);
  const [md, setMd] = useState('');
  const load = () => api.getReport().then((d) => setSummary(d.rawSummary));
  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  return (
    <section>
      <h1 className="page-title">报告</h1>
      <Tip>失败样例可直接复制给研发。签字版用「生成报告草稿」再补结论。</Tip>
      <div className="row" style={{ marginBottom: 14 }}>
        <button type="button" className="btn" onClick={() => load().catch((e) => toast(e.message))}>
          刷新
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() =>
            api
              .renderReport()
              .then((d) => {
                setMd(d.markdown || '');
                toast('已生成草稿');
              })
              .catch((e) => toast(e.message))
          }
        >
          生成报告草稿
        </button>
      </div>
      {!summary ? (
        <div className="panel muted">暂无报告，请先评测。</div>
      ) : (
        <>
          <div className="grid-stats">
            <div className="stat ok">
              <div className="label">通过率</div>
              <div className="value">{summary.rate}%</div>
            </div>
            <div className="stat">
              <div className="label">通过/失败</div>
              <div className="value">
                {summary.pass}/{summary.fail}
              </div>
            </div>
            <div className={`stat ${summary.criticalFails ? 'danger' : 'ok'}`}>
              <div className="label">Critical</div>
              <div className="value">{summary.criticalFails}</div>
            </div>
            <div className="stat">
              <div className="label">总数</div>
              <div className="value">{summary.total}</div>
            </div>
          </div>
          {summary.byProvider && Object.keys(summary.byProvider).length > 0 && (
            <div className="panel">
              <h3>分模型通过率</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th>模型</th>
                    <th>通过</th>
                    <th>总数</th>
                    <th>通过率</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(summary.byProvider).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v.pass}</td>
                      <td>{v.total}</td>
                      <td>{v.total ? ((v.pass / v.total) * 100).toFixed(1) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="panel">
            <h3>失败样例</h3>
            {summary.failures?.length ? (
              summary.failures.map((f) => (
                <div className="fail-block" key={`${f.provider}-${f.description}-${f.query}`}>
                  <div className="row">
                    <strong>{f.description}</strong>
                    <span className="pill">{f.category}</span>
                    <span className={`pill ${f.risk}`}>{f.risk}</span>
                    {f.provider && <span className="pill">{f.provider}</span>}
                  </div>
                  <div className="muted" style={{ marginTop: 6 }}>
                    问：{f.query}
                  </div>
                  <pre>{f.output}</pre>
                </div>
              ))
            ) : (
              <p className="muted">无失败</p>
            )}
          </div>
        </>
      )}
      {md && (
        <div className="panel">
          <h3>Markdown 草稿</h3>
          <textarea className="code" readOnly value={md} style={{ minHeight: 260, width: '100%' }} />
        </div>
      )}
    </section>
  );
}

function GuidePage({ toast }) {
  const [catalog, setCatalog] = useState([]);
  const [docId, setDocId] = useState('USER-GUIDE');
  const [md, setMd] = useState('加载中…');
  const [meta, setMeta] = useState(null);
  useEffect(() => {
    api.listDocs().then((d) => setCatalog(d.docs || [])).catch((e) => toast(e.message));
  }, []);
  useEffect(() => {
    api
      .getDoc(docId)
      .then((d) => {
        setMeta(d);
        setMd(d.content || '');
      })
      .catch((e) => {
        toast(e.message);
        setMd('无法加载');
      });
  }, [docId]);
  return (
    <section>
      <h1 className="page-title">文档</h1>
      <div className="filters">
        {catalog.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`btn ${docId === d.id ? 'primary' : ''}`}
            onClick={() => setDocId(d.id)}
          >
            {d.title}
          </button>
        ))}
      </div>
      {meta && (
        <p className="muted">
          docs/{meta.file} · {meta.audience}
        </p>
      )}
      <div className="panel guide">{simpleMarkdown(md)}</div>
    </section>
  );
}

export default function App() {
  const [page, setPage] = useState('setup');
  const [toastMsg, setToastMsg] = useState('');
  const toast = (msg) => setToastMsg(String(msg || ''));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <h1 className="brand">知策评测台</h1>
        <p className="brand-sub">页面内完成配置 · 多模型兼容 · 多 API 试聊</p>
        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? 'active' : ''}
              onClick={() => setPage(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="main">
        {page === 'setup' && <SetupPage onGo={setPage} toast={toast} />}
        {page === 'config' && <ConfigPage toast={toast} />}
        {page === 'models' && <ModelsPage toast={toast} />}
        {page === 'playground' && <PlaygroundPage toast={toast} />}
        {page === 'cases' && <CasesPage toast={toast} />}
        {page === 'eval' && (
          <EvalPage toast={toast} onDone={() => setPage('report')} />
        )}
        {page === 'report' && <ReportPage toast={toast} />}
        {page === 'guide' && <GuidePage toast={toast} />}
      </main>
      <Toast message={toastMsg} onClose={() => setToastMsg('')} />
    </div>
  );
}
