'use strict';

const crypto = require('node:crypto');
const { SECURITY, ROLE_KEYS } = require('./config');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseRoles(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.filter((r) => ROLE_KEYS.has(r))));
  }
  try {
    const arr = JSON.parse(raw || '[]');
    if (Array.isArray(arr)) {
      return Array.from(new Set(arr.filter((r) => ROLE_KEYS.has(r))));
    }
  } catch {
    // ignore malformed json
  }
  return ['hoc_sinh'];
}

function parseSubjects(rawSubjects, fallbackSubject = '') {
  let list = [];
  if (Array.isArray(rawSubjects)) {
    list = rawSubjects;
  } else if (typeof rawSubjects === 'string' && rawSubjects.trim()) {
    try {
      const parsed = JSON.parse(rawSubjects);
      if (Array.isArray(parsed)) list = parsed;
      else list = rawSubjects.split(',');
    } catch {
      list = rawSubjects.split(',');
    }
  }
  let clean = Array.from(
    new Set(
      list
        .map((s) => String(s || '').trim().slice(0, 60))
        .filter(Boolean)
    )
  );
  if (clean.length === 0 && typeof fallbackSubject === 'string' && fallbackSubject.trim()) {
    clean = Array.from(
      new Set(
        fallbackSubject
          .split(',')
          .map((s) => s.trim().slice(0, 60))
          .filter(Boolean)
      )
    );
  }
  return clean;
}

function parseClubs(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else {
    try {
      const parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  return list
    .filter((c) => c && typeof c.name === 'string' && c.name.trim())
    .map((c) => ({
      name: String(c.name).trim().slice(0, 100),
      role: String(c.role || 'Thành viên').trim().slice(0, 80) || 'Thành viên',
    }));
}

function sanitizeUser(row) {
  if (!row) return null;
  const roles = parseRoles(row.roles);
  const subjects = parseSubjects(row.subjects, row.subject);
  const isGuestAccount = Boolean(row.is_guest) || (roles.length === 1 && roles[0] === 'khach');
  return {
    id: row.id,
    uuid: row.uuid,
    username: row.username,
    full_name: row.full_name,
    roles,
    class_name: row.class_name || '',
    subject: subjects.join(', '),
    subjects,
    is_guest: isGuestAccount,
    avatar_url: row.avatar_url || '',
    study_team: row.study_team || '',
    clubs: parseClubs(row.clubs),
    profile_achievements: row.profile_achievements || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// --- Role Hierarchy & Permission Helpers ---

function hasRole(user, role) {
  return Boolean(user && Array.isArray(user.roles) && user.roles.includes(role));
}

function hasAnyRole(user, roles) {
  return Boolean(user && Array.isArray(user.roles) && roles.some((r) => user.roles.includes(r)));
}

function isGuest(user) {
  if (!user) return true;
  return Boolean(user.is_guest) || !hasAnyRole(user, ['admin', 'mod', 'qtv_doan', 'bi_thu', 'sao_do', 'giao_vien', 'hoc_sinh']);
}

function isMember(user) {
  return Boolean(user && !isGuest(user));
}

function isAdmin(user) {
  return isMember(user) && hasRole(user, 'admin');
}

function isModOrAbove(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod']);
}

function isQtvDoanOrAbove(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'qtv_doan']);
}

function isBiThuOrAbove(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'qtv_doan', 'bi_thu']);
}

function isSaoDoOrAbove(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'qtv_doan', 'bi_thu', 'sao_do']);
}

function isTeacherOrAbove(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'giao_vien']);
}

// STRICT: ONLY accounts with 'giao_vien' and at least 1 assigned subject can upload documents!
function canUploadDocuments(user) {
  return isMember(user) && hasRole(user, 'giao_vien') && Array.isArray(user.subjects) && user.subjects.length > 0;
}

function canViewDocumentAudience(user, audience) {
  if (!isMember(user)) return false;
  if (audience === 'giao_vien') return hasRole(user, 'giao_vien');
  if (audience === 'hoc_sinh') return hasAnyRole(user, ['hoc_sinh', 'giao_vien']);
  return false;
}

function canViewDocument(user, doc) {
  if (!isMember(user) || !doc) return false;
  if (doc.author_id && doc.author_id === user.id) return true;
  return canViewDocumentAudience(user, doc.audience || 'hoc_sinh');
}

function canViewStudentProfile(actor, targetStudentId) {
  if (!isMember(actor)) return false;
  if (isTeacherOrAbove(actor)) return true;
  return Number(actor.id) === Number(targetStudentId);
}

