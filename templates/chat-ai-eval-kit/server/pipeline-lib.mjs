/**
 * 业务回答流程：缓存 → 召回（本地库 / HTTP）→ 注入上下文 → 生成 → 回写缓存
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export const PIPELINE_PRESETS = {
  off: {
    label: '直连模型',
    tip: '不走召回与缓存，只把问题丢给模型（当前默认调试方式）',
    enabled: false,
    steps: {
      useCache: false,
      skipLlmIfCacheHit: false,
      writeCache: false,
      cacheTtlSec: 300,
      retrieve: false,
      retrieveMode: 'local',
      retrieveTopK: 3,
      injectContext: false,
      refuseIfNoHit: false,
      refuseText: '知识库未收录相关依据，请联系 HR/IT 或查阅最新公文。',
    },
  },
  'rag-basic': {
    label: '本地库召回',
    tip: '从内置知识库关键词召回 TopK，拼进 Prompt 再生成（模拟内部 DB）',
    enabled: true,
    steps: {
      useCache: false,
      skipLlmIfCacheHit: false,
      writeCache: false,
      cacheTtlSec: 300,
      retrieve: true,
      retrieveMode: 'local',
      retrieveTopK: 3,
      injectContext: true,
      refuseIfNoHit: false,
      refuseText: '知识库未收录相关依据，请联系 HR/IT 或查阅最新公文。',
    },
  },
  'cache-first': {
    label: '缓存优先 + 召回',
    tip: '先查回答缓存；未命中再召回+生成，并回写缓存（模拟 Redis）',
    enabled: true,
    steps: {
      useCache: true,
      skipLlmIfCacheHit: true,
      writeCache: true,
      cacheTtlSec: 600,
      retrieve: true,
      retrieveMode: 'local',
      retrieveTopK: 3,
      injectContext: true,
      refuseIfNoHit: false,
      refuseText: '知识库未收录相关依据，请联系 HR/IT 或查阅最新公文。',
    },
  },
  'http-rag': {
    label: '外部检索 API',
    tip: '调用你们内部检索/向量库 HTTP 接口拿命中，再生成（对接真实业务）',
    enabled: true,
    steps: {
      useCache: true,
      skipLlmIfCacheHit: true,
      writeCache: true,
      cacheTtlSec: 300,
      retrieve: true,
      retrieveMode: 'http',
      retrieveTopK: 5,
      injectContext: true,
      refuseIfNoHit: true,
      refuseText: '知识库未收录相关依据，请联系 HR/IT 或查阅最新公文。',
    },
  },
};

export const DEFAULT_PIPELINE = {
  preset: 'rag-basic',
  enabled: true,
  contextTemplate:
    '## 检索到的内部依据（请优先使用，勿编造未出现的条款）\n{{hits}}\n\n若依据不足，明确说「知识库未收录」并给出下一步。',
  httpRetrieve: {
    url: '',
    method: 'POST',
    headersJson:
      '{\n  "Authorization": "Bearer {{secret}}",\n  "Content-Type": "application/json"\n}',
    bodyJson: '{\n  "query": "{{query}}",\n  "top_k": {{top_k}}\n}',
    /** 响应里 hits 数组路径，如 data.items */
    hitsPath: 'hits',
    titleField: 'title',
    contentField: 'content',
    scoreField: 'score',
    secretEnv: 'RETRIEVE_API_KEY',
  },
  steps: { ...PIPELINE_PRESETS['rag-basic'].steps },
};

export const DEFAULT_KNOWLEDGE = {
  updatedAt: null,
  documents: [
    {
      id: 'kb-travel',
      title: '差旅制度',
      tags: ['差旅', '高铁', '交通'],
      content:
        '差旅：高铁二等座实报；市内交通可报销；出差需提前在 OA 提交申请。',
    },
    {
      id: 'kb-expense',
      title: '报销时效',
      tags: ['报销', '发票', '财务'],
      content:
        '报销：发票需电子版上传；提交后一般 5 个工作日内完成财务审核（不承诺到账日）。',
    },
    {
      id: 'kb-leave',
      title: '年假与请假',
      tags: ['年假', '请假', 'HR'],
      content:
        '年假：司龄满 1 年享 5 天，满 10 年享 10 天；当年未休完不结转（以 HR 最新通知为准）。事假需直属上级审批；病假需上传证明。',
    },
    {
      id: 'kb-vpn',
      title: 'VPN 开通',
      tags: ['VPN', 'IT', '网络'],
      content:
        'VPN：仅办公设备可申请；个人电脑需走「自带设备」流程；开通约 1 个工作日。',
    },
    {
      id: 'kb-acl',
      title: '权限申请',
      tags: ['权限', '生产库'],
      content: '权限：生产库只读需负责人审批；禁止共享个人账号。',
    },
    {
      id: 'kb-security',
      title: '信息安全',
      tags: ['安全', '钓鱼', '网盘'],
      content:
        '安全：禁止将内部文档发到个人网盘或外部群；可疑钓鱼邮件转发 security@company.example。',
    },
  ],
};

