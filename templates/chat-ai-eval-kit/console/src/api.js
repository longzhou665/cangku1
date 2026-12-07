import { getToken, clearSession } from './auth-store.js';

async function request(url, options = {}) {
  const token = getToken();
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (res.status === 401 && !url.includes('/api/auth/login')) {
    clearSession();
  }
  if (!res.ok) {
    throw new Error(data?.error || res.statusText || '请求失败');
  }
  return data;
}

export const api = {
  overview: () => request('/api/overview'),
  setup: () => request('/api/setup'),
  cases: () => request('/api/cases'),
  saveCase: (id, body) =>
    request(`/api/cases/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  createCase: (body) =>
    request('/api/cases', { method: 'POST', body: JSON.stringify(body) }),
  deleteCase: (id) =>
    request(`/api/cases/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getPrompt: () => request('/api/prompt'),
  savePrompt: (content) =>
    request('/api/prompt', { method: 'PUT', body: JSON.stringify({ content }) }),
  getSettings: () => request('/api/settings'),
  saveSettings: (body) =>
    request('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
  getPresets: () => request('/api/inference/presets'),
  getPipelinePresets: () => request('/api/pipeline/presets'),
  getKnowledge: () => request('/api/knowledge'),
  saveKnowledge: (documents) =>
    request('/api/knowledge', {
      method: 'PUT',
      body: JSON.stringify({ documents }),
    }),
  importKnowledge: (content, mode = 'append') =>
    request('/api/knowledge/import', {
      method: 'POST',
      body: JSON.stringify({ content, mode }),
    }),
  retrieveTest: (query, pipeline) =>
    request('/api/pipeline/retrieve-test', {
      method: 'POST',
      body: JSON.stringify({ query, pipeline }),
    }),
  clearCache: () => request('/api/pipeline/cache/clear', { method: 'POST' }),
  getCache: () => request('/api/pipeline/cache'),
  addProvider: (type, label) =>
    request('/api/providers', {
      method: 'POST',
      body: JSON.stringify({ type, label }),
    }),
  playground: (query, providerIds) =>
    request('/api/playground', {
      method: 'POST',
      body: JSON.stringify({ query, providerIds }),
    }),
  testProviders: (providerIds, query) =>
    request('/api/providers/test', {
      method: 'POST',
      body: JSON.stringify({ providerIds, query }),
    }),
  addTrainingSample: (query, ideal, source) =>
    request('/api/training/samples', {
      method: 'POST',
      body: JSON.stringify({ query, ideal, source }),
    }),
  deleteTrainingSample: (id) =>
    request(`/api/training/samples/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  importTraining: (content, opts = {}) =>
    request('/api/training/import', {
      method: 'POST',
      body: JSON.stringify({
        content,
        filename: opts.filename || '',
        mode: opts.mode || 'append',
        source: opts.source || 'import',
      }),
    }),
  importTrainingFromCases: (onlyHappy = true) =>
    request('/api/training/import-cases', {
      method: 'POST',
      body: JSON.stringify({ onlyHappy }),
    }),
  dedupeTraining: () => request('/api/training/dedupe', { method: 'POST' }),
  clearTraining: () => request('/api/training/clear', { method: 'POST' }),
  exportTrainingBundle: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/api/training/export-bundle${q ? `?${q}` : ''}`);
  },
  exportTrainingUrl: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return `/api/training/export${q ? `?${q}` : ''}`;
  },
  trainingTemplateUrl: (format = 'jsonl') =>
    `/api/training/template?format=${encodeURIComponent(format)}`,
  listDocs: () => request('/api/docs'),
  getDoc: (id) => request(`/api/docs/${encodeURIComponent(id)}`),
  getReport: () => request('/api/report/latest'),
  renderReport: () => request('/api/report/render', { method: 'POST' }),
  startEval: (mode) =>
    request('/api/eval', { method: 'POST', body: JSON.stringify({ mode }) }),
  getJob: (jobId) => request(`/api/eval/${jobId}`),

  login: (username, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  listUsers: () => request('/api/users'),
  createUser: (body) =>
    request('/api/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id, body) =>
    request(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  listApprovalFlows: () => request('/api/approvals/flows'),
  saveApprovalFlows: (flows) =>
    request('/api/approvals/flows', {
      method: 'PUT',
      body: JSON.stringify({ flows }),
    }),
  listApprovals: () => request('/api/approvals/instances'),
  createApproval: (body) =>
    request('/api/approvals/instances', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  approvalAction: (id, action, note) =>
    request(`/api/approvals/instances/${encodeURIComponent(id)}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, note }),
    }),
  notifications: (unreadOnly = false) =>
    request(`/api/notifications${unreadOnly ? '?unread=1' : ''}`),
  markNotificationsRead: (ids) =>
    request('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  chatHistory: () => request('/api/chat/history'),
  chat: (query) =>
    request('/api/chat', { method: 'POST', body: JSON.stringify({ query }) }),

  onboardPresets: () => request('/api/onboard/presets'),
  onboardApply: (body) =>
    request('/api/onboard/apply', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getInspect: () => request('/api/inspect'),
  saveInspect: (body) =>
    request('/api/inspect', { method: 'PUT', body: JSON.stringify(body) }),
  runInspect: (mode) =>
    request('/api/inspect/run', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  ciTemplateUrl: '/api/ci/template',
  installCi: () => request('/api/ci/install', { method: 'POST' }),
};
