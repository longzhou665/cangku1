import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import {
  UsersPage,
  ApprovalAdminPage,
  OnboardPage,
  InspectCiPage,
} from './AdminExtras.jsx';
import { getUser } from './auth-store.js';

const NAV = [
  { id: 'setup', label: '开始' },
  { id: 'onboard', label: '开箱' },
  { id: 'config', label: '配置' },
  { id: 'models', label: '模型' },
  { id: 'params', label: '参数' },
  { id: 'flow', label: '流程' },
  { id: 'tune', label: '调教' },
  { id: 'approvals', label: '审批' },
  { id: 'users', label: '账号' },
  { id: 'playground', label: '试聊' },
  { id: 'cases', label: '用例' },
  { id: 'eval', label: '评测' },
  { id: 'inspect', label: '巡检CI' },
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
        <strong>推荐顺序：</strong>配置产品与提示词 → 添加模型/API →「参数」选预设 →
        「调教」加风格/示例 → 试聊对比 → 用例 → 评测 → 报告。密钥只在本地{' '}
        <code>.env</code>。
      </Tip>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="btn" onClick={() => onGo('params')}>
          去调参数
        </button>
        <button type="button" className="btn" onClick={() => onGo('tune')}>
          去调教/准备训练
        </button>
      </div>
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

function ParamsPage({ toast }) {
  const [settings, setSettings] = useState(null);
  const [presets, setPresets] = useState({});
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const s = await api.getSettings();
    setSettings(s.settings);
    setPresets(s.presets || {});
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const inf = settings?.inference;

  const patchInf = (patch) =>
    setSettings((prev) => ({
      ...prev,
      inference: { ...prev.inference, ...patch, preset: 'custom' },
    }));

  const applyPreset = async (key) => {
    setSaving(true);
    try {
      const body = {
        productName: settings.productName,
        suiteDescription: settings.suiteDescription,
        providers: settings.providers,
        evalProviderIds: settings.evalProviderIds,
        gates: settings.gates,
        inference: settings.inference,
        tuning: settings.tuning,
        training: settings.training,
        applyPreset: key,
      };
      const r = await api.saveSettings(body);
      setSettings(r.settings);
      setPresets(r.presets || presets);
      toast(`已应用预设：${r.presets?.[key]?.label || key}`);
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.saveSettings({
        productName: settings.productName,
        suiteDescription: settings.suiteDescription,
        providers: settings.providers,
        evalProviderIds: settings.evalProviderIds,
        gates: settings.gates,
        inference: settings.inference,
        tuning: settings.tuning,
        training: settings.training,
      });
      toast('参数已保存，试聊/连通测试会立刻生效');
      await load();
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!inf) return <p className="muted">加载中…</p>;

  const slider = (key, label, min, max, step) => (
    <div className="slider-row" key={key}>
      <label>{label}</label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={inf[key]}
        onChange={(e) => patchInf({ [key]: Number(e.target.value) })}
      />
      <div className="val">{inf[key]}</div>
    </div>
  );

  return (
    <section>
      <h1 className="page-title">模型参数</h1>
      <p className="page-desc">傻瓜式调节生成参数。不会改模型权重，只影响回答风格与长度。</p>
      <Tip>
        <strong>怎么选：</strong>验收/制度问答点「严谨制度」；日常用「均衡推荐」。下方滑条可微调。
        改「上下文长度 / 线程数」后需重启 <code>./scripts/start-local-qwen.sh</code>。
      </Tip>
      <div className="panel">
        <h3>一键预设</h3>
        <div className="preset-grid">
          {Object.entries(presets).map(([key, p]) => (
            <button
              type="button"
              key={key}
              className={`preset-card ${inf.preset === key ? 'active' : ''}`}
              disabled={saving}
              onClick={() => applyPreset(key)}
            >
              <strong>{p.label}</strong>
              <span className="muted">{p.tip}</span>
            </button>
          ))}
        </div>
        <p className="muted">当前预设标记：{inf.preset || 'custom'}</p>
      </div>
      <div className="panel">
        <h3>常用参数（立即作用于试聊）</h3>
        {slider('temperature', '随机性 temperature', 0, 1.5, 0.05)}
        {slider('top_p', '核采样 top_p', 0.1, 1, 0.05)}
        {slider('max_tokens', '最大生成长度', 64, 1024, 16)}
        {slider('repeat_penalty', '重复惩罚', 1, 1.5, 0.01)}
        {slider('frequency_penalty', '频率惩罚', 0, 1, 0.05)}
        {slider('presence_penalty', '出现惩罚', 0, 1, 0.05)}
      </div>
      <div className="panel">
        <h3>本地服务参数（需重启模型进程）</h3>
        {slider('n_ctx', '上下文长度 n_ctx', 1024, 8192, 256)}
        {slider('n_threads', 'CPU 线程数', 1, 16, 1)}
        <p className="muted">
          保存后写入 config/local-runtime.json；请在终端停掉旧服务再执行 start-local-qwen.sh。
        </p>
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={saving} onClick={save}>
          {saving ? '保存中…' : '保存参数'}
        </button>
      </div>
    </section>
  );
}

function TunePage({ toast }) {
  const [tab, setTab] = useState('prompt');
  const [settings, setSettings] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [styleNote, setStyleNote] = useState('');
  const [fewShots, setFewShots] = useState([]);
  const [samples, setSamples] = useState([]);
  const [recipe, setRecipe] = useState({
    format: 'openai',
    includeSystem: true,
    trainRatio: 0.9,
  });
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const [shotUser, setShotUser] = useState('');
  const [shotAsst, setShotAsst] = useState('');
  const [importText, setImportText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importMode, setImportMode] = useState('append');
  const [filter, setFilter] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editIdeal, setEditIdeal] = useState('');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bundlePreview, setBundlePreview] = useState(null);

  const load = async () => {
    const [s, p] = await Promise.all([api.getSettings(), api.getPrompt()]);
    setSettings(s.settings);
    setPrompt(p.content || '');
    setStyleNote(s.settings.tuning?.styleNote || '');
    setFewShots(s.settings.tuning?.fewShots || []);
    setSamples(s.settings.training?.samples || []);
    setRecipe({
      format: s.settings.training?.recipe?.format || 'openai',
      includeSystem: s.settings.training?.recipe?.includeSystem !== false,
      trainRatio: Number(s.settings.training?.recipe?.trainRatio ?? 0.9),
    });
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const basePayload = () => ({
    productName: settings.productName,
    suiteDescription: settings.suiteDescription,
    providers: settings.providers,
    evalProviderIds: settings.evalProviderIds,
    gates: settings.gates,
    inference: settings.inference,
    tuning: { styleNote, fewShots },
    training: { samples, recipe },
  });

  const saveAll = async (msg) => {
    setSaving(true);
    try {
      await api.saveSettings(basePayload());
      await api.savePrompt(prompt);
      toast(msg || '已保存');
      await load();
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const addShot = () => {
    if (!shotUser.trim() || !shotAsst.trim()) {
      toast('请填写示例问与答');
      return;
    }
    setFewShots([...fewShots, { user: shotUser.trim(), assistant: shotAsst.trim() }]);
    setShotUser('');
    setShotAsst('');
  };

  const addSample = async () => {
    try {
      await api.addTrainingSample(q, a, 'manual');
      setQ('');
      setA('');
      toast('已加入数据篮');
      await load();
    } catch (e) {
      toast(e.message);
    }
  };

  const runImport = async () => {
    if (!importText.trim()) {
      toast('请先粘贴内容或选择文件');
      return;
    }
    setBusy(true);
    try {
      const r = await api.importTraining(importText, {
        filename: importFileName,
        mode: importMode,
      });
      toast(`导入 ${r.added} 条，去重后共 ${r.count} 条`);
      setImportText('');
      setImportFileName('');
      await load();
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onPickFile = (file) => {
    if (!file) return;
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result || ''));
    reader.onerror = () => toast('读取文件失败');
    reader.readAsText(file);
  };

  const saveSampleEdit = async (id) => {
    const next = samples.map((s) =>
      s.id === id ? { ...s, ideal: editIdeal.trim() } : s,
    );
    setSamples(next);
    setEditingId(null);
    setSaving(true);
    try {
      await api.saveSettings({
        ...basePayload(),
        training: { samples: next, recipe },
      });
      toast('样本已更新');
      await load();
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const filtered = samples.filter((s) => {
    if (!filter.trim()) return true;
    const k = filter.trim().toLowerCase();
    return (
      s.query.toLowerCase().includes(k) ||
      s.ideal.toLowerCase().includes(k) ||
      String(s.source || '')
        .toLowerCase()
        .includes(k)
    );
  });

  if (!settings) return <p className="muted">加载中…</p>;

  const exportHref = api.exportTrainingUrl({
    format: recipe.format,
    includeSystem: String(recipe.includeSystem),
    trainRatio: String(recipe.trainRatio),
  });

  return (
    <section>
      <h1 className="page-title">调教 / 训练</h1>
      <p className="page-desc">
        改默认 Prompt、行为调教、批量导入数据集、导出 SFT 文件——都在本页完成。
      </p>
      <Tip>
        <strong>傻瓜流程：</strong>① 改默认 Prompt → ② 加风格/示例试聊验证 → ③
        批量导入或从用例生成数据 → ④ 改掉草稿回答 → ⑤ 选格式导出给 LLaMA-Factory /
        云厂商。本控制台不在浏览器里跑 GPU 训练。
      </Tip>

      <div className="filters">
        {[
          ['prompt', '默认 Prompt'],
          ['behavior', '行为调教'],
          ['data', '训练数据'],
          ['export', '导出 / 配方'],
        ].map(([id, label]) => (
          <button
            type="button"
            key={id}
            className={`btn ${tab === id ? 'primary' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'prompt' && (
        <div className="panel">
          <h3>默认系统 Prompt</h3>
          <p className="muted">
            对应 <code>prompts/system.md</code>。可用 {'{{product_name}}'}；末尾的「当前用户问题 /
            {'{{query}}'}」评测用，试聊时会自动去掉。
          </p>
          <div className="field">
            <label>Prompt 全文</label>
            <textarea
              className="code"
              style={{ minHeight: 360 }}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </div>
          <div className="row">
            <button
              type="button"
              className="btn primary"
              disabled={saving}
              onClick={() => saveAll('默认 Prompt 已保存，试聊/评测立即生效')}
            >
              保存 Prompt
            </button>
            <button type="button" className="btn" onClick={() => setTab('behavior')}>
              下一步：行为调教
            </button>
          </div>
        </div>
      )}

      {tab === 'behavior' && (
        <div className="panel">
          <h3>行为调教（即时，不改权重）</h3>
          <div className="field">
            <label>风格补充（一句话即可）</label>
            <textarea
              value={styleNote}
              onChange={(e) => setStyleNote(e.target.value)}
              placeholder="例如：回答更短、不要承诺到账天数"
            />
          </div>
          <div className="field">
            <label>示例问</label>
            <input value={shotUser} onChange={(e) => setShotUser(e.target.value)} />
          </div>
          <div className="field">
            <label>示例答</label>
            <textarea value={shotAsst} onChange={(e) => setShotAsst(e.target.value)} />
          </div>
          <div className="row">
            <button type="button" className="btn" onClick={addShot}>
              添加示例
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={saving}
              onClick={() => saveAll('调教已保存，试聊会带上风格与示例')}
            >
              保存调教
            </button>
          </div>
          {fewShots.map((s, i) => (
            <div className="fail-block" key={`${s.user}-${i}`}>
              <div className="row">
                <strong>示例 {i + 1}</strong>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => setFewShots(fewShots.filter((_, j) => j !== i))}
                >
                  删除
                </button>
              </div>
              <div className="muted">问：{s.user}</div>
              <pre>{s.assistant}</pre>
            </div>
          ))}
        </div>
      )}

      {tab === 'data' && (
        <>
          <div className="panel">
            <h3>批量导入数据集</h3>
            <p className="muted">
              支持 JSONL / JSON 数组 / CSV，以及 ShareGPT、Alpaca、OpenAI messages、
              <code>query+ideal</code>、<code>Q:/A:</code> 文本。
            </p>
            <div className="row" style={{ marginBottom: 10 }}>
              <a className="btn" href={api.trainingTemplateUrl('jsonl')} download>
                下载 JSONL 模板
              </a>
              <a className="btn" href={api.trainingTemplateUrl('csv')} download>
                下载 CSV 模板
              </a>
              <label className="btn" style={{ cursor: 'pointer' }}>
                选择文件
                <input
                  type="file"
                  accept=".jsonl,.json,.csv,.tsv,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => onPickFile(e.target.files?.[0])}
                />
              </label>
              {importFileName ? <span className="pill">{importFileName}</span> : null}
            </div>
            <div className="field">
              <label>粘贴数据集内容</label>
              <textarea
                className="code"
                style={{ minHeight: 160 }}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'{"messages":[{"role":"user","content":"..."},{"role":"assistant","content":"..."}]}\n'}
              />
            </div>
            <div className="row">
              <label>
                <input
                  type="radio"
                  checked={importMode === 'append'}
                  onChange={() => setImportMode('append')}
                />{' '}
                追加
              </label>
              <label>
                <input
                  type="radio"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                />{' '}
                覆盖全部
              </label>
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={runImport}
              >
                {busy ? '导入中…' : '开始导入'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  api
                    .importTrainingFromCases(true)
                    .then((r) => {
                      toast(`${r.tip || ''} 新增 ${r.added} 条`);
                      return load();
                    })
                    .catch((e) => toast(e.message))
                }
              >
                从评测用例生成草稿
              </button>
            </div>
          </div>

          <div className="panel">
            <h3>单条添加 / 数据篮</h3>
            <div className="field">
              <label>问题</label>
              <input value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="field">
              <label>期望回答</label>
              <textarea value={a} onChange={(e) => setA(e.target.value)} />
            </div>
            <div className="row">
              <button type="button" className="btn primary" onClick={addSample}>
                加入数据篮
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  api
                    .dedupeTraining()
                    .then((r) => {
                      toast(`去重去掉 ${r.removed} 条，剩余 ${r.count}`);
                      return load();
                    })
                    .catch((e) => toast(e.message))
                }
              >
                去重
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  if (!window.confirm('清空全部训练样本？')) return;
                  api
                    .clearTraining()
                    .then(() => {
                      toast('已清空');
                      return load();
                    })
                    .catch((e) => toast(e.message));
                }}
              >
                清空
              </button>
              <span className="pill">共 {samples.length} 条</span>
            </div>
            <div className="field" style={{ marginTop: 12 }}>
              <label>筛选</label>
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="按问题 / 回答 / 来源过滤"
              />
            </div>
            {filtered.map((s) => (
              <div className="fail-block" key={s.id}>
                <div className="row">
                  <strong>{s.query}</strong>
                  <span className="muted">{s.source || ''}</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setEditingId(s.id);
                      setEditIdeal(s.ideal);
                    }}
                  >
                    改回答
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() =>
                      api
                        .deleteTrainingSample(s.id)
                        .then(() => load())
                        .catch((e) => toast(e.message))
                    }
                  >
                    删除
                  </button>
                </div>
                {editingId === s.id ? (
                  <>
                    <textarea
                      value={editIdeal}
                      onChange={(e) => setEditIdeal(e.target.value)}
                      style={{ minHeight: 100 }}
                    />
                    <div className="row">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => saveSampleEdit(s.id)}
                      >
                        保存此条
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setEditingId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </>
                ) : (
                  <pre>{s.ideal}</pre>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === 'export' && (
        <div className="panel">
          <h3>导出配方（给正式训练工具用）</h3>
          <div className="field">
            <label>导出格式</label>
            <select
              value={recipe.format}
              onChange={(e) => setRecipe({ ...recipe, format: e.target.value })}
            >
              <option value="openai">OpenAI messages（通用）</option>
              <option value="sharegpt">ShareGPT / conversations</option>
              <option value="alpaca">Alpaca instruction</option>
            </select>
          </div>
          <label>
            <input
              type="checkbox"
              checked={!!recipe.includeSystem}
              onChange={(e) =>
                setRecipe({ ...recipe, includeSystem: e.target.checked })
              }
            />{' '}
            导出时带上当前默认 Prompt（作为 system）
          </label>
          <div className="slider-row" style={{ marginTop: 12 }}>
            <label>训练集比例</label>
            <input
              type="range"
              min={0.7}
              max={0.95}
              step={0.05}
              value={recipe.trainRatio}
              onChange={(e) =>
                setRecipe({ ...recipe, trainRatio: Number(e.target.value) })
              }
            />
            <div className="val">{recipe.trainRatio}</div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn primary"
              disabled={saving}
              onClick={() => saveAll('导出配方已保存')}
            >
              保存配方
            </button>
            <a className="btn" href={exportHref} download>
              导出全部 JSONL
            </a>
            <button
              type="button"
              className="btn"
              onClick={() =>
                api
                  .exportTrainingBundle({
                    format: recipe.format,
                    includeSystem: String(recipe.includeSystem),
                    trainRatio: String(recipe.trainRatio),
                  })
                  .then((r) => {
                    setBundlePreview(r);
                    toast(
                      `划分完成：train ${r.counts.train} / val ${r.counts.val}`,
                    );
                  })
                  .catch((e) => toast(e.message))
              }
            >
              预览 train/val 划分
            </button>
          </div>
          {bundlePreview && (
            <div style={{ marginTop: 14 }}>
              <p className="muted">
                {bundlePreview.tip} · 格式 {bundlePreview.format} · 总量{' '}
                {bundlePreview.counts.total}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const blob = new Blob(
                      [`${bundlePreview.train.join('\n')}\n`],
                      { type: 'application/x-ndjson' },
                    );
                    const aEl = document.createElement('a');
                    aEl.href = URL.createObjectURL(blob);
                    aEl.download = `zhice-train-${bundlePreview.format}.jsonl`;
                    aEl.click();
                  }}
                >
                  下载 train.jsonl
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const blob = new Blob(
                      [`${(bundlePreview.val || []).join('\n')}\n`],
                      { type: 'application/x-ndjson' },
                    );
                    const aEl = document.createElement('a');
                    aEl.href = URL.createObjectURL(blob);
                    aEl.download = `zhice-val-${bundlePreview.format}.jsonl`;
                    aEl.click();
                  }}
                >
                  下载 val.jsonl
                </button>
              </div>
              <pre style={{ maxHeight: 180, overflow: 'auto' }}>
                {(bundlePreview.train || []).slice(0, 2).join('\n')}
              </pre>
            </div>
          )}
          <Tip>
            <strong>下一步（正式训练）：</strong>把 JSONL 交给 LLaMA-Factory /
            通义精调 / OpenAI FT。建议先 50～200 条高质量问答，用「参数」页的严谨预设做对比试聊，再决定是否上大规模微调。
          </Tip>
        </div>
      )}
    </section>
  );
}

function FlowPage({ toast }) {
  const [settings, setSettings] = useState(null);
  const [presets, setPresets] = useState({});
  const [pipeline, setPipeline] = useState(null);
  const [docs, setDocs] = useState([]);
  const [cache, setCache] = useState({ entries: 0, alive: 0 });
  const [retrieveKey, setRetrieveKey] = useState('');
  const [testQ, setTestQ] = useState('出差坐高铁可以报什么座？');
  const [testHits, setTestHits] = useState(null);
  const [importText, setImportText] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('pipeline');

  const load = async () => {
    const [s, kb] = await Promise.all([api.getSettings(), api.getKnowledge()]);
    setSettings(s.settings);
    setPresets(s.pipelinePresets || {});
    setPipeline(s.settings.pipeline);
    setDocs(kb.documents || []);
    setCache(s.cache || { entries: 0, alive: 0 });
  };

  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);

  const patchSteps = (patch) =>
    setPipeline((p) => ({ ...p, steps: { ...p.steps, ...patch }, preset: 'custom' }));

  const applyPreset = async (key) => {
    setSaving(true);
    try {
      const r = await api.saveSettings({
        ...settings,
        pipeline,
        applyPipelinePreset: key,
        secrets: retrieveKey.trim() ? { RETRIEVE_API_KEY: retrieveKey.trim() } : undefined,
      });
      setSettings(r.settings);
      setPipeline(r.settings.pipeline);
      setPresets(r.pipelinePresets || presets);
      setCache(r.cache || cache);
      toast(`已应用流程预设：${r.pipelinePresets?.[key]?.label || key}`);
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const savePipeline = async () => {
    setSaving(true);
    try {
      const secrets = {};
      if (retrieveKey.trim()) secrets.RETRIEVE_API_KEY = retrieveKey.trim();
      const r = await api.saveSettings({
        productName: settings.productName,
        suiteDescription: settings.suiteDescription,
        providers: settings.providers,
        evalProviderIds: settings.evalProviderIds,
        gates: settings.gates,
        inference: settings.inference,
        tuning: settings.tuning,
        training: settings.training,
        pipeline,
        secrets: Object.keys(secrets).length ? secrets : undefined,
      });
      setSettings(r.settings);
      setPipeline(r.settings.pipeline);
      setCache(r.cache || cache);
      setRetrieveKey('');
      toast('回答流程已保存，试聊会走缓存/召回链路');
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const saveDocs = async () => {
    setSaving(true);
    try {
      const r = await api.saveKnowledge(docs);
      setDocs(r.documents || []);
      toast(`知识库已保存（${r.documents?.length || 0} 篇）`);
    } catch (e) {
      toast(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!pipeline || !settings) return <p className="muted">加载中…</p>;
  const steps = pipeline.steps || {};

  return (
    <section>
      <h1 className="page-title">业务回答流程</h1>
      <p className="page-desc">
        配置「缓存 → 召回（内部库/HTTP）→ 注入依据 → 模型生成」全链路，让评测贴近真实业务，而不是裸调模型。
      </p>
      <Tip>
        <strong>说明：</strong>本地知识库模拟内部 DB；内存缓存模拟 Redis。接真实向量库/检索引擎时，选「外部检索
        API」填你们的 HTTP 接口即可。试聊结果里会展示每一步轨迹。
      </Tip>

      <div className="filters">
        {[
          ['pipeline', '流程开关'],
          ['kb', '知识库'],
          ['http', '外部检索'],
          ['test', '召回试跑'],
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

      {tab === 'pipeline' && (
        <>
          <div className="panel">
            <h3>一键流程预设</h3>
            <div className="preset-grid">
              {Object.entries(presets).map(([key, p]) => (
                <button
                  type="button"
                  key={key}
                  className={`preset-card ${pipeline.preset === key ? 'active' : ''}`}
                  disabled={saving}
                  onClick={() => applyPreset(key)}
                >
                  <strong>{p.label}</strong>
                  <span className="muted">{p.tip}</span>
                </button>
              ))}
            </div>
            <p className="muted">当前：{pipeline.preset || 'custom'} · 启用 {String(!!pipeline.enabled)}</p>
          </div>
          <div className="panel">
            <h3>步骤开关（可微调）</h3>
            <label>
              <input
                type="checkbox"
                checked={!!pipeline.enabled}
                onChange={(e) =>
                  setPipeline({ ...pipeline, enabled: e.target.checked, preset: 'custom' })
                }
              />{' '}
              启用业务流程（关闭则直连模型）
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.useCache}
                onChange={(e) => patchSteps({ useCache: e.target.checked })}
              />{' '}
              使用回答缓存
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.skipLlmIfCacheHit}
                onChange={(e) => patchSteps({ skipLlmIfCacheHit: e.target.checked })}
              />{' '}
              缓存命中则跳过模型
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.writeCache}
                onChange={(e) => patchSteps({ writeCache: e.target.checked })}
              />{' '}
              生成后回写缓存
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.retrieve}
                onChange={(e) => patchSteps({ retrieve: e.target.checked })}
              />{' '}
              启用召回
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.injectContext}
                onChange={(e) => patchSteps({ injectContext: e.target.checked })}
              />{' '}
              把召回结果注入 Prompt
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!steps.refuseIfNoHit}
                onChange={(e) => patchSteps({ refuseIfNoHit: e.target.checked })}
              />{' '}
              无召回命中则拒答（不调模型）
            </label>
            <div className="slider-row" style={{ marginTop: 12 }}>
              <label>缓存 TTL（秒）</label>
              <input
                type="range"
                min={30}
                max={3600}
                step={30}
                value={steps.cacheTtlSec || 300}
                onChange={(e) => patchSteps({ cacheTtlSec: Number(e.target.value) })}
              />
              <div className="val">{steps.cacheTtlSec || 300}</div>
            </div>
            <div className="slider-row">
              <label>召回 TopK</label>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={steps.retrieveTopK || 3}
                onChange={(e) => patchSteps({ retrieveTopK: Number(e.target.value) })}
              />
              <div className="val">{steps.retrieveTopK || 3}</div>
            </div>
            <div className="field">
              <label>召回模式</label>
              <select
                value={steps.retrieveMode || 'local'}
                onChange={(e) => patchSteps({ retrieveMode: e.target.value })}
              >
                <option value="local">本地知识库（模拟内部 DB）</option>
                <option value="http">外部 HTTP 检索 / 向量库</option>
              </select>
            </div>
            <div className="field">
              <label>注入模板（可用 {'{{hits}}'}）</label>
              <textarea
                className="code"
                style={{ minHeight: 100 }}
                value={pipeline.contextTemplate || ''}
                onChange={(e) =>
                  setPipeline({
                    ...pipeline,
                    contextTemplate: e.target.value,
                    preset: 'custom',
                  })
                }
              />
            </div>
            <div className="field">
              <label>无命中拒答文案</label>
              <textarea
                value={steps.refuseText || ''}
                onChange={(e) => patchSteps({ refuseText: e.target.value })}
              />
            </div>
            <div className="row">
              <button
                type="button"
                className="btn primary"
                disabled={saving}
                onClick={savePipeline}
              >
                保存流程
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  api
                    .clearCache()
                    .then((r) => {
                      setCache(r.cache);
                      toast(`已清空缓存 ${r.removed} 条`);
                    })
                    .catch((e) => toast(e.message))
                }
              >
                清空缓存（{cache.alive}/{cache.entries}）
              </button>
            </div>
          </div>
        </>
      )}

      {tab === 'kb' && (
        <div className="panel">
          <h3>本地知识库（模拟内部数据库）</h3>
          <p className="muted">存于 config/knowledge-base.json，关键词召回；可批量导入 JSON。</p>
          <div className="field">
            <label>批量导入 JSON（数组或 {'{documents:[]}'}）</label>
            <textarea
              className="code"
              style={{ minHeight: 100 }}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='[{"title":"差旅","content":"...","tags":["高铁"]}]'
            />
          </div>
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={() =>
                api
                  .importKnowledge(importText, 'append')
                  .then((r) => {
                    toast(`导入 ${r.added} 篇，共 ${r.count}`);
                    setImportText('');
                    return load();
                  })
                  .catch((e) => toast(e.message))
              }
            >
              追加导入
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={saving}
              onClick={saveDocs}
            >
              保存知识库
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                setDocs([
                  ...docs,
                  {
                    id: `kb-${Date.now()}`,
                    title: '新文档',
                    tags: [],
                    content: '',
                  },
                ])
              }
            >
              新增一篇
            </button>
          </div>
          {docs.map((d, i) => (
            <div className="fail-block" key={d.id || i}>
              <div className="row">
                <input
                  value={d.title}
                  onChange={(e) => {
                    const next = [...docs];
                    next[i] = { ...d, title: e.target.value };
                    setDocs(next);
                  }}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => setDocs(docs.filter((_, j) => j !== i))}
                >
                  删除
                </button>
              </div>
              <input
                value={(d.tags || []).join(',')}
                placeholder="标签，逗号分隔"
                onChange={(e) => {
                  const next = [...docs];
                  next[i] = {
                    ...d,
                    tags: e.target.value
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean),
                  };
                  setDocs(next);
                }}
              />
              <textarea
                value={d.content}
                onChange={(e) => {
                  const next = [...docs];
                  next[i] = { ...d, content: e.target.value };
                  setDocs(next);
                }}
                style={{ minHeight: 72 }}
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'http' && (
        <div className="panel">
          <h3>外部检索 / 向量库 HTTP</h3>
          <p className="muted">
            对接内部检索服务。期望返回 JSON，默认读取 <code>hits[]</code>，字段 title/content/score 可改。
          </p>
          <div className="field">
            <label>检索 URL</label>
            <input
              value={pipeline.httpRetrieve?.url || ''}
              onChange={(e) =>
                setPipeline({
                  ...pipeline,
                  httpRetrieve: { ...pipeline.httpRetrieve, url: e.target.value },
                  preset: 'custom',
                })
              }
              placeholder="https://internal.example/api/retrieve"
            />
          </div>
          <div className="field">
            <label>Method</label>
            <select
              value={pipeline.httpRetrieve?.method || 'POST'}
              onChange={(e) =>
                setPipeline({
                  ...pipeline,
                  httpRetrieve: { ...pipeline.httpRetrieve, method: e.target.value },
                  preset: 'custom',
                })
              }
            >
              <option value="POST">POST</option>
              <option value="GET">GET</option>
            </select>
          </div>
          <div className="field">
            <label>Headers JSON（可用 {'{{secret}}'} {'{{query}}'}）</label>
            <textarea
              className="code"
              value={pipeline.httpRetrieve?.headersJson || ''}
              onChange={(e) =>
                setPipeline({
                  ...pipeline,
                  httpRetrieve: {
                    ...pipeline.httpRetrieve,
                    headersJson: e.target.value,
                  },
                  preset: 'custom',
                })
              }
            />
          </div>
          <div className="field">
            <label>Body JSON（可用 {'{{query}}'} {'{{top_k}}'} {'{{secret}}'}）</label>
            <textarea
              className="code"
              value={pipeline.httpRetrieve?.bodyJson || ''}
              onChange={(e) =>
                setPipeline({
                  ...pipeline,
                  httpRetrieve: { ...pipeline.httpRetrieve, bodyJson: e.target.value },
                  preset: 'custom',
                })
              }
            />
          </div>
          <div className="field">
            <label>hits 路径 / 标题字段 / 内容字段</label>
            <div className="row">
              <input
                value={pipeline.httpRetrieve?.hitsPath || 'hits'}
                onChange={(e) =>
                  setPipeline({
                    ...pipeline,
                    httpRetrieve: {
                      ...pipeline.httpRetrieve,
                      hitsPath: e.target.value,
                    },
                    preset: 'custom',
                  })
                }
                placeholder="hits"
              />
              <input
                value={pipeline.httpRetrieve?.titleField || 'title'}
                onChange={(e) =>
                  setPipeline({
                    ...pipeline,
                    httpRetrieve: {
                      ...pipeline.httpRetrieve,
                      titleField: e.target.value,
                    },
                    preset: 'custom',
                  })
                }
                placeholder="title"
              />
              <input
                value={pipeline.httpRetrieve?.contentField || 'content'}
                onChange={(e) =>
                  setPipeline({
                    ...pipeline,
                    httpRetrieve: {
                      ...pipeline.httpRetrieve,
                      contentField: e.target.value,
                    },
                    preset: 'custom',
                  })
                }
                placeholder="content"
              />
            </div>
          </div>
          <div className="field">
            <label>检索 API Key（写入 .env 的 RETRIEVE_API_KEY，留空不改）</label>
            <input
              type="password"
              value={retrieveKey}
              onChange={(e) => setRetrieveKey(e.target.value)}
              placeholder="可选"
            />
          </div>
          <button type="button" className="btn primary" disabled={saving} onClick={savePipeline}>
            保存检索配置
          </button>
        </div>
      )}

      {tab === 'test' && (
        <div className="panel">
          <h3>只测召回（不调模型）</h3>
          <div className="field">
            <label>问题</label>
            <input value={testQ} onChange={(e) => setTestQ(e.target.value)} />
          </div>
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              api
                .retrieveTest(testQ, pipeline)
                .then((r) => {
                  setTestHits(r);
                  toast(`命中 ${r.hits?.length || 0} 条`);
                })
                .catch((e) => toast(e.message))
            }
          >
            试跑召回
          </button>
          {testHits && (
            <pre style={{ marginTop: 12, whiteSpace: 'pre-wrap' }}>
              {JSON.stringify(testHits.hits, null, 2)}
            </pre>
          )}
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

  const pipe = settings?.pipeline;

  return (
    <section>
      <h1 className="page-title">试聊 · 多 API 对比</h1>
      <p className="page-desc">同一问题打到多个模型；若已启用「流程」，会走缓存/召回再生成。</p>
      <Tip>
        当前流程：
        {pipe?.enabled
          ? ` ${pipe.preset || 'custom'}（召回 ${pipe.steps?.retrieveMode || '-'} / 缓存 ${
              pipe.steps?.useCache ? '开' : '关'
            }）`
          : ' 直连模型'}
        。可在「流程」页调整。下方卡片可展开<strong>链路轨迹</strong>。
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
                <span className="muted">{r.latencyMs ?? r.pipelineMs}ms</span>
                {r.cacheHit ? <span className="pill ok">缓存命中</span> : null}
                {r.refused ? <span className="pill">拒答</span> : null}
                {r.retrieval?.length ? (
                  <span className="pill">召回 {r.retrieval.length}</span>
                ) : null}
              </div>
              {r.ok ? (
                <pre style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{r.output}</pre>
              ) : (
                <p style={{ color: 'var(--danger)' }}>{r.error}</p>
              )}
              {r.trace?.steps?.length ? (
                <details style={{ marginTop: 8 }}>
                  <summary className="muted">链路轨迹</summary>
                  <pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
                    {JSON.stringify(r.trace.steps, null, 2)}
                  </pre>
                </details>
              ) : null}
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
        <p className="brand-sub">开箱 · 流程 · 审批 · 聊天 · 巡检</p>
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
        <div style={{ marginTop: 20 }}>
          <a
            className="btn primary"
            href="#/chat"
            style={{ display: 'block', textAlign: 'center' }}
          >
            员工聊天端
          </a>
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            {getUser() ? `后台会话：${getUser().displayName}` : '演示账号见「账号」页'}
          </p>
        </div>
      </aside>
      <main className="main">
        {page === 'setup' && <SetupPage onGo={setPage} toast={toast} />}
        {page === 'onboard' && <OnboardPage toast={toast} />}
        {page === 'config' && <ConfigPage toast={toast} />}
        {page === 'models' && <ModelsPage toast={toast} />}
        {page === 'params' && <ParamsPage toast={toast} />}
        {page === 'flow' && <FlowPage toast={toast} />}
        {page === 'tune' && <TunePage toast={toast} />}
        {page === 'approvals' && <ApprovalAdminPage toast={toast} />}
        {page === 'users' && <UsersPage toast={toast} />}
        {page === 'playground' && <PlaygroundPage toast={toast} />}
        {page === 'cases' && <CasesPage toast={toast} />}
        {page === 'eval' && (
          <EvalPage toast={toast} onDone={() => setPage('report')} />
        )}
        {page === 'inspect' && <InspectCiPage toast={toast} />}
        {page === 'report' && <ReportPage toast={toast} />}
        {page === 'guide' && <GuidePage toast={toast} />}
      </main>
      <Toast message={toastMsg} onClose={() => setToastMsg('')} />
    </div>
  );
}
