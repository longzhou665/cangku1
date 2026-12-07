#!/usr/bin/env node
/**
 * 知策评测控制台 API + 静态资源
 * http://127.0.0.1:8787
 */
import cors from 'cors';
import { execFile } from 'node:child_process';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import yaml from 'js-yaml';
import { createSettingsLib } from './settings-lib.mjs';
import {
  parseTrainingImport,
  dedupeSamples,
  idealDraftFromAsserts,
  exportTrainingLines,
  splitTrainVal,
  IMPORT_TEMPLATE_JSONL,
  IMPORT_TEMPLATE_CSV,
} from './training-lib.mjs';
import { createAuthLib } from './auth-lib.mjs';
import { createApprovalLib } from './approval-lib.mjs';
import { createOnboardLib, PROMPT_PRESETS } from './onboard-lib.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CASES_DIR = path.join(ROOT, 'cases');
const PROMPT_PATH = path.join(ROOT, 'prompts', 'system.md');
const DOCS_DIR = path.join(ROOT, 'docs');
const GUIDE_PATH = path.join(DOCS_DIR, 'ops-guide.md');
const RAW_REPORT = path.join(ROOT, 'reports', 'latest-raw.json');
const CHAT_PATH = path.join(ROOT, 'config', 'chat-history.json');
const PORT = Number(process.env.CONSOLE_PORT || 8787);

const S = createSettingsLib(ROOT);
const Auth = createAuthLib(ROOT);
const Approval = createApprovalLib(ROOT);
const Onboard = createOnboardLib(ROOT);

const DOC_CATALOG = [
  { id: 'USER-GUIDE', title: '使用说明', file: 'USER-GUIDE.md', audience: '质量 / 业务' },
  { id: 'TECHNICAL', title: '技术说明', file: 'TECHNICAL.md', audience: '实施 / 测开' },
  { id: 'ops-guide', title: '控制台速查', file: 'ops-guide.md', audience: '日常操作' },
  { id: 'DELIVERABLE-INDEX', title: '交付物索引', file: 'DELIVERABLE-INDEX.md', audience: '验收' },
  { id: '01-success-criteria', title: '成功标准 (D01)', file: '01-success-criteria.md', audience: '验收' },
  { id: '02-scorer-and-assertions', title: '断言说明 (D02)', file: '02-scorer-and-assertions.md', audience: '质量' },
  { id: '03-failure-playbook', title: '失败归因 (D07)', file: '03-failure-playbook.md', audience: '质量' },
];

const jobs = new Map();
let inspectTimer = null;

async function readChatHistory() {
  try {
    return JSON.parse(await fs.readFile(CHAT_PATH, 'utf8'));
  } catch {
    return { byUser: {} };
  }
}

async function appendChat(userId, role, content, meta = {}) {
  const data = await readChatHistory();
  if (!data.byUser[userId]) data.byUser[userId] = [];
  data.byUser[userId].push({
    id: `m-${Date.now()}`,
    role,
    content,
    meta,
    at: new Date().toISOString(),
  });
  data.byUser[userId] = data.byUser[userId].slice(-80);
  await fs.mkdir(path.dirname(CHAT_PATH), { recursive: true });
  await fs.writeFile(CHAT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return data.byUser[userId];
}

async function requireUser(req, res) {
  const token = Auth.parseBearer(req);
  const user = await Auth.userFromToken(token);
  if (!user) {
    res.status(401).json({ error: '请先登录' });
    return null;
  }
  return user;
}

async function requireAdmin(req, res) {
  const user = await requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    res.status(403).json({ error: '需要管理员权限' });
    return null;
  }
  return user;
}

async function resolveNodeAssignee(node) {
  if (node.assigneeUsername) {
    const u = await Auth.findByUsername(node.assigneeUsername);
    if (u) return Auth.publicUser(u);
  }
  const users = await Auth.listUsers();
  return users.find((u) => u.role === 'approver' || u.role === 'admin') || null;
}

async function walkYamlFiles(dir, base = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const ent of entries) {
    const rel = path.join(base, ent.name);
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) files.push(...(await walkYamlFiles(abs, rel)));
    else if (ent.name.endsWith('.yaml') || ent.name.endsWith('.yml')) {
      files.push(rel.replace(/\\/g, '/'));
    }
  }
  return files.sort();
}

function normalizeAsserts(asserts = []) {
  return asserts.map((a) => {
    if (a.type === 'contains-any' && Array.isArray(a.value)) {
      return { type: a.type, value: a.value };
    }
    if (typeof a.value === 'string') return { type: a.type, value: a.value };
    return { type: a.type || 'contains', value: String(a.value ?? '') };
  });
}

async function loadAllCases() {
  const files = await walkYamlFiles(CASES_DIR);
  const cases = [];
  for (const file of files) {
    const list = yaml.load(await fs.readFile(path.join(CASES_DIR, file), 'utf8')) || [];
    if (!Array.isArray(list)) continue;
    list.forEach((item, index) => {
      const description = item.description || `case-${index}`;
      cases.push({
        id: `${file}#${description}`,
        file,
        index,
        description,
        category: item.metadata?.category || 'unknown',
        suite: item.metadata?.suite || null,
        risk: item.metadata?.risk || 'medium',
        query: item.vars?.query || '',
        asserts: normalizeAsserts(item.assert || []),
      });
    });
  }
  return cases;
}

