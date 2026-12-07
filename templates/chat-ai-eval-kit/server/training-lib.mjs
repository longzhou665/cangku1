/**
 * 训练数据解析 / 规范化 / 导出（SFT 常用格式）
 */

function trimStr(v) {
  return String(v ?? '').trim();
}

function pairFromMessages(messages) {
  if (!Array.isArray(messages) || !messages.length) return null;
  let user = '';
  let assistant = '';
  for (const m of messages) {
    const role = String(m?.role || '').toLowerCase();
    const content = trimStr(m?.content);
    if (!content) continue;
    if (role === 'user' || role === 'human') user = content;
    if (role === 'assistant' || role === 'gpt' || role === 'bot') assistant = content;
  }
  if (user && assistant) return { query: user, ideal: assistant };
  return null;
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (Array.isArray(raw.messages)) {
    return pairFromMessages(raw.messages);
  }
  if (Array.isArray(raw.conversations)) {
    const mapped = raw.conversations.map((c) => ({
      role: c.from === 'human' || c.from === 'user' ? 'user' : 'assistant',
      content: c.value || c.content,
    }));
    return pairFromMessages(mapped);
  }
  const query = trimStr(
    raw.query ??
      raw.question ??
      raw.prompt ??
      raw.instruction ??
      raw.input ??
      raw.user ??
      raw.human,
  );
  const ideal = trimStr(
    raw.ideal ??
      raw.answer ??
      raw.response ??
      raw.output ??
      raw.completion ??
      raw.assistant ??
      raw.gpt,
  );
  // Alpaca: instruction + optional input → query
  if (!query && trimStr(raw.instruction)) {
    const inst = trimStr(raw.instruction);
    const inp = trimStr(raw.input);
    const q = inp ? `${inst}\n${inp}` : inst;
    const a = trimStr(raw.output ?? raw.response);
    if (q && a) return { query: q, ideal: a };
  }
  if (query && ideal) return { query, ideal };
  return null;
}