function canEditStudentAcademicProfile(actor) {
  return isTeacherOrAbove(actor);
}

function canManageAchievements(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'giao_vien', 'qtv_doan']);
}

function canManageAchievementCriteria(user) {
  return isMember(user) && hasAnyRole(user, ['admin', 'mod', 'giao_vien']);
}

// STRICT REQUIREMENT: ONLY QTV Đoàn trường can see which Sao đỏ reported a violation!
// Other sao đỏ, bí thư, học sinh, giáo viên (and non-qtv_doan) CANNOT see the reporter!
function canViewViolationReporter(user) {
  return isMember(user) && hasRole(user, 'qtv_doan');
}

// QTV Đoàn trường can grant/revoke ONLY 'sao_do' and 'bi_thu' on non-admin/non-mod users!
function canManageDoanRolesFor(actor, target) {
  if (!isMember(actor) || !target || isGuest(target)) return false;
  if (isAdmin(actor)) return true;
  const targetRoles = Array.isArray(target.roles) ? target.roles : parseRoles(target.roles);
  if (targetRoles.includes('admin') || targetRoles.includes('mod')) return false;
  return isQtvDoanOrAbove(actor);
}

function canResetPasswordFor(actor, target) {
  if (!isMember(actor) || !target || isGuest(target)) return false;
  if (actor.id === target.id) return true;
  if (isAdmin(actor)) return true;

  const targetRoles = Array.isArray(target.roles) ? target.roles : parseRoles(target.roles);
  const targetHas = (list) => list.some((r) => targetRoles.includes(r));

  if (hasRole(actor, 'mod')) {
    return !targetHas(['admin', 'mod']);
  }
  if (hasRole(actor, 'giao_vien')) {
    if (!targetHas(['admin', 'mod', 'giao_vien'])) return true;
  }
  if (hasRole(actor, 'qtv_doan')) {
    if (!targetHas(['admin', 'mod', 'giao_vien', 'qtv_doan'])) return true;
  }
  return false;
}

function canManageAccount(actor, target) {
  if (!isMember(actor) || !target) return false;
  if (isAdmin(actor)) return true;
  if (!hasRole(actor, 'mod')) return false;
  const targetRoles = Array.isArray(target.roles) ? target.roles : parseRoles(target.roles);
  return !targetRoles.includes('admin') && !targetRoles.includes('mod');
}

function getCapabilities(user) {
  if (!user || isGuest(user)) {
    return {
      authenticated: Boolean(user),
      isGuest: true,
      isMember: false,
      isAdmin: false,
      isModOrAbove: false,
      isQtvDoanOrAbove: false,
      isBiThuOrAbove: false,
      isSaoDoOrAbove: false,
      isTeacherOrAbove: false,
      hasTeacherRole: false,
      hasStudentRole: false,
      hasQtvDoanRole: false,
      canResetOthersPassword: false,
      canManageDuty: false,
      canManageDoanRoles: false,
      canUploadDocuments: false,
      canViewTeacherDocs: false,
      canViewStudentDocs: false,
      canViewTeacherTimetable: false,
      canEditTimetable: false,
      canManagePublicContent: false,
      canManageRules: false,
      canReportViolation: false,
      canClaimViolation: false,
      canReviewViolation: false,
      canViewViolationReporter: false,
      canManageAccounts: false,
      canManageClasses: false,
    };
  }
  return {
    authenticated: true,
    isGuest: false,
    isMember: true,
    isAdmin: isAdmin(user),
    isModOrAbove: isModOrAbove(user),
    isQtvDoanOrAbove: isQtvDoanOrAbove(user),
    isBiThuOrAbove: isBiThuOrAbove(user),
    isSaoDoOrAbove: isSaoDoOrAbove(user),
    isTeacherOrAbove: isTeacherOrAbove(user),
    hasTeacherRole: hasRole(user, 'giao_vien'),
    hasStudentRole: hasRole(user, 'hoc_sinh'),
    hasQtvDoanRole: hasRole(user, 'qtv_doan'),
    canResetOthersPassword: hasAnyRole(user, ['admin', 'mod', 'giao_vien', 'qtv_doan']),
    canManageDuty: isQtvDoanOrAbove(user),
    canManageDoanRoles: isQtvDoanOrAbove(user),
    canUploadDocuments: canUploadDocuments(user),
    canViewTeacherDocs: canViewDocumentAudience(user, 'giao_vien'),
    canViewStudentDocs: canViewDocumentAudience(user, 'hoc_sinh'),
    canViewTeacherTimetable: isTeacherOrAbove(user),
    canEditTimetable: isModOrAbove(user),
    canManagePublicContent: isModOrAbove(user),
    canManageRules: isQtvDoanOrAbove(user),
    canReportViolation: isSaoDoOrAbove(user),
    canClaimViolation: isBiThuOrAbove(user),
    canReviewViolation: isQtvDoanOrAbove(user),
    canViewViolationReporter: canViewViolationReporter(user),
    canManageAccounts: isModOrAbove(user),
    canManageClasses: isAdmin(user),
  };
}

