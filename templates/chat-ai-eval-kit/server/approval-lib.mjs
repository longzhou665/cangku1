/**
 * 简易公司审批流 + 聊天端提醒推送
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

const DEFAULT_FLOWS = [
  {
    id: 'leave',
    name: '请假审批',
    enabled: true,
    intro:
      '员工在聊天端或后台发起请假 → 推送到「直属上级」账号提醒 → 通过后再推送到 HR。节点负责人按登录账号匹配。',
    nodes: [
      {
        id: 'manager',
        label: '直属上级审批',
        assigneeUsername: 'bob',
      },
      {
        id: 'hr',
        label: 'HR 备案',
        assigneeUsername: 'hr',
      },
    ],
  },
  {
    id: 'expense',
    name: '报销审批',
    enabled: true,
    intro:
      '提交报销单 → 上级审批 → 财务（可用 HR 账号演示）。聊天端会收到待办提醒，可一键通过/驳回。',
    nodes: [
      {
        id: 'manager',
        label: '上级审批',
        assigneeUsername: 'bob',
      },
      {
        id: 'finance',
        label: '财务审核',
        assigneeUsername: 'hr',
      },
    ],
  },
];

export function createApprovalLib(ROOT) {
  const PATH = path.join(ROOT, 'config', 'approvals.json');

  async function read() {
    try {
      const raw = JSON.parse(await fs.readFile(PATH, 'utf8'));
      return {
        flows: Array.isArray(raw.flows) ? raw.flows : structuredClone(DEFAULT_FLOWS),
        instances: Array.isArray(raw.instances) ? raw.instances : [],
        notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
      };
    } catch {
      return {
        flows: structuredClone(DEFAULT_FLOWS),
        instances: [],
        notifications: [],
      };
    }
  }

  async function write(data) {
    await fs.mkdir(path.dirname(PATH), { recursive: true });
    await fs.writeFile(
      PATH,
      `${JSON.stringify(
        {
          flows: data.flows,
          instances: data.instances.slice(-200),
          notifications: data.notifications.slice(-500),
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }

  async function ensureSeeded() {
    try {
      await fs.access(PATH);
    } catch {
      await write({
        flows: structuredClone(DEFAULT_FLOWS),
        instances: [],
        notifications: [],
      });
    }
  }

  function pushNotify(data, { userId, title, body, type, meta }) {
    const n = {
      id: newId('n'),
      userId,
      title,
      body,
      type: type || 'approval',
      meta: meta || {},
      read: false,
      createdAt: new Date().toISOString(),
    };
    data.notifications.unshift(n);
    return n;
  }

  async function listFlows() {
    const data = await read();
    return data.flows;
  }

  async function saveFlows(flows) {
    const data = await read();
    data.flows = flows;
    await write(data);
    return data.flows;
  }

  async function createInstance({
    flowId,
    applicant,
    title,
    detail,
    resolveAssignee,
  }) {
    const data = await read();
    const flow = data.flows.find((f) => f.id === flowId && f.enabled !== false);
    if (!flow) throw new Error('审批流不存在或未启用');
    if (!flow.nodes?.length) throw new Error('审批流未配置节点');

    const node0 = flow.nodes[0];
    const assignee = await resolveAssignee(node0);
    if (!assignee?.id) {
      throw new Error(`节点「${node0.label}」未找到负责人账号 ${node0.assigneeUsername || ''}`);
    }

    const inst = {
      id: newId('ap'),
      flowId: flow.id,
      flowName: flow.name,
      title: title || `${flow.name}-${applicant.displayName}`,
      detail: detail || '',
      applicantId: applicant.id,
      applicantName: applicant.displayName || applicant.username,
      status: 'pending',
      nodeIndex: 0,
      currentNodeId: node0.id,
      currentAssigneeId: assignee.id,
      currentAssigneeName: assignee.displayName || assignee.username,
      history: [
        {
          at: new Date().toISOString(),
          action: 'submit',
          by: applicant.displayName,
          note: '提交申请',
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    data.instances.unshift(inst);

    pushNotify(data, {
      userId: assignee.id,
      title: `待审批：${inst.title}`,
      body: `${applicant.displayName} 提交了「${flow.name}」，请在聊天端处理。\n${inst.detail}`,
      type: 'approval',
      meta: { instanceId: inst.id, action: 'pending' },
    });
    pushNotify(data, {
      userId: applicant.id,
      title: `已提交：${inst.title}`,
      body: `已推送给 ${assignee.displayName || assignee.username}（${node0.label}）`,
      type: 'approval',
      meta: { instanceId: inst.id, action: 'submitted' },
    });

    await write(data);
    return inst;
  }

  async function actOnInstance({ instanceId, actor, action, note }) {
    const data = await read();
    const inst = data.instances.find((i) => i.id === instanceId);
    if (!inst) throw new Error('审批单不存在');
    if (inst.status !== 'pending') throw new Error('审批单已结束');
    if (inst.currentAssigneeId !== actor.id && actor.role !== 'admin') {
      throw new Error('当前节点不属于你，无法操作');
    }

    const flow = data.flows.find((f) => f.id === inst.flowId);
    if (action === 'reject') {
      inst.status = 'rejected';
      inst.history.push({
        at: new Date().toISOString(),
        action: 'reject',
        by: actor.displayName,
        note: note || '驳回',
      });
      inst.updatedAt = new Date().toISOString();
      pushNotify(data, {
        userId: inst.applicantId,
        title: `已驳回：${inst.title}`,
        body: `${actor.displayName} 驳回：${note || ''}`,
        type: 'approval',
        meta: { instanceId: inst.id, action: 'rejected' },
      });
      await write(data);
      return inst;
    }

    if (action !== 'approve') throw new Error('action 仅支持 approve/reject');

    inst.history.push({
      at: new Date().toISOString(),
      action: 'approve',
      by: actor.displayName,
      note: note || '通过',
    });

    const nextIndex = inst.nodeIndex + 1;
    if (!flow || nextIndex >= flow.nodes.length) {
      inst.status = 'approved';
      inst.currentAssigneeId = null;
      inst.updatedAt = new Date().toISOString();
      pushNotify(data, {
        userId: inst.applicantId,
        title: `已通过：${inst.title}`,
        body: '全部节点审批完成。',
        type: 'approval',
        meta: { instanceId: inst.id, action: 'approved' },
      });
      await write(data);
      return inst;
    }

    const nextNode = flow.nodes[nextIndex];
    // assignee resolved by caller via patch — we store username on node
    inst.nodeIndex = nextIndex;
    inst.currentNodeId = nextNode.id;
    inst.updatedAt = new Date().toISOString();
    // temporary; caller should set assignee after resolve
    inst._nextAssigneeUsername = nextNode.assigneeUsername;
    inst._nextNodeLabel = nextNode.label;
    await write(data);
    return inst;
  }

  async function assignNextAndNotify(instanceId, assignee) {
    const data = await read();
    const inst = data.instances.find((i) => i.id === instanceId);
    if (!inst || inst.status !== 'pending') return inst;
    inst.currentAssigneeId = assignee.id;
    inst.currentAssigneeName = assignee.displayName || assignee.username;
    delete inst._nextAssigneeUsername;
    delete inst._nextNodeLabel;
    pushNotify(data, {
      userId: assignee.id,
      title: `待审批：${inst.title}`,
      body: `流转至你处理。\n${inst.detail}`,
      type: 'approval',
      meta: { instanceId: inst.id, action: 'pending' },
    });
    await write(data);
    return inst;
  }

  async function listInstances({ userId, role } = {}) {
    const data = await read();
    let list = data.instances;
    if (userId && role !== 'admin') {
      list = list.filter(
        (i) =>
          i.applicantId === userId ||
          i.currentAssigneeId === userId ||
          i.history?.some((h) => h.byUserId === userId),
      );
    }
    return list;
  }

  async function listNotifications(userId, { unreadOnly } = {}) {
    const data = await read();
    let list = data.notifications.filter((n) => n.userId === userId);
    if (unreadOnly) list = list.filter((n) => !n.read);
    return list;
  }

  async function markRead(userId, ids) {
    const data = await read();
    const set = new Set(ids || []);
    for (const n of data.notifications) {
      if (n.userId === userId && (set.size === 0 || set.has(n.id))) n.read = true;
    }
    await write(data);
    return listNotifications(userId);
  }

  return {
    ensureSeeded,
    listFlows,
    saveFlows,
    createInstance,
    actOnInstance,
    assignNextAndNotify,
    listInstances,
    listNotifications,
    markRead,
    read,
    DEFAULT_FLOWS,
  };
}