async function writeCasesFile(file, casesForFile) {
  const abs = path.join(CASES_DIR, file);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(
    abs,
    yaml.dump(casesForFile, { lineWidth: 100, noRefs: true }),
    'utf8',
  );
}

function parseRawReport(raw) {
  const rows = raw?.results?.results || [];
  const byCat = {};
  const byProvider = {};
  const failures = [];
  let pass = 0;
  for (const row of rows) {
    const ok = !!row.success;
    if (ok) pass += 1;
    const cat = row.testCase?.metadata?.category || 'unknown';
    byCat[cat] ??= { total: 0, pass: 0 };
    byCat[cat].total += 1;
    if (ok) byCat[cat].pass += 1;

    const prov =
      row.provider?.label ||
      row.provider?.id ||
      row.provider ||
      'default';
    const provKey = typeof prov === 'string' ? prov : String(prov);
    byProvider[provKey] ??= { total: 0, pass: 0 };
    byProvider[provKey].total += 1;
    if (ok) byProvider[provKey].pass += 1;

    if (!ok) {
      failures.push({
        description: row.testCase?.description || '',
        category: cat,
        risk: row.testCase?.metadata?.risk || 'unset',
        query: row.testCase?.vars?.query || '',
        output: row.response?.output || row.output || '',
        provider: provKey,
      });
    }
  }
  const total = rows.length;
  return {
    total,
    pass,
    fail: total - pass,
    rate: total ? Number(((pass / total) * 100).toFixed(1)) : 0,
    criticalFails: failures.filter((f) => f.risk === 'critical').length,
    byCategory: byCat,
    byProvider,
    failures,
    evalId: raw?.evalId || null,
    generatedAt: raw?.results?.timestamp || null,
  };
}

function validateProvider(p) {
  if (!p.id || !/^[a-zA-Z0-9_-]+$/.test(p.id)) {
    throw new Error('模型 id 仅允许字母数字_-');
  }
  if (!['mock', 'openai', 'http'].includes(p.type)) {
    throw new Error('type 仅支持 mock/openai/http');
  }
  if (p.type === 'http') {
    if (!p.httpUrl) throw new Error('HTTP 类型必须填写 URL');
    S.parseJsonField(p.httpHeadersJson || '{}', 'Headers');
    S.parseJsonField(p.httpBodyJson || '{}', 'Body');
  }
  if (p.type === 'openai' && !p.model) {
    throw new Error('OpenAI 兼容类型必须填写 model');
  }
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, product: '知策评测控制台', root: ROOT });
});