// --- Session, Guest Auto-Provisioning & Login Rate Limiting ---

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SECURITY.sessionTtlMs;
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, now);
  if (Math.random() < 0.1) {
    cleanupExpiredSessionsAndGuests(db);
  }
  return token;
}

function cleanupExpiredSessionsAndGuests(db) {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare(`
    DELETE FROM users
    WHERE is_guest = 1
      AND id NOT IN (SELECT DISTINCT user_id FROM sessions)
  `).run();
}

function createAutoGuestAccount(db) {
  const suffix = crypto.randomBytes(4).toString('hex');
  const username = `khach_${suffix}`;
  const uuid = crypto.randomUUID();
  const lockedHash = `guest_locked$${crypto.randomBytes(24).toString('hex')}`;
  const info = db.prepare(`
    INSERT INTO users (uuid, username, full_name, password_hash, roles, class_name, subject, subjects, is_guest)
    VALUES (?, ?, ?, ?, '["khach"]', '', '', '[]', 1)
  `).run(uuid, username, `Khách #${suffix.slice(0, 4).toUpperCase()}`, lockedHash);

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  const user = sanitizeUser(row);
  const token = createSession(db, user.id);
  return { user, token };
}

function deleteSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

function getUserBySessionToken(db, token) {
  if (!token) return null;
  const now = Date.now();
  const row = db.prepare(`
    SELECT u.id, u.uuid, u.username, u.full_name, u.roles, u.class_name, u.subject, u.subjects, u.is_guest,
           u.avatar_url, u.study_team, u.clubs, u.profile_achievements, u.created_at, u.updated_at, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hashToken(token));
  if (!row) return null;
  if (row.expires_at < now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    return null;
  }
  return sanitizeUser(row);
}

function checkLoginLock(db, key) {
  const row = db.prepare('SELECT count, locked_until FROM login_attempts WHERE key = ?').get(key);
  if (!row) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (row.locked_until > now) {
    return { locked: true, retryAfterSec: Math.ceil((row.locked_until - now) / 1000) };
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedLogin(db, key) {
  const now = Date.now();
  const row = db.prepare('SELECT count, locked_until FROM login_attempts WHERE key = ?').get(key);
  let count = 1;
  if (row && row.locked_until <= now) {
    count = row.count + 1;
  }
  const lockedUntil = count >= SECURITY.maxLoginAttempts ? now + SECURITY.lockoutMs : 0;
  db.prepare(`
    INSERT INTO login_attempts (key, count, locked_until, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET count = excluded.count, locked_until = excluded.locked_until, updated_at = excluded.updated_at
  `).run(key, count, lockedUntil, now);
  return { count, locked: lockedUntil > now, remaining: Math.max(0, SECURITY.maxLoginAttempts - count) };
}

function clearLoginAttempts(db, key) {
  db.prepare('DELETE FROM login_attempts WHERE key = ?').run(key);
}

function countAdmins(db) {
  const rows = db.prepare('SELECT roles FROM users WHERE is_guest = 0').all();
  let count = 0;
  for (const r of rows) {
    if (parseRoles(r.roles).includes('admin')) count++;
  }
  return count;
}

module.exports = {
  hashPassword,
  verifyPassword,
  parseRoles,
  parseSubjects,
  parseClubs,
  sanitizeUser,
  hasRole,
  hasAnyRole,
  isGuest,
  isMember,
  isAdmin,
  isModOrAbove,
  isQtvDoanOrAbove,
  isBiThuOrAbove,
  isSaoDoOrAbove,
  isTeacherOrAbove,
  canUploadDocuments,
  canViewDocumentAudience,
  canViewDocument,
  canViewStudentProfile,
  canEditStudentAcademicProfile,
  canManageAchievements,
  canManageAchievementCriteria,
  canViewViolationReporter,
  canManageDoanRolesFor,
  canResetPasswordFor,
  canManageAccount,
  getCapabilities,
  createSession,
  createAutoGuestAccount,
  cleanupExpiredSessionsAndGuests,
  deleteSession,
  getUserBySessionToken,
  checkLoginLock,
  recordFailedLogin,
  clearLoginAttempts,
  countAdmins,
};