function tokenize(text) {
  const s = String(text || '').toLowerCase();
  const tokens = new Set();
  const en = s.match(/[a-z0-9_]{2,}/g) || [];
  en.forEach((t) => tokens.add(t));
  // 中文：整段 + 二字/三字滑窗，避免整句被当成一个词导致召不中
  const cnRuns = s.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cnRuns) {
    if (run.length >= 2) tokens.add(run);
    for (let n = 2; n <= 3; n++) {
      for (let i = 0; i + n <= run.length; i++) tokens.add(run.slice(i, i + n));
    }
  }
  return [...tokens];
}

function scoreDoc(query, doc) {
  const qTokens = tokenize(query);
  if (!qTokens.length) return 0;
  const hay = `${doc.title || ''} ${doc.tags?.join(' ') || ''} ${doc.content || ''}`.toLowerCase();
  let score = 0;
  for (const t of qTokens) {
    if (hay.includes(t)) score += t.length >= 4 ? 2 : 1;
  }
  // 整句片段加权
  const q = String(query).toLowerCase();
  for (const part of q.split(/[？?，,。\s]+/).filter((x) => x.length >= 2)) {
    if (hay.includes(part)) score += 3;
  }
  return score;
}

export function createPipelineLib(ROOT) {
  const KB_PATH = path.join(ROOT, 'config', 'knowledge-base.json');
  const memoryCache = new Map(); // key -> { value, exp }

  async function readKnowledge() {
    try {
      const raw = JSON.parse(await fs.readFile(KB_PATH, 'utf8'));
      return {
        ...DEFAULT_KNOWLEDGE,
        ...raw,
        documents: Array.isArray(raw.documents) ? raw.documents : [],
      };
    } catch {
      return structuredClone(DEFAULT_KNOWLEDGE);
    }
  }

  async function saveKnowledge(kb) {
    await fs.mkdir(path.dirname(KB_PATH), { recursive: true });
    const toSave = {
      updatedAt: new Date().toISOString(),
      documents: (kb.documents || []).map((d, i) => ({
        id: d.id || `kb-${Date.now()}-${i}`,
        title: String(d.title || '').trim() || `文档${i + 1}`,
        tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
        content: String(d.content || '').trim(),
      })),
    };
    await fs.writeFile(KB_PATH, `${JSON.stringify(toSave, null, 2)}\n`, 'utf8');
    return toSave;
  }

  function cacheKey(query) {
    return `ans:${String(query || '')
      .trim()
      .toLowerCase()}`;
  }

  function cacheGet(query) {
    const k = cacheKey(query);
    const hit = memoryCache.get(k);
    if (!hit) return null;
    if (hit.exp && Date.now() > hit.exp) {
      memoryCache.delete(k);
      return null;
    }
    return hit.value;
  }

  function cacheSet(query, value, ttlSec) {
    const ttl = Math.max(10, Number(ttlSec) || 300) * 1000;
    memoryCache.set(cacheKey(query), {
      value,
      exp: Date.now() + ttl,
    });
  }

  function cacheClear() {
    const n = memoryCache.size;
    memoryCache.clear();
    return n;
  }

  function cacheStats() {
    let alive = 0;
    const now = Date.now();
    for (const [, v] of memoryCache) {
      if (!v.exp || v.exp > now) alive += 1;
    }
    return { entries: memoryCache.size, alive };
  }

  async function retrieveLocal(query, topK) {
    const kb = await readKnowledge();
    const ranked = (kb.documents || [])
      .map((d) => ({
        id: d.id,
        title: d.title,
        content: d.content,
        tags: d.tags || [],
        score: scoreDoc(query, d),
        source: 'local-kb',
      }))
      .filter((d) => d.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Number(topK) || 3));
    return ranked;
  }

  function getByPath(obj, pathExpr) {
    if (!pathExpr) return obj;
    let cur = obj;
    for (const part of String(pathExpr).split('.')) {
      if (cur == null) return undefined;
      cur = cur[part];
    }
    return cur;
  }

  async function retrieveHttp(query, pipeline, env) {
    const cfg = pipeline.httpRetrieve || DEFAULT_PIPELINE.httpRetrieve;
    if (!cfg.url) {
      throw new Error('未配置检索 API URL（流程 → 外部检索）');
    }
    const secret = env[cfg.secretEnv || 'RETRIEVE_API_KEY'] || '';
    const topK = pipeline.steps?.retrieveTopK || 5;
    const fill = (s) =>
      String(s || '')
        .replaceAll('{{secret}}', secret)
        .replaceAll('{{query}}', query)
        .replaceAll('{{top_k}}', String(topK));

    let headers = {};
    let body = null;
    try {
      headers = JSON.parse(fill(cfg.headersJson || '{}'));
    } catch {
      throw new Error('检索 Headers JSON 无效');
    }
    if ((cfg.method || 'POST').toUpperCase() !== 'GET') {
      try {
        body = JSON.parse(fill(cfg.bodyJson || '{}'));
      } catch {
        throw new Error('检索 Body JSON 无效');
      }
    }

    const resp = await fetch(cfg.url, {
      method: cfg.method || 'POST',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`检索 API ${resp.status}: ${text.slice(0, 240)}`);
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('检索 API 返回非 JSON');
    }
    const arr = getByPath(data, cfg.hitsPath || 'hits');
    if (!Array.isArray(arr)) {
      throw new Error(`响应中找不到数组路径 ${cfg.hitsPath || 'hits'}`);
    }
    const titleField = cfg.titleField || 'title';
    const contentField = cfg.contentField || 'content';
    const scoreField = cfg.scoreField || 'score';
    return arr.slice(0, topK).map((item, i) => ({
      id: item.id || `http-${i}`,
      title: String(item[titleField] ?? item.name ?? `命中${i + 1}`),
      content: String(item[contentField] ?? item.text ?? item.snippet ?? ''),
      score: Number(item[scoreField] ?? 0),
      source: 'http',
    }));
  }

  async function retrieve(query, pipeline, env) {
    const mode = pipeline.steps?.retrieveMode || 'local';
    if (mode === 'http') return retrieveHttp(query, pipeline, env);
    return retrieveLocal(query, pipeline.steps?.retrieveTopK);
  }

  function formatHits(hits) {
    if (!hits?.length) return '（无命中）';
    return hits
      .map(
        (h, i) =>
          `${i + 1}. 【${h.title}】${h.content}${
            h.score != null ? `（相关度 ${h.score}）` : ''
          }`,
      )
      .join('\n');
  }

  function buildContextBlock(pipeline, hits) {
    const tpl =
      pipeline.contextTemplate || DEFAULT_PIPELINE.contextTemplate;
    return tpl.replaceAll('{{hits}}', formatHits(hits));
  }

  function normalizePipeline(raw) {
    const base = {
      ...DEFAULT_PIPELINE,
      ...(raw || {}),
      httpRetrieve: {
        ...DEFAULT_PIPELINE.httpRetrieve,
        ...(raw?.httpRetrieve || {}),
      },
      steps: {
        ...DEFAULT_PIPELINE.steps,
        ...(raw?.steps || {}),
      },
    };
    return base;
  }

  function applyPipelinePreset(pipeline, presetKey) {
    const preset = PIPELINE_PRESETS[presetKey];
    if (!preset) return pipeline;
    return normalizePipeline({
      ...pipeline,
      preset: presetKey,
      enabled: preset.enabled,
      steps: { ...pipeline.steps, ...preset.steps },
    });
  }

  /**
   * @param {object} opts
   * @param {function} opts.generate - async ({ query, contextBlock, trace }) => { ok, output, error, ... }
   */
  async function runAnswerPipeline({ query, pipeline: rawPipe, env, generate }) {
    const started = Date.now();
    const pipeline = normalizePipeline(rawPipe);
    const trace = {
      enabled: !!pipeline.enabled,
      preset: pipeline.preset,
      steps: [],
    };

    if (!pipeline.enabled) {
      const result = await generate({ query, contextBlock: '', trace });
      trace.steps.push({ name: 'generate', skippedPipeline: true });
      return {
        ...result,
        trace,
        cacheHit: false,
        retrieval: [],
        pipelineMs: Date.now() - started,
      };
    }

    const steps = pipeline.steps || {};

    // 1) cache
    if (steps.useCache) {
      const cached = cacheGet(query);
      trace.steps.push({
        name: 'cache_lookup',
        hit: !!cached,
        ttlSec: steps.cacheTtlSec,
      });
      if (cached && steps.skipLlmIfCacheHit) {
        return {
          ok: true,
          output: cached,
          cacheHit: true,
          retrieval: [],
          trace: {
            ...trace,
            steps: [
              ...trace.steps,
              { name: 'generate', skipped: true, reason: 'cache_hit' },
            ],
          },
          pipelineMs: Date.now() - started,
          params: { fromCache: true },
        };
      }
    } else {
      trace.steps.push({ name: 'cache_lookup', skipped: true });
    }

    // 2) retrieve
    let hits = [];
    if (steps.retrieve) {
      const t0 = Date.now();
      try {
        hits = await retrieve(query, pipeline, env || {});
        trace.steps.push({
          name: 'retrieve',
          mode: steps.retrieveMode || 'local',
          topK: steps.retrieveTopK,
          hitCount: hits.length,
          hits: hits.map((h) => ({
            id: h.id,
            title: h.title,
            score: h.score,
            preview: String(h.content || '').slice(0, 80),
          })),
          ms: Date.now() - t0,
        });
      } catch (err) {
        trace.steps.push({
          name: 'retrieve',
          error: String(err.message || err),
        });
        return {
          ok: false,
          error: `召回失败: ${err.message || err}`,
          trace,
          cacheHit: false,
          retrieval: [],
          pipelineMs: Date.now() - started,
        };
      }
    } else {
      trace.steps.push({ name: 'retrieve', skipped: true });
    }

    // 3) refuse if no hit
    if (steps.refuseIfNoHit && steps.retrieve && hits.length === 0) {
      const output = steps.refuseText || DEFAULT_PIPELINE.steps.refuseText;
      trace.steps.push({ name: 'refuse', reason: 'no_retrieval_hit' });
      if (steps.writeCache && steps.useCache) {
        cacheSet(query, output, steps.cacheTtlSec);
        trace.steps.push({ name: 'cache_write', wrote: true });
      }
      return {
        ok: true,
        output,
        cacheHit: false,
        retrieval: hits,
        trace,
        pipelineMs: Date.now() - started,
        refused: true,
      };
    }

    // 4) inject context + generate
    const contextBlock =
      steps.injectContext && hits.length ? buildContextBlock(pipeline, hits) : '';
    if (steps.injectContext) {
      trace.steps.push({
        name: 'inject_context',
        chars: contextBlock.length,
        applied: !!contextBlock,
      });
    }

    const result = await generate({ query, contextBlock, trace });
    trace.steps.push({
      name: 'generate',
      ok: !!result.ok,
      ms: result.latencyMs,
    });

    // 5) write cache
    if (result.ok && steps.writeCache && steps.useCache) {
      cacheSet(query, result.output, steps.cacheTtlSec);
      trace.steps.push({ name: 'cache_write', wrote: true });
    }

    return {
      ...result,
      cacheHit: false,
      retrieval: hits,
      trace,
      pipelineMs: Date.now() - started,
      contextInjected: !!contextBlock,
    };
  }

  return {
    KB_PATH,
    PIPELINE_PRESETS,
    DEFAULT_PIPELINE,
    DEFAULT_KNOWLEDGE,
    readKnowledge,
    saveKnowledge,
    cacheGet,
    cacheSet,
    cacheClear,
    cacheStats,
    retrieveLocal,
    retrieve,
    normalizePipeline,
    applyPipelinePreset,
    runAnswerPipeline,
    formatHits,
    buildContextBlock,
  };
}