function parseJsonLike(text) {
  const t = text.trim();
  if (!t) return [];
  // JSON array / object
  if (t.startsWith('[') || t.startsWith('{')) {
    try {
      const data = JSON.parse(t);
      if (Array.isArray(data)) return data;
      if (data && typeof data === 'object') {
        if (Array.isArray(data.samples)) return data.samples;
        if (Array.isArray(data.data)) return data.data;
        return [data];
      }
    } catch {
      // fall through to JSONL
    }
  }
  // JSONL
  const rows = [];
  for (const line of t.split(/\r?\n/)) {
    const L = line.trim();
    if (!L || L.startsWith('#')) continue;
    try {
      rows.push(JSON.parse(L));
    } catch {
      // ignore bad line; try Q/A below
    }
  }
  if (rows.length) return rows;
  return [];
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const split = (line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (q && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if ((ch === ',' || ch === '\t') && !q) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const header = split(lines[0]).map((h) => h.toLowerCase().replace(/^\ufeff/, ''));
  const qi = header.findIndex((h) =>
    ['query', 'question', 'prompt', 'instruction', 'input', 'user', '问', '问题'].includes(h),
  );
  const ai = header.findIndex((h) =>
    ['ideal', 'answer', 'response', 'output', 'assistant', 'completion', '答', '回答', '期望'].includes(
      h,
    ),
  );
  if (qi < 0 || ai < 0) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = split(lines[i]);
    rows.push({ query: cols[qi], ideal: cols[ai] });
  }
  return rows;
}

function parseQaBlocks(text) {
  const rows = [];
  const blocks = text.split(/\n(?=Q[:：]|问[:：]|用户[:：])/i);
  for (const b of blocks) {
    const qm = b.match(/(?:Q|问|用户)\s*[:：]\s*([\s\S]*?)(?=\n\s*(?:A|答|助手)\s*[:：]|$)/i);
    const am = b.match(/(?:A|答|助手)\s*[:：]\s*([\s\S]*)/i);
    if (qm && am) {
      const query = trimStr(qm[1]);
      const ideal = trimStr(am[1]);
      if (query && ideal) rows.push({ query, ideal });
    }
  }
  return rows;
}

export function parseTrainingImport(content, opts = {}) {
  const text = String(content || '');
  const source = opts.source || 'import';
  const filename = String(opts.filename || '').toLowerCase();
  let rawRows = [];

  if (filename.endsWith('.csv') || filename.endsWith('.tsv')) {
    rawRows = parseCsv(text);
  } else {
    rawRows = parseJsonLike(text);
    if (!rawRows.length) rawRows = parseCsv(text);
    if (!rawRows.length) rawRows = parseQaBlocks(text);
  }

  const samples = [];
  const errors = [];
  rawRows.forEach((row, i) => {
    const n = normalizeRecord(row) || (row.query && row.ideal ? row : null);
    if (!n?.query || !n?.ideal) {
      errors.push(`第 ${i + 1} 条无法识别为问答对`);
      return;
    }
    samples.push({
      id: `s-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      query: n.query,
      ideal: n.ideal,
      source,
      createdAt: new Date().toISOString(),
    });
  });

  return { samples, errors, parsed: rawRows.length };
}

export function dedupeSamples(samples) {
  const seen = new Set();
  const out = [];
  for (const s of samples || []) {
    const key = `${trimStr(s.query).toLowerCase()}@@${trimStr(s.ideal).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function idealDraftFromAsserts(asserts) {
  if (!Array.isArray(asserts) || !asserts.length) return '';
  const bits = [];
  for (const a of asserts) {
    if (!a) continue;
    if (a.type === 'contains' && typeof a.value === 'string') bits.push(a.value);
    if (a.type === 'contains-any' && Array.isArray(a.value)) bits.push(...a.value.map(String));
  }
  const uniq = [...new Set(bits.map(trimStr).filter(Boolean))];
  if (!uniq.length) return '';
  return `（草稿，请改成完整回答）应包含：${uniq.join('、')}`;
}

export function exportTrainingLines(samples, options = {}) {
  const format = options.format || 'sharegpt';
  const systemPrompt = trimStr(options.systemPrompt || '');
  const includeSystem = !!options.includeSystem && !!systemPrompt;

  return (samples || []).map((s) => {
    if (format === 'alpaca') {
      return JSON.stringify({
        instruction: s.query,
        input: '',
        output: s.ideal,
        ...(includeSystem ? { system: systemPrompt } : {}),
      });
    }
    if (format === 'openai') {
      const messages = [];
      if (includeSystem) messages.push({ role: 'system', content: systemPrompt });
      messages.push({ role: 'user', content: s.query });
      messages.push({ role: 'assistant', content: s.ideal });
      return JSON.stringify({ messages });
    }
    // sharegpt / default
    const conversations = [];
    if (includeSystem) {
      conversations.push({ from: 'system', value: systemPrompt });
    }
    conversations.push({ from: 'human', value: s.query });
    conversations.push({ from: 'gpt', value: s.ideal });
    return JSON.stringify({ conversations });
  });
}

export function splitTrainVal(samples, trainRatio = 0.9) {
  const list = [...(samples || [])];
  const ratio = Math.min(0.99, Math.max(0.5, Number(trainRatio) || 0.9));
  const n = Math.max(1, Math.floor(list.length * ratio));
  // stable shuffle by id
  list.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    train: list.slice(0, n),
    val: list.slice(n),
  };
}

export const IMPORT_TEMPLATE_JSONL = `${JSON.stringify({
  messages: [
    { role: 'user', content: '出差坐高铁可以报什么座？' },
    { role: 'assistant', content: '按差旅标准，高铁可报二等座。' },
  ],
})}
${JSON.stringify({ query: 'VPN 怎么开？', ideal: '打开公司门户 → IT 服务 → 一键 VPN，用企业账号登录。' })}
`;

export const IMPORT_TEMPLATE_CSV = `query,ideal
出差坐高铁可以报什么座？,按差旅标准，高铁可报二等座。
VPN怎么开？,打开公司门户→IT服务→一键VPN，用企业账号登录。
`;
