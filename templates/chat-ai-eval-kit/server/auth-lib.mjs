/**
 * 本地账号 + 会话（开箱默认账号，部署后请改密）
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

const DEFAULT_USERS = [
  {
    username: 'admin',
    displayName: '系统管理员',
    role: 'admin',
    password: 'admin123',
  },
  {
    username: 'alice',
    displayName: '张三（员工）',
    role: 'user',
    password: 'alice123',
  },
  {
    username: 'bob',
    displayName: '李四（上级）',
    role: 'approver',
    password: 'bob123',
  },
  {
    username: 'hr',
    displayName: '王五（HR）',
    role: 'approver',
    password: 'hr123',
  },
];

export function createAuthLib(ROOT) {
  const USERS_PATH = path.join(ROOT, 'config', 'users.json');
  const sessions = new Map(); // token -> { userId, exp }

  function publicUser(u) {
    if (!u) return null;
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      enabled: u.enabled !== false,
      createdAt: u.createdAt,
    };
  }

  async function readUsersFile() {
    try {
      const raw = JSON.parse(await fs.readFile(USERS_PATH, 'utf8'));
      if (Array.isArray(raw.users) && raw.users.length) return raw;
    } catch {
      /* seed */
    }
    const users = DEFAULT_USERS.map((d) => {
      const salt = crypto.randomBytes(8).toString('hex');
      return {
        id: newId('u'),
        username: d.username,
        displayName: d.displayName,
        role: d.role,
        salt,
        passwordHash: hashPassword(d.password, salt),
        enabled: true,
        createdAt: new Date().toISOString(),
      };
    });
    const data = { users, seededPasswordsHint: 'admin/admin123 alice/alice123 bob/bob123 hr/hr123' };
    await fs.mkdir(path.dirname(USERS_PATH), { recursive: true });
    await fs.writeFile(USERS_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    return data;
  }

  async function saveUsersFile(data) {
    await fs.mkdir(path.dirname(USERS_PATH), { recursive: true });
    await fs.writeFile(
      USERS_PATH,
      `${JSON.stringify({ users: data.users }, null, 2)}\n`,
      'utf8',
    );
  }

  async function listUsers() {
    const data = await readUsersFile();
    return data.users.map(publicUser);
  }

  async function findByUsername(username) {
    const data = await readUsersFile();
    return data.users.find(
      (u) => u.username.toLowerCase() === String(username).toLowerCase(),
    );
  }

  async function findById(id) {
    const data = await readUsersFile();
    return data.users.find((u) => u.id === id);
  }

  async function login(username, password) {
    const user = await findByUsername(username);
    if (!user || user.enabled === false) {
      throw new Error('账号不存在或已停用');
    }
    const hash = hashPassword(password, user.salt);
    if (hash !== user.passwordHash) throw new Error('用户名或密码错误');
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, {
      userId: user.id,
      exp: Date.now() + 7 * 24 * 3600 * 1000,
    });
    return { token, user: publicUser(user) };
  }

  function logout(token) {
    sessions.delete(token);
  }

  async function userFromToken(token) {
    if (!token) return null;
    const sess = sessions.get(token);
    if (!sess) return null;
    if (sess.exp < Date.now()) {
      sessions.delete(token);
      return null;
    }
    const user = await findById(sess.userId);
    if (!user || user.enabled === false) return null;
    return publicUser(user);
  }

  function parseBearer(req) {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) return h.slice(7).trim();
    return req.headers['x-auth-token'] || '';
  }

  async function createUser({ username, displayName, role, password }) {
    const data = await readUsersFile();
    if (!username || !password) throw new Error('用户名与密码必填');
    if (data.users.some((u) => u.username === username)) {
      throw new Error('用户名已存在');
    }
    const salt = crypto.randomBytes(8).toString('hex');
    const user = {
      id: newId('u'),
      username: String(username).trim(),
      displayName: String(displayName || username).trim(),
      role: ['admin', 'user', 'approver'].includes(role) ? role : 'user',
      salt,
      passwordHash: hashPassword(password, salt),
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    data.users.push(user);
    await saveUsersFile(data);
    return publicUser(user);
  }

  async function updateUser(id, patch) {
    const data = await readUsersFile();
    const idx = data.users.findIndex((u) => u.id === id);
    if (idx < 0) throw new Error('用户不存在');
    const u = data.users[idx];
    if (patch.displayName != null) u.displayName = String(patch.displayName).trim();
    if (patch.role && ['admin', 'user', 'approver'].includes(patch.role)) {
      u.role = patch.role;
    }
    if (patch.enabled != null) u.enabled = !!patch.enabled;
    if (patch.password) {
      u.salt = crypto.randomBytes(8).toString('hex');
      u.passwordHash = hashPassword(patch.password, u.salt);
    }
    data.users[idx] = u;
    await saveUsersFile(data);
    return publicUser(u);
  }

  async function ensureSeeded() {
    await readUsersFile();
  }

  return {
    ensureSeeded,
    listUsers,
    login,
    logout,
    userFromToken,
    parseBearer,
    createUser,
    updateUser,
    findByUsername,
    findById,
    publicUser,
  };
}