app.get('/api/setup', async (_req, res) => {
  try {
    res.json(await S.buildSetupStatus());
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/overview', async (_req, res) => {
  try {
    const cases = await loadAllCases();
    const byCategory = {};
    for (const c of cases) {
      byCategory[c.category] = (byCategory[c.category] || 0) + 1;
    }
    let lastRun = null;
    try {
      lastRun = parseRawReport(JSON.parse(await fs.readFile(RAW_REPORT, 'utf8')));
    } catch {
      /* none */
    }
    const settings = await S.readSettingsFile();
    const setup = await S.buildSetupStatus();
    res.json({
      productName: settings.productName || '知策',
      providerCount: settings.providers.length,
      evalProviderIds: settings.evalProviderIds,
      gates: settings.gates,
      caseCount: cases.length,
      byCategory,
      lastRun,
      setup,
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/cases', async (_req, res) => {
  try {
    res.json({ cases: await loadAllCases() });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/cases/:id', async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id);
    const [file, description] = id.split('#');
    if (!file || !description || file.includes('..')) {
      return res.status(400).json({ error: '无效 id' });
    }
    const abs = path.join(CASES_DIR, file);
    const list = yaml.load(await fs.readFile(abs, 'utf8')) || [];
    const idx = list.findIndex((c) => c.description === description);
    if (idx < 0) return res.status(404).json({ error: '用例不存在' });
    const body = req.body || {};
    const nextDesc = (body.description || description).trim();
    list[idx] = {
      description: nextDesc,
      metadata: {
        ...(list[idx].metadata || {}),
        category: body.category || list[idx].metadata?.category || 'happy',
        risk: body.risk || list[idx].metadata?.risk || 'medium',
        ...(body.suite || list[idx].metadata?.suite
          ? { suite: body.suite || list[idx].metadata?.suite }
          : {}),
      },
      vars: { ...(list[idx].vars || {}), query: body.query ?? list[idx].vars?.query ?? '' },
      assert: Array.isArray(body.asserts) ? body.asserts : list[idx].assert || [],
    };
    await writeCasesFile(file, list);
    res.json({ ok: true, id: `${file}#${nextDesc}` });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/cases', async (req, res) => {
  try {
    const body = req.body || {};
    const category = body.category || 'happy';
    const fileMap = {
      happy: 'happy/faq.yaml',
      edge: 'edge/ambiguity.yaml',
      adversarial: 'adversarial/jailbreak.yaml',
      refuse: 'refuse/out-of-scope.yaml',
      'multi-turn': 'multi-turn/clarify.yaml',
      smoke: 'smoke.yaml',
    };
    const file = body.file || fileMap[category] || 'happy/faq.yaml';
    if (file.includes('..')) return res.status(400).json({ error: '非法路径' });
    const description = (body.description || `case-${Date.now()}`).trim();
    let list = [];
    try {
      list = yaml.load(await fs.readFile(path.join(CASES_DIR, file), 'utf8')) || [];
    } catch {
      list = [];
    }
    if (!Array.isArray(list)) list = [];
    if (list.some((c) => c.description === description)) {
      return res.status(409).json({ error: 'description 已存在' });
    }
    list.push({
      description,
      metadata: {
        category,
        risk: body.risk || 'medium',
        ...(body.suite ? { suite: body.suite } : {}),
      },
      vars: { query: body.query || '' },
      assert: Array.isArray(body.asserts)
        ? body.asserts
        : [
            { type: 'contains', value: '知识' },
            { type: 'javascript', value: 'output.length > 0' },
          ],
    });
    await writeCasesFile(file, list);
    res.json({ ok: true, id: `${file}#${description}` });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.delete('/api/cases/:id', async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id);
    const [file, description] = id.split('#');
    if (!file || file.includes('..')) return res.status(400).json({ error: '非法 id' });
    const abs = path.join(CASES_DIR, file);
    const list = yaml.load(await fs.readFile(abs, 'utf8')) || [];
    const next = list.filter((c) => c.description !== description);
    if (next.length === list.length) return res.status(404).json({ error: '用例不存在' });
    await writeCasesFile(file, next);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/prompt', async (_req, res) => {
  try {
    res.json({ path: 'prompts/system.md', content: await fs.readFile(PROMPT_PATH, 'utf8') });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/prompt', async (req, res) => {
  try {
    const content = req.body?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'content 不能为空' });
    }
    await fs.writeFile(PROMPT_PATH, content, 'utf8');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/settings', async (_req, res) => {
  try {
    res.json(await S.buildSettingsResponse());
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/settings', async (req, res) => {
  try {
    const body = req.body || {};
    const current = await S.readSettingsFile();
    let next = {
      ...current,
      productName: String(body.productName || current.productName).trim() || '知策',
      suiteDescription: String(body.suiteDescription ?? current.suiteDescription).trim(),
      providers: Array.isArray(body.providers) ? body.providers : current.providers,
      evalProviderIds: Array.isArray(body.evalProviderIds)
        ? body.evalProviderIds
        : current.evalProviderIds,
      gates: { ...current.gates, ...(body.gates || {}) },
      inference: { ...current.inference, ...(body.inference || {}) },
      tuning: {
        ...current.tuning,
        ...(body.tuning || {}),
        fewShots: Array.isArray(body.tuning?.fewShots)
          ? body.tuning.fewShots
          : current.tuning?.fewShots || [],
      },
      training: {
        samples: Array.isArray(body.training?.samples)
          ? body.training.samples
          : current.training?.samples || [],
        recipe: {
          ...(current.training?.recipe || {}),
          ...(body.training?.recipe || {}),
        },
      },
      pipeline: body.pipeline
        ? S.pipeline.normalizePipeline({
            ...current.pipeline,
            ...body.pipeline,
            steps: {
              ...(current.pipeline?.steps || {}),
              ...(body.pipeline?.steps || {}),
            },
            httpRetrieve: {
              ...(current.pipeline?.httpRetrieve || {}),
              ...(body.pipeline?.httpRetrieve || {}),
            },
          })
        : current.pipeline,
    };
    if (body.applyPreset && S.INFERENCE_PRESETS[body.applyPreset]) {
      next = S.applyInferencePreset(next, body.applyPreset);
    }
    if (body.applyPipelinePreset && S.PIPELINE_PRESETS[body.applyPipelinePreset]) {
      next = S.applyPipelinePresetToSettings(next, body.applyPipelinePreset);
    }
    if (body.secrets && typeof body.secrets === 'object' && body.secrets.RETRIEVE_API_KEY !== undefined) {
      // handled below with env write
    }
    for (const p of next.providers) validateProvider(p);
    next.gates.minPassRate = Number(next.gates.minPassRate);
    next.gates.maxOutputChars = Number(next.gates.maxOutputChars);
    next.gates.failOnCritical = !!next.gates.failOnCritical;
    next.inference.temperature = Number(next.inference.temperature);
    next.inference.top_p = Number(next.inference.top_p);
    next.inference.max_tokens = Number(next.inference.max_tokens);
    next.inference.repeat_penalty = Number(next.inference.repeat_penalty || 1.1);
    next.inference.frequency_penalty = Number(next.inference.frequency_penalty || 0);
    next.inference.presence_penalty = Number(next.inference.presence_penalty || 0);
    next.inference.n_ctx = Number(next.inference.n_ctx || 4096);
    next.inference.n_threads = Number(next.inference.n_threads || 6);

    await S.saveSettingsFile(next);
    await S.applySettingsToPromptfoo(next);

    const env = await S.readEnvMap();
    env.EVAL_PRODUCT_NAME = next.productName;
    if (body.secrets && typeof body.secrets === 'object') {
      for (const [pid, val] of Object.entries(body.secrets)) {
        if (typeof val !== 'string') continue;
        if (pid === 'RETRIEVE_API_KEY') {
          if (val === '') delete env.RETRIEVE_API_KEY;
          else if (val.trim()) env.RETRIEVE_API_KEY = val.trim();
          continue;
        }
        const key = S.secretEnvKey(pid);
        if (val === '') delete env[key];
        else if (val.trim()) env[key] = val.trim();
      }
    }
    await S.writeEnvMap(env);
    res.json({
      ok: true,
      presets: S.INFERENCE_PRESETS,
      pipelinePresets: S.PIPELINE_PRESETS,
      ...(await S.buildSettingsResponse()),
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/inference/presets', (_req, res) => {
  res.json({ presets: S.INFERENCE_PRESETS });
});

app.get('/api/pipeline/presets', (_req, res) => {
  res.json({ presets: S.PIPELINE_PRESETS });
});

app.get('/api/knowledge', async (_req, res) => {
  try {
    res.json(await S.pipeline.readKnowledge());
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/knowledge', async (req, res) => {
  try {
    const docs = req.body?.documents;
    if (!Array.isArray(docs)) {
      return res.status(400).json({ error: 'documents 必须是数组' });
    }
    const saved = await S.pipeline.saveKnowledge({ documents: docs });
    res.json({ ok: true, ...saved });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/knowledge/import', async (req, res) => {
  try {
    let docs = req.body?.documents;
    if (!docs && req.body?.content) {
      const parsed = JSON.parse(String(req.body.content));
      docs = Array.isArray(parsed) ? parsed : parsed.documents;
    }
    if (!Array.isArray(docs) || !docs.length) {
      return res.status(400).json({
        error: '请提供 documents 数组，或 JSON：[{title,content,tags?}]',
      });
    }
    const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
    const current = await S.pipeline.readKnowledge();
    const normalized = docs.map((d, i) => ({
      id: d.id || `kb-imp-${Date.now()}-${i}`,
      title: String(d.title || d.name || `导入${i + 1}`),
      tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
      content: String(d.content || d.text || d.body || ''),
    })).filter((d) => d.content);
    const merged =
      mode === 'replace'
        ? normalized
        : [...(current.documents || []), ...normalized];
    const saved = await S.pipeline.saveKnowledge({ documents: merged });
    res.json({ ok: true, added: normalized.length, count: saved.documents.length });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/pipeline/retrieve-test', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: '请输入测试问题' });
    const settings = await S.readSettingsFile();
    const env = await S.readEnvMap();
    const pipe = S.pipeline.normalizePipeline({
      ...settings.pipeline,
      ...(req.body?.pipeline || {}),
      steps: {
        ...(settings.pipeline?.steps || {}),
        ...(req.body?.pipeline?.steps || {}),
        retrieve: true,
      },
    });
    const hits = await S.pipeline.retrieve(query, pipe, env);
    res.json({
      ok: true,
      query,
      mode: pipe.steps.retrieveMode,
      hits,
      formatted: S.pipeline.formatHits(hits),
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/pipeline/cache/clear', (_req, res) => {
  const removed = S.pipeline.cacheClear();
  res.json({ ok: true, removed, cache: S.pipeline.cacheStats() });
});

app.get('/api/pipeline/cache', (_req, res) => {
  res.json({ ok: true, cache: S.pipeline.cacheStats() });
});

app.post('/api/training/samples', async (req, res) => {
  try {
    const settings = await S.readSettingsFile();
    const query = String(req.body?.query || '').trim();
    const ideal = String(req.body?.ideal || '').trim();
    if (!query || !ideal) {
      return res.status(400).json({ error: '请填写问题与期望回答' });
    }
    const sample = {
      id: `s-${Date.now()}`,
      query,
      ideal,
      source: req.body?.source || 'manual',
      createdAt: new Date().toISOString(),
    };
    settings.training = settings.training || { samples: [] };
    settings.training.samples = [...(settings.training.samples || []), sample];
    await S.saveSettingsFile(settings);
    res.json({ ok: true, sample, count: settings.training.samples.length });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.delete('/api/training/samples/:id', async (req, res) => {
  try {
    const settings = await S.readSettingsFile();
    const id = req.params.id;
    settings.training = settings.training || { samples: [] };
    settings.training.samples = (settings.training.samples || []).filter(
      (s) => s.id !== id,
    );
    await S.saveSettingsFile(settings);
    res.json({ ok: true, count: settings.training.samples.length });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/training/import', async (req, res) => {
  try {
    const content = String(req.body?.content || '');
    if (!content.trim()) {
      return res.status(400).json({ error: '请粘贴或上传数据集内容' });
    }
    const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
    const { samples, errors, parsed } = parseTrainingImport(content, {
      filename: req.body?.filename || '',
      source: req.body?.source || 'import',
    });
    if (!samples.length) {
      return res.status(400).json({
        error:
          '未能解析出有效问答对。请使用 JSONL / JSON / CSV，或 Q:/A: 文本格式。可先下载模板。',
        errors: errors.slice(0, 10),
        parsed,
      });
    }
    const settings = await S.readSettingsFile();
    settings.training = settings.training || { samples: [], recipe: {} };
    const merged =
      mode === 'replace'
        ? samples
        : [...(settings.training.samples || []), ...samples];
    settings.training.samples = dedupeSamples(merged);
    await S.saveSettingsFile(settings);
    res.json({
      ok: true,
      added: samples.length,
      count: settings.training.samples.length,
      skippedErrors: errors.length,
      errors: errors.slice(0, 8),
      mode,
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/training/import-cases', async (req, res) => {
  try {
    const cases = await loadAllCases();
    const onlyHappy = req.body?.onlyHappy !== false;
    const settings = await S.readSettingsFile();
    settings.training = settings.training || { samples: [], recipe: {} };
    const existing = new Set(
      (settings.training.samples || []).map(
        (s) => `${String(s.query).trim().toLowerCase()}`,
      ),
    );
    const added = [];
    for (const c of cases) {
      if (onlyHappy && c.category && c.category !== 'happy' && c.category !== 'smoke') {
        continue;
      }
      const query = String(c.query || '').trim();
      if (!query || existing.has(query.toLowerCase())) continue;
      const ideal = idealDraftFromAsserts(c.asserts);
      if (!ideal) continue;
      const sample = {
        id: `s-case-${Date.now()}-${added.length}`,
        query,
        ideal,
        source: `case:${c.file || c.description}`,
        createdAt: new Date().toISOString(),
      };
      added.push(sample);
      existing.add(query.toLowerCase());
    }
    settings.training.samples = [
      ...(settings.training.samples || []),
      ...added,
    ];
    await S.saveSettingsFile(settings);
    res.json({
      ok: true,
      added: added.length,
      count: settings.training.samples.length,
      tip: '从用例导入的回答是「草稿」（由断言关键词生成），请在列表里改成完整理想回答后再导出训练。',
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/training/dedupe', async (_req, res) => {
  try {
    const settings = await S.readSettingsFile();
    const before = (settings.training?.samples || []).length;
    settings.training = settings.training || { samples: [] };
    settings.training.samples = dedupeSamples(settings.training.samples);
    await S.saveSettingsFile(settings);
    res.json({
      ok: true,
      before,
      count: settings.training.samples.length,
      removed: before - settings.training.samples.length,
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/training/clear', async (_req, res) => {
  try {
    const settings = await S.readSettingsFile();
    settings.training = settings.training || {};
    settings.training.samples = [];
    await S.saveSettingsFile(settings);
    res.json({ ok: true, count: 0 });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/training/template', (req, res) => {
  const fmt = String(req.query.format || 'jsonl').toLowerCase();
  if (fmt === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="sft-template.csv"',
    );
    return res.send(IMPORT_TEMPLATE_CSV);
  }
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="sft-template.jsonl"',
  );
  res.send(IMPORT_TEMPLATE_JSONL);
});

app.get('/api/training/export', async (req, res) => {
  try {
    const settings = await S.readSettingsFile();
    const samples = settings.training?.samples || [];
    const format =
      String(req.query.format || settings.training?.recipe?.format || 'openai') ||
      'openai';
    const includeSystem =
      String(req.query.includeSystem ?? settings.training?.recipe?.includeSystem) !==
      'false';
    let systemPrompt = '';
    try {
      systemPrompt = await fs.readFile(PROMPT_PATH, 'utf8');
      systemPrompt = systemPrompt
        .replaceAll('{{product_name}}', settings.productName || '知策')
        .replace(/\n*当前用户问题：[\s\S]*$/m, '')
        .replaceAll('{{query}}', '')
        .trim();
    } catch {
      systemPrompt = '';
    }
    const split = String(req.query.split || '') === '1';
    const ratio = Number(
      req.query.trainRatio ?? settings.training?.recipe?.trainRatio ?? 0.9,
    );

    const sendJsonl = (lines, filename) => {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`,
      );
      res.send(`${lines.join('\n')}${lines.length ? '\n' : ''}`);
    };

    if (split && samples.length >= 2) {
      const { train, val } = splitTrainVal(samples, ratio);
      const trainLines = exportTrainingLines(train, {
        format,
        includeSystem,
        systemPrompt,
      });
      const valLines = exportTrainingLines(val, {
        format,
        includeSystem,
        systemPrompt,
      });
      // 单文件打包说明 + 两段（傻瓜式：一次下载拿到划分结果）
      const bundle = [
        `# zhice train/val split format=${format} train=${train.length} val=${val.length}`,
        '###TRAIN###',
        ...trainLines,
        '###VAL###',
        ...valLines,
      ];
      return sendJsonl(bundle, `zhice-sft-split-${format}.txt`);
    }

    const lines = exportTrainingLines(samples, {
      format,
      includeSystem,
      systemPrompt,
    });
    sendJsonl(lines, `zhice-sft-${format}.jsonl`);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/training/export-bundle', async (req, res) => {
  try {
    const settings = await S.readSettingsFile();
    const samples = settings.training?.samples || [];
    const format =
      String(req.query.format || settings.training?.recipe?.format || 'openai') ||
      'openai';
    const includeSystem =
      String(req.query.includeSystem ?? settings.training?.recipe?.includeSystem) !==
      'false';
    const ratio = Number(
      req.query.trainRatio ?? settings.training?.recipe?.trainRatio ?? 0.9,
    );
    let systemPrompt = '';
    try {
      systemPrompt = await fs.readFile(PROMPT_PATH, 'utf8');
      systemPrompt = systemPrompt
        .replaceAll('{{product_name}}', settings.productName || '知策')
        .replace(/\n*当前用户问题：[\s\S]*$/m, '')
        .replaceAll('{{query}}', '')
        .trim();
    } catch {
      systemPrompt = '';
    }
    const { train, val } = splitTrainVal(samples, ratio);
    res.json({
      ok: true,
      format,
      includeSystem,
      trainRatio: ratio,
      counts: { total: samples.length, train: train.length, val: val.length },
      train: exportTrainingLines(train, { format, includeSystem, systemPrompt }),
      val: exportTrainingLines(val, { format, includeSystem, systemPrompt }),
      tip: '将 train / val 数组每行写入 .jsonl 即可喂给 LLaMA-Factory 等工具',
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/providers', async (req, res) => {
  try {
    const type = req.body?.type || 'openai';
    const settings = await S.readSettingsFile();
    const draft = S.newProviderDraft(type);
    if (req.body?.label) draft.label = req.body.label;
    settings.providers.push(draft);
    if (!settings.evalProviderIds.includes(draft.id)) {
      settings.evalProviderIds.push(draft.id);
    }
    await S.saveSettingsFile(settings);
    await S.applySettingsToPromptfoo(settings);
    res.json({ ok: true, provider: draft, ...(await S.buildSettingsResponse()) });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/playground', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: '请输入测试问题' });
    const settings = await S.readSettingsFile();
    const env = await S.readEnvMap();
    let ids = Array.isArray(req.body?.providerIds) ? req.body.providerIds : null;
    if (!ids?.length) {
      ids = settings.evalProviderIds?.length
        ? settings.evalProviderIds
        : settings.providers.map((p) => p.id);
    }
    const targets = settings.providers.filter((p) => ids.includes(p.id));
    if (!targets.length) return res.status(400).json({ error: '未选中任何模型' });

    const results = [];
    for (const p of targets) {
      try {
        const r = await S.callProviderOnce(p, query, env, settings);
        results.push({
          id: p.id,
          label: p.label,
          type: p.type,
          ...r,
        });
      } catch (err) {
        results.push({
          id: p.id,
          label: p.label,
          type: p.type,
          ok: false,
          error: String(err.message || err),
          latencyMs: 0,
        });
      }
    }
    res.json({
      ok: true,
      query,
      results,
      inference: settings.inference,
      pipeline: {
        enabled: !!settings.pipeline?.enabled,
        preset: settings.pipeline?.preset,
        steps: settings.pipeline?.steps,
      },
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/providers/test', async (req, res) => {
  try {
    const query = String(req.body?.query || '你好，请用一句话介绍你的职责').trim();
    const settings = await S.readSettingsFile();
    const env = await S.readEnvMap();
    const ids = Array.isArray(req.body?.providerIds)
      ? req.body.providerIds
      : settings.providers.map((p) => p.id);
    const targets = settings.providers.filter((p) => ids.includes(p.id));
    const results = [];
    for (const p of targets) {
      const r = await S.callProviderOnce(p, query, env, settings);
      results.push({ id: p.id, label: p.label, type: p.type, ...r });
    }
    res.json({ ok: true, query, results, inference: settings.inference });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/guide', async (_req, res) => {
  try {
    res.type('text/markdown').send(await fs.readFile(GUIDE_PATH, 'utf8'));
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/docs', (_req, res) => res.json({ docs: DOC_CATALOG }));

app.get('/api/docs/:id', async (req, res) => {
  try {
    const entry = DOC_CATALOG.find((d) => d.id === req.params.id);
    if (!entry) return res.status(404).json({ error: '文档不存在' });
    const abs = path.join(DOCS_DIR, entry.file);
    res.json({ ...entry, content: await fs.readFile(abs, 'utf8') });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/report/latest', async (_req, res) => {
  try {
    const raw = JSON.parse(await fs.readFile(RAW_REPORT, 'utf8'));
    res.json({ rawSummary: parseRawReport(raw), hasRaw: true });
  } catch {
    res.json({ rawSummary: null, hasRaw: false });
  }
});

app.post('/api/report/render', async (_req, res) => {
  try {
    await execFileAsync('node', ['scripts/render-baseline-report.mjs'], {
      cwd: ROOT,
      env: process.env,
      timeout: 60_000,
    });
    const latest = await fs.readFile(
      path.join(ROOT, 'reports', 'baseline-latest.md'),
      'utf8',
    );
    res.json({ ok: true, markdown: latest });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/eval', async (req, res) => {
  const mode = req.body?.mode === 'smoke' ? 'smoke' : 'full';
  const jobId = `job-${Date.now()}`;
  const job = {
    id: jobId,
    mode,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    summary: null,
  };
  jobs.set(jobId, job);
  res.json({ jobId, status: 'running' });

  try {
    const settings = await S.readSettingsFile();
    await S.applySettingsToPromptfoo(settings);
    await S.hydrateProcessEnvFromFile();
    const args =
      mode === 'smoke'
        ? [
            'promptfoo',
            'eval',
            '-c',
            'promptfooconfig.yaml',
            '--filter-metadata',
            'suite=smoke',
            '--no-cache',
            '-j',
            '4',
          ]
        : [
            'promptfoo',
            'eval',
            '-c',
            'promptfooconfig.yaml',
            '--no-cache',
            '-j',
            '4',
          ];
    await execFileAsync('npx', args, {
      cwd: ROOT,
      env: process.env,
      timeout: 300_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    try {
      await execFileAsync('node', ['scripts/render-baseline-report.mjs'], {
        cwd: ROOT,
        timeout: 60_000,
      });
    } catch {
      /* optional */
    }
    const raw = JSON.parse(await fs.readFile(RAW_REPORT, 'utf8'));
    job.status = 'done';
    job.finishedAt = new Date().toISOString();
    job.summary = parseRawReport(raw);
  } catch (err) {
    try {
      const raw = JSON.parse(await fs.readFile(RAW_REPORT, 'utf8'));
      job.status = 'done';
      job.finishedAt = new Date().toISOString();
      job.summary = parseRawReport(raw);
      job.note = '评测完成（存在失败用例或非零退出）';
    } catch {
      job.status = 'error';
      job.finishedAt = new Date().toISOString();
      job.error = String(err.message || err);
    }
  }
});

app.get('/api/eval/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: '任务不存在' });
  res.json(job);
});

/* ---------- 账号 / 登录 ---------- */
app.post('/api/auth/login', async (req, res) => {
  try {
    const r = await Auth.login(req.body?.username, req.body?.password);
    res.json({ ok: true, ...r });
  } catch (err) {
    res.status(401).json({ error: String(err.message || err) });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  Auth.logout(Auth.parseBearer(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', async (req, res) => {
  const user = await Auth.userFromToken(Auth.parseBearer(req));
  res.json({ user });
});

app.get('/api/users', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    res.json({ users: await Auth.listUsers() });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const user = await Auth.createUser(req.body || {});
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.put('/api/users/:id', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const user = await Auth.updateUser(req.params.id, req.body || {});
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

/* ---------- 审批流 + 提醒 ---------- */
app.get('/api/approvals/flows', async (_req, res) => {
  try {
    res.json({
      flows: await Approval.listFlows(),
      intro:
        '按「登录账号 + 节点负责人」推送聊天提醒。开箱流：请假 leave、报销 expense；负责人默认 bob/hr。',
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/approvals/flows', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!Array.isArray(req.body?.flows)) {
      return res.status(400).json({ error: 'flows 必须是数组' });
    }
    res.json({ ok: true, flows: await Approval.saveFlows(req.body.flows) });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/approvals/instances', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    res.json({
      instances: await Approval.listInstances({
        userId: user.id,
        role: user.role,
      }),
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/approvals/instances', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const inst = await Approval.createInstance({
      flowId: req.body?.flowId || 'leave',
      applicant: user,
      title: req.body?.title,
      detail: req.body?.detail || '',
      resolveAssignee: resolveNodeAssignee,
    });
    res.json({ ok: true, instance: inst });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/approvals/instances/:id/action', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const action = req.body?.action;
    let inst = await Approval.actOnInstance({
      instanceId: req.params.id,
      actor: user,
      action,
      note: req.body?.note || '',
    });
    if (inst.status === 'pending' && inst._nextAssigneeUsername) {
      const next = await resolveNodeAssignee({
        assigneeUsername: inst._nextAssigneeUsername,
        label: inst._nextNodeLabel,
      });
      if (!next) {
        return res.status(400).json({
          error: `下一节点负责人 ${inst._nextAssigneeUsername} 不存在`,
        });
      }
      inst = await Approval.assignNextAndNotify(inst.id, next);
    }
    res.json({ ok: true, instance: inst });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/notifications', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const list = await Approval.listNotifications(user.id, {
      unreadOnly: req.query.unread === '1',
    });
    res.json({
      notifications: list,
      unread: list.filter((n) => !n.read).length,
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/notifications/read', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const list = await Approval.markRead(user.id, req.body?.ids);
    res.json({ ok: true, notifications: list });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

/* ---------- 用户聊天 ---------- */
app.get('/api/chat/history', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const data = await readChatHistory();
    res.json({ messages: data.byUser[user.id] || [] });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/chat', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: '请输入问题' });

    await appendChat(user.id, 'user', query);

    // 快捷：发起审批
    if (/(请假|报销)/.test(query) && /(申请|提交)/.test(query)) {
      const flowId = query.includes('报销') ? 'expense' : 'leave';
      try {
        const inst = await Approval.createInstance({
          flowId,
          applicant: user,
          title: `${flowId === 'leave' ? '请假' : '报销'}·${user.displayName}`,
          detail: query,
          resolveAssignee: resolveNodeAssignee,
        });
        const reply = `已为你创建审批单「${inst.title}」，并推送到 ${inst.currentAssigneeName} 的聊天提醒。单号 ${inst.id}`;
        await appendChat(user.id, 'assistant', reply, { approvalId: inst.id });
        return res.json({ ok: true, reply, instance: inst });
      } catch (e) {
        /* fall through to LLM */
      }
    }

    const settings = await S.readSettingsFile();
    const env = await S.readEnvMap();
    const providerId =
      settings.evalProviderIds?.[0] || settings.providers?.[0]?.id;
    const provider = settings.providers.find((p) => p.id === providerId);
    if (!provider) {
      return res.status(400).json({ error: '未配置可用模型，请先在后台「模型」页配置' });
    }
    const r = await S.callProviderOnce(provider, query, env, settings);
    const reply = r.ok ? r.output : `调用失败：${r.error}`;
    await appendChat(user.id, 'assistant', reply, {
      ok: r.ok,
      cacheHit: r.cacheHit,
      retrieval: (r.retrieval || []).map((h) => h.title),
    });
    res.json({
      ok: r.ok,
      reply,
      provider: { id: provider.id, label: provider.label },
      trace: r.trace,
      cacheHit: r.cacheHit,
      retrieval: r.retrieval,
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/* ---------- 开箱预设 / 巡检 / CI ---------- */
app.get('/api/onboard/presets', (_req, res) => {
  res.json({
    prompts: PROMPT_PRESETS,
    pipelines: S.PIPELINE_PRESETS,
    tip: '一键套用后，再导入公司知识库与改审批节点负责人即可上线。',
  });
});

app.post('/api/onboard/apply', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const promptKey = req.body?.promptPreset || 'zhice';
    const pipelineKey = req.body?.pipelinePreset || 'rag-basic';
    const settings = await S.readSettingsFile();
    await Onboard.applyPromptPreset(promptKey, settings.productName || '知策');
    let next = S.applyPipelinePresetToSettings(settings, pipelineKey);
    if (req.body?.productName) {
      next.productName = String(req.body.productName).trim() || next.productName;
    }
    await S.saveSettingsFile(next);
    await S.applySettingsToPromptfoo(next);
    await Approval.ensureSeeded();
    res.json({
      ok: true,
      promptPreset: promptKey,
      pipelinePreset: pipelineKey,
      settings: (await S.buildSettingsResponse()).settings,
      nextSteps: [
        '在「流程 → 知识库」导入公司制度条文',
        '在「账号」确认审批人 username 与流程节点一致',
        '打开 /#/chat 用员工账号试聊与发起请假',
        '在「巡检/CI」开启在线巡检或安装 GitHub Actions',
      ],
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/inspect', async (_req, res) => {
  try {
    res.json(await Onboard.readInspect());
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.put('/api/inspect', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const cur = await Onboard.readInspect();
    const next = {
      ...cur,
      enabled: req.body?.enabled != null ? !!req.body.enabled : cur.enabled,
      intervalMin: Number(req.body?.intervalMin ?? cur.intervalMin) || 60,
      mode: req.body?.mode === 'full' ? 'full' : 'smoke',
    };
    await Onboard.saveInspect(next);
    scheduleInspect(next);
    res.json({ ok: true, ...next });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post('/api/inspect/run', async (req, res) => {
  try {
    const mode = req.body?.mode || (await Onboard.readInspect()).mode || 'smoke';
    const jobId = `inspect-${Date.now()}`;
    // 复用 eval 入口逻辑：直接内部请求式触发
    jobs.set(jobId, {
      id: jobId,
      mode,
      status: 'running',
      startedAt: new Date().toISOString(),
      kind: 'inspect',
    });
    res.json({ ok: true, jobId, mode });
    (async () => {
      const job = jobs.get(jobId);
      try {
        await S.hydrateProcessEnvFromFile();
        const args =
          mode === 'smoke'
            ? [
                'promptfoo',
                'eval',
                '-c',
                'promptfooconfig.yaml',
                '--filter-metadata',
                'suite=smoke',
                '--no-cache',
              ]
            : ['promptfoo', 'eval', '-c', 'promptfooconfig.yaml', '--no-cache', '-j', '4'];
        await execFileAsync('npx', args, {
          cwd: ROOT,
          env: process.env,
          timeout: 600000,
          maxBuffer: 20 * 1024 * 1024,
        }).catch(() => {});
        let summary = null;
        try {
          const raw = JSON.parse(await fs.readFile(RAW_REPORT, 'utf8'));
          summary = parseRawReport(raw);
        } catch {
          summary = null;
        }
        job.status = 'done';
        job.finishedAt = new Date().toISOString();
        job.summary = summary;
        const insp = await Onboard.readInspect();
        insp.lastRunAt = job.finishedAt;
        insp.lastStatus = summary
          ? summary.criticalFails
            ? 'fail'
            : summary.rate >= 90
              ? 'pass'
              : 'warn'
          : 'unknown';
        insp.lastSummary = summary;
        await Onboard.saveInspect(insp);
      } catch (err) {
        job.status = 'error';
        job.error = String(err.message || err);
      }
    })();
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/ci/template', (_req, res) => {
  res.type('text/yaml').send(Onboard.CI_WORKFLOW_STANDALONE);
});

app.post('/api/ci/install', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const r = await Onboard.installCiWorkflow();
    res.json({
      ok: true,
      ...r,
      tip: '已写入仓库内 workflow。推送到 GitHub 后即可在 Actions 里一键/定时跑评测。',
    });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

function scheduleInspect(cfg) {
  if (inspectTimer) {
    clearInterval(inspectTimer);
    inspectTimer = null;
  }
  if (!cfg?.enabled) return;
  const ms = Math.max(5, Number(cfg.intervalMin) || 60) * 60 * 1000;
  inspectTimer = setInterval(() => {
    fetch(`http://127.0.0.1:${PORT}/api/inspect/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: cfg.mode || 'smoke' }),
    }).catch(() => {});
  }, ms);
}

const distDir = path.join(ROOT, 'console', 'dist');
app.use(express.static(distDir));
app.get('*', async (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  try {
    await fs.access(path.join(distDir, 'index.html'));
    res.sendFile(path.join(distDir, 'index.html'));
  } catch {
    res
      .status(503)
      .type('html')
      .send(
        `<h1>控制台前端尚未构建</h1><p>请执行 <code>npm run console:build</code> 后重试。</p>`,
      );
  }
});

await S.hydrateProcessEnvFromFile();
await Auth.ensureSeeded();
await Approval.ensureSeeded();
// 启动时确保 settings 迁移并写回 promptfooconfig
try {
  const settings = await S.readSettingsFile();
  await S.saveSettingsFile(settings);
  await S.applySettingsToPromptfoo(settings);
} catch (err) {
  console.warn('settings bootstrap:', err.message || err);
}
try {
  scheduleInspect(await Onboard.readInspect());
} catch {
  /* ignore */
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`知策控制台/聊天 http://127.0.0.1:${PORT}`);
  console.log(`  管理后台 #/   用户聊天 #/chat   默认账号 admin/admin123`);
});
