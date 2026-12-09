'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const {
  SCHOOL_CONFIG,
  ROLES,
  ASSIGNABLE_ROLE_KEYS,
  SUBJECTS,
  SECURITY,
  UPLOADS_DIR,
} = require('./config');
const { getClassesData } = require('./db');
const auth = require('./auth');
const httpUtils = require('./http-utils');

const { sendJson, sendError, readJsonBody } = httpUtils;

function requireAnySession(res, user) {
  if (!user) {
    sendError(res, 401, 'Vui lòng tải lại trang hoặc đăng nhập để sử dụng chức năng này.');
    return false;
  }
  return true;
}

function requireMember(
  res,
  user,
  guestMessage = 'Tài khoản khách không có quyền truy cập mục này. Vui lòng đăng nhập bằng tài khoản do nhà trường cấp.'
) {
  if (!user) {
    sendError(res, 401, 'Vui lòng đăng nhập để sử dụng chức năng này.');
    return false;
  }
  if (auth.isGuest(user)) {
    sendError(res, 403, guestMessage);
    return false;
  }
  return true;
}

function requireCheck(res, user, checkFn, message = 'Bạn không có quyền thực hiện thao tác này.') {
  if (!requireMember(res, user)) return false;
  if (!checkFn(user)) {
    sendError(res, 403, message);
    return false;
  }
  return true;
}

function validateUsername(username) {
  if (typeof username !== 'string') return false;
  return /^[a-zA-Z0-9._-]{3,40}$/.test(username.trim());
}

function validateAssignableRoles(roles) {
  if (!Array.isArray(roles) || roles.length === 0) return null;
  const clean = Array.from(new Set(roles.filter((r) => typeof r === 'string' && ASSIGNABLE_ROLE_KEYS.has(r))));
  return clean.length > 0 ? clean : null;
}

function validateDateStr(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str);
}

function validateMonthStr(str) {
  return typeof str === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(str);
}

function validateTimeStr(str) {
  return typeof str === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(str);
}

async function handleApi(req, res, urlObj, db, currentUser, sessionToken) {
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const ct = (req.headers['content-type'] || '').toLowerCase();
    const xrw = req.headers['x-requested-with'];
    if (!ct.includes('application/json') && xrw !== 'fetch') {
      if (method !== 'DELETE' && pathname !== '/api/auth/logout') {
        return sendError(res, 415, 'Yêu cầu phải sử dụng định dạng JSON.');
      }
    }
  }

  // Always read live dynamic classes from SQLite
  const classesInfo = getClassesData(db);
  const { classes, classesByGrade, allClasses, classSet, gradeMap } = classesInfo;

  // ==================== BOOTSTRAP & AUTO GUEST & AUTH ====================
  if (pathname === '/api/bootstrap' && method === 'GET') {
    const memberCount = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_guest = 0').get().c;
    const needsSetup = memberCount === 0;
    let activeUser = currentUser;
    let extraHeaders = {};
    let autoCreatedGuest = false;

    if (!needsSetup && !activeUser && urlObj.searchParams.get('guest') !== '0') {
      const provisioned = auth.createAutoGuestAccount(db);
      activeUser = provisioned.user;
      autoCreatedGuest = true;
      extraHeaders['Set-Cookie'] = httpUtils.buildSessionCookie(req, provisioned.token);
    }

    return sendJson(
      res,
      200,
      {
        school: SCHOOL_CONFIG,
        classes,
        classesByGrade,
        allClasses,
        roles: ROLES.filter((r) => r.key !== 'khach'),
        subjects: SUBJECTS,
        needsSetup,
        autoCreatedGuest,
        user: activeUser,
        capabilities: auth.getCapabilities(activeUser),
        today: httpUtils.getTodayVnDate(),
      },
      extraHeaders
    );
  }

  if (pathname === '/api/auth/setup' && method === 'POST') {
    const memberCount = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_guest = 0').get().c;
    if (memberCount > 0) {
      return sendError(res, 409, 'Hệ thống đã có tài khoản quản trị. Vui lòng đăng nhập.');
    }
    const body = await readJsonBody(req);
    const username = String(body.username || '').trim();
    const fullName = String(body.full_name || '').trim();
    const password = String(body.password || '');

    if (!validateUsername(username)) {
      return sendError(res, 400, 'Tên đăng nhập dài 3–40 ký tự, chỉ gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.');
    }
    if (fullName.length < 2 || fullName.length > 100) {
      return sendError(res, 400, 'Họ và tên phải từ 2 đến 100 ký tự.');
    }
    if (password.length < SECURITY.minPasswordLength) {
      return sendError(res, 400, `Mật khẩu tối thiểu ${SECURITY.minPasswordLength} ký tự.`);
    }

    const uuid = crypto.randomUUID();
    const hash = auth.hashPassword(password);
    const info = db.prepare(`
      INSERT INTO users (uuid, username, full_name, password_hash, roles, is_guest)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(uuid, username, fullName, hash, JSON.stringify(['admin']));

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const user = auth.sanitizeUser(userRow);
    const token = auth.createSession(db, user.id);

    return sendJson(
      res,
      201,
      { user, capabilities: auth.getCapabilities(user) },
      { 'Set-Cookie': httpUtils.buildSessionCookie(req, token) }
    );
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!username || !password) {
      return sendError(res, 400, 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
    }

    const ip = httpUtils.getClientIp(req);
    const userKey = `user:${username.toLowerCase()}`;
    const ipUserKey = `ipuser:${ip}:${username.toLowerCase()}`;

    const lockA = auth.checkLoginLock(db, userKey);
    const lockB = auth.checkLoginLock(db, ipUserKey);
    if (lockA.locked || lockB.locked) {
      const waitSec = Math.max(lockA.retryAfterSec, lockB.retryAfterSec);
      const waitMin = Math.ceil(waitSec / 60);
      return sendError(
        res,
        429,
        `Tài khoản tạm bị khoá do đăng nhập sai quá 10 lần. Vui lòng thử lại sau khoảng ${waitMin} phút.`,
        { retryAfterSec: waitSec }
      );
    }

    const row = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND is_guest = 0').get(username);
    if (!row || !auth.verifyPassword(password, row.password_hash)) {
      const failA = auth.recordFailedLogin(db, userKey);
      auth.recordFailedLogin(db, ipUserKey);
      if (failA.locked) {
        return sendError(
          res,
          429,
          'Bạn đã nhập sai quá 10 lần. Tài khoản bị tạm khoá trong 15 phút.',
          { retryAfterSec: Math.ceil(SECURITY.lockoutMs / 1000) }
        );
      }
      return sendError(
        res,
        401,
        `Tên đăng nhập hoặc mật khẩu không đúng (còn ${failA.remaining} lần thử).`
      );
    }

    auth.clearLoginAttempts(db, userKey);
    auth.clearLoginAttempts(db, ipUserKey);

    if (sessionToken) {
      auth.deleteSession(db, sessionToken);
      if (currentUser && auth.isGuest(currentUser)) {
        db.prepare('DELETE FROM users WHERE id = ? AND is_guest = 1').run(currentUser.id);
      }
    }

    const user = auth.sanitizeUser(row);
    const token = auth.createSession(db, user.id);

    return sendJson(
      res,
      200,
      { user, capabilities: auth.getCapabilities(user) },
      { 'Set-Cookie': httpUtils.buildSessionCookie(req, token) }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    if (sessionToken) auth.deleteSession(db, sessionToken);
    if (currentUser && auth.isGuest(currentUser)) {
      db.prepare('DELETE FROM users WHERE id = ? AND is_guest = 1').run(currentUser.id);
    }
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': httpUtils.buildClearSessionCookie(req) });
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không thể đổi mật khẩu.')) return;
    const body = await readJsonBody(req);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    if (newPassword.length < SECURITY.minPasswordLength) {
      return sendError(res, 400, `Mật khẩu mới tối thiểu ${SECURITY.minPasswordLength} ký tự.`);
    }
    const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(currentUser.id);
    if (!row || !auth.verifyPassword(currentPassword, row.password_hash)) {
      return sendError(res, 400, 'Mật khẩu hiện tại không chính xác.');
    }
    const newHash = auth.hashPassword(newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(newHash, currentUser.id);
    return sendJson(res, 200, { ok: true, message: 'Đổi mật khẩu thành công.' });
  }

  // ==================== NEW: DYNAMIC SCHOOL CLASSES MANAGEMENT (ADMIN ONLY) ====================
  if (pathname === '/api/classes' && method === 'GET') {
    const countsRows = db
      .prepare("SELECT class_name, COUNT(*) AS cnt FROM users WHERE is_guest = 0 AND class_name != '' GROUP BY class_name")
      .all();
    const countMap = new Map(countsRows.map((r) => [r.class_name, r.cnt]));
    const enriched = classes.map((c) => ({
      ...c,
      student_count: countMap.get(c.name) || 0,
    }));
    return sendJson(res, 200, { classes: enriched, classesByGrade, allClasses });
  }

  if (pathname === '/api/classes' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isAdmin, 'Chỉ Admin mới có quyền thêm lớp học mới.')) return;
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const grade = Number(body.grade);
    const sortOrder = Number(body.sort_order) || 99;

    if (name.length < 2 || name.length > 40) {
      return sendError(res, 400, 'Tên lớp học phải từ 2 đến 40 ký tự.');
    }
    if (![10, 11, 12].includes(grade)) {
      return sendError(res, 400, 'Khối lớp phải là 10, 11 hoặc 12.');
    }
    const dup = db.prepare('SELECT id FROM school_classes WHERE name = ? COLLATE NOCASE').get(name);
    if (dup) {
      return sendError(res, 409, `Lớp "${name}" đã tồn tại trong hệ thống.`);
    }

    const info = db.prepare('INSERT INTO school_classes (name, grade, sort_order) VALUES (?, ?, ?)').run(name, grade, sortOrder);
    const created = db.prepare('SELECT * FROM school_classes WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { classItem: created, ...getClassesData(db) });
  }

  const classMatch = pathname.match(/^\/api\/classes\/(\d+)$/);
  if (classMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isAdmin, 'Chỉ Admin mới có quyền xoá lớp học.')) return;
    const id = Number(classMatch[1]);
    const existing = db.prepare('SELECT * FROM school_classes WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy lớp học cần xoá.');

    db.prepare('DELETE FROM school_classes WHERE id = ?').run(id);
    db.prepare("DELETE FROM timetable_cells WHERE scope = 'class' AND target_key = ?").run(existing.name);
    db.prepare('DELETE FROM duty_assignments WHERE target_class = ?').run(existing.name);
    db.prepare("UPDATE users SET class_name = '' WHERE class_name = ?").run(existing.name);

    return sendJson(res, 200, { ok: true, deleted: existing.name, ...getClassesData(db) });
  }

  // ==================== ACCOUNTS & ROLES & PASSWORD RESET ====================
  if (pathname === '/api/accounts/lookup' && method === 'GET') {
    if (!requireMember(res, currentUser)) return;
    const uuid = String(urlObj.searchParams.get('uuid') || '').trim();
    if (!uuid) return sendError(res, 400, 'Vui lòng nhập mã UUID.');
    const row = db.prepare('SELECT * FROM users WHERE uuid = ? AND is_guest = 0').get(uuid);
    if (!row) return sendError(res, 404, 'Không tìm thấy tài khoản có mã UUID này.');
    const target = auth.sanitizeUser(row);

    if (auth.isModOrAbove(currentUser) || auth.isQtvDoanOrAbove(currentUser) || auth.isTeacherOrAbove(currentUser)) {
      return sendJson(res, 200, { user: target });
    }
    if (auth.hasRole(currentUser, 'bi_thu') && currentUser.class_name && target.class_name === currentUser.class_name) {
      return sendJson(res, 200, { user: target });
    }
    return sendError(res, 403, 'Bạn không có quyền tra cứu tài khoản này.');
  }

  if (pathname === '/api/accounts' && method === 'GET') {
    if (!requireMember(res, currentUser)) return;
    const search = String(urlObj.searchParams.get('search') || '').trim().toLowerCase();
    const filterRole = String(urlObj.searchParams.get('role') || '').trim();
    const filterClass = String(urlObj.searchParams.get('class_name') || '').trim();
    const mode = String(urlObj.searchParams.get('mode') || '').trim();
    const includeGuests = urlObj.searchParams.get('include_guests') === '1' && auth.isModOrAbove(currentUser);

    const guestCount = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_guest = 1').get().c;
    const allRows = db.prepare(`
      SELECT id, uuid, username, full_name, roles, class_name, subject, subjects, is_guest,
             avatar_url, study_team, clubs, profile_achievements, created_at, updated_at
      FROM users
      ${includeGuests ? '' : 'WHERE is_guest = 0'}
      ORDER BY id ASC
    `).all();

    let users = allRows.map(auth.sanitizeUser);

    if (auth.isModOrAbove(currentUser)) {
      // Full visibility
    } else if (auth.isQtvDoanOrAbove(currentUser)) {
      if (mode === 'reset') {
        users = users.filter((u) => u.id !== currentUser.id && auth.canResetPasswordFor(currentUser, u));
      } else {
        users = users.filter((u) => !u.roles.includes('admin') && !u.roles.includes('mod'));
      }
    } else if (auth.isTeacherOrAbove(currentUser)) {
      users = users.filter((u) => u.id !== currentUser.id && auth.canResetPasswordFor(currentUser, u));
    } else if (auth.hasRole(currentUser, 'bi_thu')) {
      if (!currentUser.class_name) {
        users = [];
      } else {
        users = users.filter((u) => u.class_name === currentUser.class_name);
      }
    } else {
      return sendError(res, 403, 'Bạn không có quyền xem danh sách tài khoản.');
    }

    if (filterClass) {
      users = users.filter((u) => u.class_name === filterClass);
    }
    if (filterRole) {
      users = users.filter((u) => u.roles.includes(filterRole));
    }
    if (search) {
      users = users.filter(
        (u) =>
          u.full_name.toLowerCase().includes(search) ||
          u.username.toLowerCase().includes(search) ||
          u.uuid.toLowerCase().includes(search) ||
          (u.class_name && u.class_name.toLowerCase().includes(search))
      );
    }

    const enriched = users.map((u) => ({
      ...u,
      can_manage: auth.canManageAccount(currentUser, u),
      can_manage_doan_roles: auth.canManageDoanRolesFor(currentUser, u),
      can_reset_password: auth.canResetPasswordFor(currentUser, u),
    }));

    return sendJson(res, 200, { users: enriched, guestCount });
  }

  if (pathname === '/api/accounts' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được tạo tài khoản.')) return;
    const body = await readJsonBody(req);
    const username = String(body.username || '').trim();
    const fullName = String(body.full_name || '').trim();
    const password = String(body.password || '');
    const className = String(body.class_name || '').trim();
    const subjects = auth.parseSubjects(body.subjects, body.subject);
    const subjectStr = subjects.join(', ');
    const studyTeam = String(body.study_team || '').trim().slice(0, 150);
    const clubs = auth.parseClubs(body.clubs || []);
    const roles = validateAssignableRoles(body.roles);

    if (!validateUsername(username)) {
      return sendError(res, 400, 'Tên đăng nhập dài 3–40 ký tự (chữ, số, ., _, -).');
    }
    if (fullName.length < 2 || fullName.length > 100) {
      return sendError(res, 400, 'Họ và tên phải từ 2 đến 100 ký tự.');
    }
    if (password.length < SECURITY.minPasswordLength) {
      return sendError(res, 400, `Mật khẩu tối thiểu ${SECURITY.minPasswordLength} ký tự.`);
    }
    if (!roles) {
      return sendError(res, 400, 'Vui lòng chọn ít nhất một chức vụ hợp lệ.');
    }
    if ((roles.includes('admin') || roles.includes('mod')) && !auth.isAdmin(currentUser)) {
      return sendError(res, 403, 'Chỉ Admin mới có quyền cấp chức vụ Admin hoặc Mod.');
    }
    if (className && !classSet.has(className)) {
      return sendError(res, 400, 'Lớp học không nằm trong danh sách lớp của nhà trường.');
    }
    if (roles.includes('bi_thu') && !className) {
      return sendError(res, 400, 'Tài khoản có chức vụ Bí thư lớp phải được gán lớp học.');
    }
    if (roles.includes('giao_vien') && subjects.length === 0) {
      return sendError(res, 400, 'Tài khoản có vai trò Giáo viên bộ môn bắt buộc phải chọn ít nhất 1 bộ môn giảng dạy.');
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (existing) {
      return sendError(res, 409, `Tên đăng nhập "${username}" đã tồn tại.`);
    }

    const uuid = crypto.randomUUID();
    const hash = auth.hashPassword(password);
    const info = db.prepare(`
      INSERT INTO users (uuid, username, full_name, password_hash, roles, class_name, subject, subjects, study_team, clubs, is_guest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(uuid, username, fullName, hash, JSON.stringify(roles), className, subjectStr, JSON.stringify(subjects), studyTeam, JSON.stringify(clubs));

    const created = auth.sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
    return sendJson(res, 201, { user: created });
  }

  if (pathname === '/api/accounts/bulk' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được tạo tài khoản hàng loạt.')) return;
    const body = await readJsonBody(req);
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0 || items.length > 200) {
      return sendError(res, 400, 'Danh sách tạo nhanh phải từ 1 đến 200 tài khoản mỗi lần.');
    }
    const created = [];
    const errors = [];
    const insertStmt = db.prepare(`
      INSERT INTO users (uuid, username, full_name, password_hash, roles, class_name, subject, subjects, is_guest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `);

    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const lineNum = i + 1;
      const username = String(it.username || '').trim();
      const fullName = String(it.full_name || '').trim();
      const password = String(it.password || '');
      const className = String(it.class_name || '').trim();
      const subjects = auth.parseSubjects(it.subjects, it.subject);
      const roles = validateAssignableRoles(it.roles || ['hoc_sinh']);

      if (!validateUsername(username)) {
        errors.push(`Dòng ${lineNum}: tên đăng nhập "${username}" không hợp lệ.`);
        continue;
      }
      if (fullName.length < 2) {
        errors.push(`Dòng ${lineNum}: họ tên quá ngắn.`);
        continue;
      }
      if (password.length < SECURITY.minPasswordLength) {
        errors.push(`Dòng ${lineNum}: mật khẩu dưới ${SECURITY.minPasswordLength} ký tự.`);
        continue;
      }
      if (!roles || ((roles.includes('admin') || roles.includes('mod')) && !auth.isAdmin(currentUser))) {
        errors.push(`Dòng ${lineNum}: chức vụ không hợp lệ hoặc không đủ quyền.`);
        continue;
      }
      if (className && !classSet.has(className)) {
        errors.push(`Dòng ${lineNum}: lớp "${className}" không có trong danh sách lớp hiện tại.`);
        continue;
      }
      if (roles.includes('giao_vien') && subjects.length === 0) {
        errors.push(`Dòng ${lineNum}: giáo viên bộ môn cần có ít nhất 1 bộ môn phụ trách.`);
        continue;
      }
      const dup = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
      if (dup) {
        errors.push(`Dòng ${lineNum}: tên đăng nhập "${username}" đã tồn tại.`);
        continue;
      }
      const uuid = crypto.randomUUID();
      const hash = auth.hashPassword(password);
      const info = insertStmt.run(uuid, username, fullName, hash, JSON.stringify(roles), className, subjects.join(', '), JSON.stringify(subjects));
      created.push(auth.sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)));
    }

    return sendJson(res, 200, { createdCount: created.length, created, errors });
  }

  if (pathname === '/api/accounts/role-by-uuid' && method === 'POST') {
    // Admin, Mod, AND QTV Đoàn trường (scoped strictly to sao_do & bi_thu!)
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove, 'Chỉ Admin, Mod hoặc QTV Đoàn trường mới được thay đổi chức vụ theo UUID.')) return;
    const body = await readJsonBody(req);
    const uuid = String(body.uuid || '').trim();
    const role = String(body.role || '').trim();
    const action = String(body.action || '').trim();
    const className = body.class_name !== undefined ? String(body.class_name || '').trim() : undefined;
    const hasSubjectUpdate = body.subjects !== undefined || body.subject !== undefined;

    if (!uuid || !ASSIGNABLE_ROLE_KEYS.has(role) || !['add', 'remove'].includes(action)) {
      return sendError(res, 400, 'Vui lòng cung cấp UUID, chức vụ và thao tác (thêm/gỡ) hợp lệ.');
    }

    // QTV Đoàn trường (not Admin/Mod) can ONLY grant/revoke 'sao_do' and 'bi_thu'!
    if (!auth.isModOrAbove(currentUser)) {
      if (role !== 'sao_do' && role !== 'bi_thu') {
        return sendError(res, 403, 'Quản trị viên Đoàn trường chỉ có quyền thêm hoặc gỡ chức vụ Sao đỏ và Bí thư lớp.');
      }
    }

    if ((role === 'admin' || role === 'mod') && !auth.isAdmin(currentUser)) {
      return sendError(res, 403, 'Chỉ Admin mới được cấp hoặc gỡ quyền Admin và Mod.');
    }

    const row = db.prepare('SELECT * FROM users WHERE uuid = ? AND is_guest = 0').get(uuid);
    if (!row) return sendError(res, 404, 'Không tìm thấy tài khoản khớp với mã UUID đã nhập.');
    const target = auth.sanitizeUser(row);

    if (auth.isModOrAbove(currentUser)) {
      if (!auth.canManageAccount(currentUser, target)) {
        return sendError(res, 403, 'Chỉ Admin mới được thay đổi quyền của tài khoản Admin hoặc Mod.');
      }
    } else if (!auth.canManageDoanRolesFor(currentUser, target)) {
      return sendError(res, 403, 'Quản trị viên Đoàn trường không thể thay đổi quyền của tài khoản Admin hoặc Mod.');
    }

    const nextRoles = new Set(target.roles);
    if (action === 'add') {
      nextRoles.add(role);
    } else {
      if (role === 'admin' && target.roles.includes('admin') && auth.countAdmins(db) <= 1) {
        return sendError(res, 400, 'Không thể gỡ quyền Admin của tài khoản Admin cuối cùng trong hệ thống.');
      }
      nextRoles.delete(role);
      if (nextRoles.size === 0) {
        nextRoles.add('hoc_sinh');
      }
    }

    const finalClass = className !== undefined ? className : target.class_name;
    const finalSubjects = hasSubjectUpdate && auth.isModOrAbove(currentUser)
      ? auth.parseSubjects(body.subjects, body.subject)
      : target.subjects;

    if (finalClass && !classSet.has(finalClass)) {
      return sendError(res, 400, 'Lớp học không hợp lệ.');
    }
    if (nextRoles.has('bi_thu') && !finalClass) {
      return sendError(res, 400, 'Tài khoản Bí thư lớp cần được chọn lớp học trước.');
    }
    if (nextRoles.has('giao_vien') && finalSubjects.length === 0) {
      return sendError(res, 400, 'Tài khoản Giáo viên bộ môn cần được chọn ít nhất 1 bộ môn phụ trách.');
    }

    const rolesArr = Array.from(nextRoles);
    db.prepare(`
      UPDATE users SET roles = ?, class_name = ?, subject = ?, subjects = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(JSON.stringify(rolesArr), finalClass, finalSubjects.join(', '), JSON.stringify(finalSubjects), target.id);

    const updated = auth.sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(target.id));
    return sendJson(res, 200, { user: updated });
  }

  const accountResetMatch = pathname.match(/^\/api\/accounts\/(\d+)\/reset-password$/);
  if (accountResetMatch && method === 'POST') {
    if (!requireMember(res, currentUser)) return;
    const targetId = Number(accountResetMatch[1]);
    const row = db.prepare('SELECT * FROM users WHERE id = ? AND is_guest = 0').get(targetId);
    if (!row) return sendError(res, 404, 'Không tìm thấy tài khoản.');
    const target = auth.sanitizeUser(row);

    if (!auth.canResetPasswordFor(currentUser, target)) {
      return sendError(res, 403, 'Bạn không có quyền cấp lại mật khẩu cho tài khoản này.');
    }

    const body = await readJsonBody(req);
    const newPassword = String(body.new_password || '');
    if (newPassword.length < SECURITY.minPasswordLength) {
      return sendError(res, 400, `Mật khẩu mới tối thiểu ${SECURITY.minPasswordLength} ký tự.`);
    }

    const hash = auth.hashPassword(newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hash, target.id);
    if (target.id !== currentUser.id) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
    }
    return sendJson(res, 200, { ok: true, message: `Đã cấp lại mật khẩu cho ${target.full_name}.` });
  }

  const accountMatch = pathname.match(/^\/api\/accounts\/(\d+)$/);
  if (accountMatch && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được sửa tài khoản.')) return;
    const targetId = Number(accountMatch[1]);
    const row = db.prepare('SELECT * FROM users WHERE id = ? AND is_guest = 0').get(targetId);
    if (!row) return sendError(res, 404, 'Không tìm thấy tài khoản.');
    const target = auth.sanitizeUser(row);

    if (!auth.canManageAccount(currentUser, target)) {
      return sendError(res, 403, 'Chỉ Admin mới được chỉnh sửa tài khoản Admin hoặc Mod.');
    }

    const body = await readJsonBody(req);
    const fullName = String(body.full_name ?? target.full_name).trim();
    const className = String(body.class_name ?? target.class_name).trim();
    const hasSubjectInput = body.subjects !== undefined || body.subject !== undefined;
    const subjects = hasSubjectInput ? auth.parseSubjects(body.subjects, body.subject) : target.subjects;
    const studyTeam = body.study_team !== undefined ? String(body.study_team || '').trim().slice(0, 150) : target.study_team;
    const clubs = body.clubs !== undefined ? auth.parseClubs(body.clubs) : target.clubs;
    const roles = body.roles ? validateAssignableRoles(body.roles) : target.roles;

    if (fullName.length < 2 || fullName.length > 100) {
      return sendError(res, 400, 'Họ và tên phải từ 2 đến 100 ký tự.');
    }
    if (!roles) {
      return sendError(res, 400, 'Vui lòng chọn ít nhất một chức vụ hợp lệ.');
    }
    if (className && !classSet.has(className)) {
      return sendError(res, 400, 'Lớp học không hợp lệ.');
    }

    const touchedAdminOrMod =
      roles.includes('admin') !== target.roles.includes('admin') ||
      roles.includes('mod') !== target.roles.includes('mod');
    if (touchedAdminOrMod && !auth.isAdmin(currentUser)) {
      return sendError(res, 403, 'Chỉ Admin mới được cấp hoặc gỡ quyền Admin và Mod.');
    }
    if (target.roles.includes('admin') && !roles.includes('admin') && auth.countAdmins(db) <= 1) {
      return sendError(res, 400, 'Không thể gỡ quyền Admin của tài khoản Admin cuối cùng.');
    }
    if (roles.includes('bi_thu') && !className) {
      return sendError(res, 400, 'Tài khoản Bí thư lớp phải được gán lớp học.');
    }
    if (roles.includes('giao_vien') && subjects.length === 0) {
      return sendError(res, 400, 'Tài khoản Giáo viên bộ môn phải chọn ít nhất 1 bộ môn giảng dạy.');
    }

    db.prepare(`
      UPDATE users
      SET full_name = ?, roles = ?, class_name = ?, subject = ?, subjects = ?, study_team = ?, clubs = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(fullName, JSON.stringify(roles), className, subjects.join(', '), JSON.stringify(subjects), studyTeam, JSON.stringify(clubs), targetId);

    const updated = auth.sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(targetId));
    return sendJson(res, 200, { user: updated });
  }

  if (accountMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được xoá tài khoản.')) return;
    const targetId = Number(accountMatch[1]);
    if (targetId === currentUser.id) {
      return sendError(res, 400, 'Bạn không thể tự xoá tài khoản đang đăng nhập.');
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!row) return sendError(res, 404, 'Không tìm thấy tài khoản.');
    const target = auth.sanitizeUser(row);

    if (!auth.canManageAccount(currentUser, target)) {
      return sendError(res, 403, 'Chỉ Admin mới được xoá tài khoản Admin hoặc Mod.');
    }
    if (target.roles.includes('admin') && auth.countAdmins(db) <= 1) {
      return sendError(res, 400, 'Không thể xoá tài khoản Admin cuối cùng.');
    }

    if (target.avatar_url) httpUtils.deleteUploadByUrl(target.avatar_url);
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== PUBLIC: NEWS (BẢNG TIN) ====================
  if (pathname === '/api/news' && method === 'GET') {
    const category = String(urlObj.searchParams.get('category') || '').trim();
    const search = String(urlObj.searchParams.get('search') || '').trim().toLowerCase();
    let rows = db.prepare('SELECT * FROM news_posts ORDER BY pinned DESC, id DESC').all();
    rows = rows.map((r) => ({
      ...r,
      pinned: Boolean(r.pinned),
      images: JSON.parse(r.images || '[]'),
    }));
    if (category && category !== 'Tất cả') {
      rows = rows.filter((r) => r.category === category);
    }
    if (search) {
      rows = rows.filter(
        (r) =>
          r.title.toLowerCase().includes(search) ||
          r.content.toLowerCase().includes(search) ||
          r.author_name.toLowerCase().includes(search)
      );
    }
    return sendJson(res, 200, { posts: rows });
  }

  if (pathname === '/api/news' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được đăng bảng tin.')) return;
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const category = String(body.category || 'Thông báo').trim();
    const content = String(body.content || '').trim();
    const pinned = body.pinned ? 1 : 0;
    const rawImages = Array.isArray(body.images) ? body.images : [];

    if (title.length < 3 || title.length > 200) {
      return sendError(res, 400, 'Tiêu đề bài viết phải từ 3 đến 200 ký tự.');
    }
    if (content.length < 5) {
      return sendError(res, 400, 'Nội dung bài viết không được để trống.');
    }
    if (rawImages.length > 3) {
      return sendError(res, 400, 'Mỗi bài viết bảng tin chỉ được đính kèm tối đa 3 hình ảnh.');
    }

    const savedImages = [];
    try {
      for (const img of rawImages) {
        savedImages.push(httpUtils.saveBase64Image(img, 'news'));
      }
    } catch (err) {
      for (const u of savedImages) httpUtils.deleteUploadByUrl(u);
      return sendError(res, err.statusCode || 400, err.message);
    }

    const info = db.prepare(`
      INSERT INTO news_posts (title, category, content, images, pinned, author_id, author_name)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(title, category, content, JSON.stringify(savedImages), pinned, currentUser.id, currentUser.full_name);

    const post = db.prepare('SELECT * FROM news_posts WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { post: { ...post, pinned: Boolean(post.pinned), images: savedImages } });
  }

  const newsMatch = pathname.match(/^\/api\/news\/(\d+)$/);
  if (newsMatch && method === 'GET') {
    const id = Number(newsMatch[1]);
    const post = db.prepare('SELECT * FROM news_posts WHERE id = ?').get(id);
    if (!post) return sendError(res, 404, 'Không tìm thấy bài viết.');
    return sendJson(res, 200, {
      post: {
        ...post,
        pinned: Boolean(post.pinned),
        images: JSON.parse(post.images || '[]'),
      },
    });
  }

  if (newsMatch && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được sửa bảng tin.')) return;
    const id = Number(newsMatch[1]);
    const existing = db.prepare('SELECT * FROM news_posts WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy bài viết.');

    const body = await readJsonBody(req);
    const title = String(body.title ?? existing.title).trim();
    const category = String(body.category ?? existing.category).trim();
    const content = String(body.content ?? existing.content).trim();
    const pinned = body.pinned !== undefined ? (body.pinned ? 1 : 0) : existing.pinned;

    if (title.length < 3 || content.length < 5) {
      return sendError(res, 400, 'Tiêu đề và nội dung bài viết không hợp lệ.');
    }

    const oldImages = JSON.parse(existing.images || '[]');
    let nextImages = oldImages;

    if (Array.isArray(body.images)) {
      if (body.images.length > 3) {
        return sendError(res, 400, 'Mỗi bài viết chỉ được tối đa 3 hình ảnh.');
      }
      const kept = [];
      const newlySaved = [];
      try {
        for (const item of body.images) {
          if (typeof item === 'string' && item.startsWith('/uploads/news/') && oldImages.includes(item)) {
            kept.push(item);
          } else if (typeof item === 'string' && item.startsWith('data:image/')) {
            const url = httpUtils.saveBase64Image(item, 'news');
            newlySaved.push(url);
            kept.push(url);
          }
        }
      } catch (err) {
        for (const u of newlySaved) httpUtils.deleteUploadByUrl(u);
        return sendError(res, err.statusCode || 400, err.message);
      }
      for (const old of oldImages) {
        if (!kept.includes(old)) httpUtils.deleteUploadByUrl(old);
      }
      nextImages = kept;
    }

    db.prepare(`
      UPDATE news_posts
      SET title = ?, category = ?, content = ?, images = ?, pinned = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(title, category, content, JSON.stringify(nextImages), pinned, id);

    const post = db.prepare('SELECT * FROM news_posts WHERE id = ?').get(id);
    return sendJson(res, 200, { post: { ...post, pinned: Boolean(post.pinned), images: nextImages } });
  }

  if (newsMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được xoá bài viết.')) return;
    const id = Number(newsMatch[1]);
    const existing = db.prepare('SELECT images FROM news_posts WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy bài viết.');
    for (const img of JSON.parse(existing.images || '[]')) {
      httpUtils.deleteUploadByUrl(img);
    }
    db.prepare('DELETE FROM news_posts WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/admissions' && method === 'GET') {
    const items = db.prepare('SELECT * FROM admission_items ORDER BY sort_order ASC, id DESC').all();
    return sendJson(res, 200, { items });
  }

  if (pathname === '/api/admissions' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được cập nhật thông tin tuyển sinh.')) return;
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const section = String(body.section || 'Thông báo tuyển sinh').trim();
    const summary = String(body.summary || '').trim();
    const content = String(body.content || '').trim();
    const highlightValue = String(body.highlight_value || '').trim();
    const externalLink = String(body.external_link || '').trim();
    const sortOrder = Number(body.sort_order) || 0;

    if (title.length < 3 || content.length < 5) {
      return sendError(res, 400, 'Vui lòng nhập đầy đủ tiêu đề và nội dung tuyển sinh.');
    }
    let imageUrl = '';
    if (body.image_data) {
      imageUrl = httpUtils.saveBase64Image(body.image_data, 'admissions');
    }

    const info = db.prepare(`
      INSERT INTO admission_items (title, section, summary, content, highlight_value, image_url, external_link, sort_order, author_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(title, section, summary, content, highlightValue, imageUrl, externalLink, sortOrder, currentUser.id);

    const item = db.prepare('SELECT * FROM admission_items WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { item });
  }

  const admMatch = pathname.match(/^\/api\/admissions\/(\d+)$/);
  if (admMatch && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove)) return;
    const id = Number(admMatch[1]);
    const existing = db.prepare('SELECT * FROM admission_items WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy mục tuyển sinh.');

    const body = await readJsonBody(req);
    let imageUrl = existing.image_url;
    if (body.remove_image) {
      httpUtils.deleteUploadByUrl(existing.image_url);
      imageUrl = '';
    } else if (body.image_data) {
      httpUtils.deleteUploadByUrl(existing.image_url);
      imageUrl = httpUtils.saveBase64Image(body.image_data, 'admissions');
    }

    db.prepare(`
      UPDATE admission_items
      SET title = ?, section = ?, summary = ?, content = ?, highlight_value = ?, image_url = ?, external_link = ?, sort_order = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      String(body.title ?? existing.title).trim(),
      String(body.section ?? existing.section).trim(),
      String(body.summary ?? existing.summary).trim(),
      String(body.content ?? existing.content).trim(),
      String(body.highlight_value ?? existing.highlight_value).trim(),
      imageUrl,
      String(body.external_link ?? existing.external_link).trim(),
      body.sort_order !== undefined ? Number(body.sort_order) || 0 : existing.sort_order,
      id
    );

    const item = db.prepare('SELECT * FROM admission_items WHERE id = ?').get(id);
    return sendJson(res, 200, { item });
  }

  if (admMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove)) return;
    const id = Number(admMatch[1]);
    const existing = db.prepare('SELECT image_url FROM admission_items WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy mục tuyển sinh.');
    httpUtils.deleteUploadByUrl(existing.image_url);
    db.prepare('DELETE FROM admission_items WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== PUBLIC: TEACHERS (GIỚI THIỆU GIÁO VIÊN) ====================
  if (pathname === '/api/teachers' && method === 'GET') {
    const subject = String(urlObj.searchParams.get('subject') || '').trim();
    const search = String(urlObj.searchParams.get('search') || '').trim().toLowerCase();
    let teachers = db.prepare('SELECT * FROM teacher_profiles ORDER BY sort_order ASC, full_name ASC').all();
    if (subject && subject !== 'Tất cả') {
      teachers = teachers.filter((t) => t.subject === subject);
    }
    if (search) {
      teachers = teachers.filter(
        (t) =>
          t.full_name.toLowerCase().includes(search) ||
          t.subject.toLowerCase().includes(search) ||
          (t.position && t.position.toLowerCase().includes(search))
      );
    }
    return sendJson(res, 200, { teachers });
  }

  if (pathname === '/api/teachers' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được thêm hồ sơ giáo viên.')) return;
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const subject = String(body.subject || '').trim();
    if (fullName.length < 2 || !subject) {
      return sendError(res, 400, 'Vui lòng nhập họ tên và bộ môn của giáo viên.');
    }
    let avatarUrl = '';
    if (body.avatar_data) {
      avatarUrl = httpUtils.saveBase64Image(body.avatar_data, 'teachers');
    }
    const info = db.prepare(`
      INSERT INTO teacher_profiles (full_name, subject, position, qualification, homeroom_class, bio, achievements, avatar_url, email, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fullName,
      subject,
      String(body.position || 'Giáo viên bộ môn').trim(),
      String(body.qualification || '').trim(),
      String(body.homeroom_class || '').trim(),
      String(body.bio || '').trim(),
      String(body.achievements || '').trim(),
      avatarUrl,
      String(body.email || '').trim(),
      Number(body.sort_order) || 0
    );
    const teacher = db.prepare('SELECT * FROM teacher_profiles WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { teacher });
  }

  const teacherMatch = pathname.match(/^\/api\/teachers\/(\d+)$/);
  if (teacherMatch && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove)) return;
    const id = Number(teacherMatch[1]);
    const existing = db.prepare('SELECT * FROM teacher_profiles WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy giáo viên.');

    const body = await readJsonBody(req);
    let avatarUrl = existing.avatar_url;
    if (body.remove_avatar) {
      httpUtils.deleteUploadByUrl(existing.avatar_url);
      avatarUrl = '';
    } else if (body.avatar_data) {
      httpUtils.deleteUploadByUrl(existing.avatar_url);
      avatarUrl = httpUtils.saveBase64Image(body.avatar_data, 'teachers');
    }

    db.prepare(`
      UPDATE teacher_profiles
      SET full_name = ?, subject = ?, position = ?, qualification = ?, homeroom_class = ?, bio = ?, achievements = ?, avatar_url = ?, email = ?, sort_order = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      String(body.full_name ?? existing.full_name).trim(),
      String(body.subject ?? existing.subject).trim(),
      String(body.position ?? existing.position).trim(),
      String(body.qualification ?? existing.qualification).trim(),
      String(body.homeroom_class ?? existing.homeroom_class).trim(),
      String(body.bio ?? existing.bio).trim(),
      String(body.achievements ?? existing.achievements).trim(),
      avatarUrl,
      String(body.email ?? existing.email).trim(),
      body.sort_order !== undefined ? Number(body.sort_order) || 0 : existing.sort_order,
      id
    );
    const teacher = db.prepare('SELECT * FROM teacher_profiles WHERE id = ?').get(id);
    return sendJson(res, 200, { teacher });
  }

  if (teacherMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove)) return;
    const id = Number(teacherMatch[1]);
    const existing = db.prepare('SELECT avatar_url FROM teacher_profiles WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy giáo viên.');
    httpUtils.deleteUploadByUrl(existing.avatar_url);
    db.prepare('DELETE FROM teacher_profiles WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== PUBLIC: RULES / VIOLATION TYPES (NỘI QUY) ====================
  if (pathname === '/api/rules' && method === 'GET') {
    const rules = db.prepare('SELECT * FROM violation_types WHERE active = 1 ORDER BY category ASC, points ASC, id ASC').all();
    return sendJson(res, 200, { baseScore: SCHOOL_CONFIG.baseScore, rules });
  }

  if (pathname === '/api/rules' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove, 'Chỉ Admin, Mod hoặc QTV Đoàn trường mới được thêm nội quy.')) return;
    const body = await readJsonBody(req);
    const name = String(body.name || '').trim();
    const category = String(body.category || 'Nề nếp').trim();
    const points = Math.max(1, Math.min(100, Math.round(Number(body.points) || 0)));
    const description = String(body.description || '').trim();
    if (name.length < 2) return sendError(res, 400, 'Tên lỗi vi phạm không hợp lệ.');

    const code = `RULE_${Date.now().toString(36).toUpperCase()}`;
    const info = db.prepare(`
      INSERT INTO violation_types (code, name, points, category, description)
      VALUES (?, ?, ?, ?, ?)
    `).run(code, name, points, category, description);

    const rule = db.prepare('SELECT * FROM violation_types WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { rule });
  }

  const ruleMatch = pathname.match(/^\/api\/rules\/(\d+)$/);
  if (ruleMatch && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove)) return;
    const id = Number(ruleMatch[1]);
    const existing = db.prepare('SELECT * FROM violation_types WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy quy định vi phạm.');

    const body = await readJsonBody(req);
    const name = String(body.name ?? existing.name).trim();
    const category = String(body.category ?? existing.category).trim();
    const points = body.points !== undefined ? Math.max(1, Math.min(100, Math.round(Number(body.points) || 1))) : existing.points;
    const description = String(body.description ?? existing.description).trim();

    db.prepare('UPDATE violation_types SET name = ?, category = ?, points = ?, description = ? WHERE id = ?')
      .run(name, category, points, description, id);

    const rule = db.prepare('SELECT * FROM violation_types WHERE id = ?').get(id);
    return sendJson(res, 200, { rule });
  }

  if (ruleMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove)) return;
    const id = Number(ruleMatch[1]);
    db.prepare('UPDATE violation_types SET active = 0 WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== TIMETABLE (7x10 + EDITABLE PERIOD SLOTS) ====================
  if (pathname === '/api/timetable/slots' && method === 'GET') {
    if (!requireAnySession(res, currentUser)) return;
    const slots = db.prepare('SELECT period, session, start_time, end_time, label, updated_at FROM timetable_slots ORDER BY period ASC').all();
    return sendJson(res, 200, { slots });
  }

  if (pathname === '/api/timetable/slots' && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được chỉnh sửa khung giờ tiết học.')) return;
    const body = await readJsonBody(req);
    const items = Array.isArray(body.slots) ? body.slots : [];
    if (items.length === 0) return sendError(res, 400, 'Danh sách khung giờ không được để trống.');

    const stmt = db.prepare(`
      UPDATE timetable_slots
      SET start_time = ?, end_time = ?, label = ?, updated_by = ?, updated_at = datetime('now')
      WHERE period = ?
    `);

    for (const s of items) {
      const period = Number(s.period);
      const startTime = String(s.start_time || '').trim();
      const endTime = String(s.end_time || '').trim();
      const label = String(s.label || '').trim().slice(0, 50);

      if (!Number.isInteger(period) || period < 1 || period > 10) {
        return sendError(res, 400, 'Số tiết học phải từ 1 đến 10.');
      }
      if (!validateTimeStr(startTime)) {
        return sendError(res, 400, `Giờ bắt đầu của Tiết ${period} phải đúng định dạng HH:MM (VD: 07:15).`);
      }
      if (endTime && !validateTimeStr(endTime)) {
        return sendError(res, 400, `Giờ kết thúc của Tiết ${period} phải đúng định dạng HH:MM (VD: 08:00).`);
      }
      stmt.run(startTime, endTime, label, currentUser.id, period);
    }

    const slots = db.prepare('SELECT period, session, start_time, end_time, label, updated_at FROM timetable_slots ORDER BY period ASC').all();
    return sendJson(res, 200, { slots });
  }

  if (pathname === '/api/timetable/class' && method === 'GET') {
    if (!requireAnySession(res, currentUser)) return;
    const defaultClass = (currentUser.class_name && classSet.has(currentUser.class_name)) ? currentUser.class_name : (allClasses[0] || '');
    const className = String(urlObj.searchParams.get('class_name') || defaultClass).trim();
    if (!classSet.has(className)) {
      return sendError(res, 400, 'Lớp học không hợp lệ.');
    }
    const cells = db.prepare(`
      SELECT c.day_of_week, c.period, c.subject, c.detail, c.room, c.teacher_user_id, c.updated_at,
             u.full_name AS teacher_name, u.username AS teacher_username
      FROM timetable_cells c
      LEFT JOIN users u ON u.id = c.teacher_user_id
      WHERE c.scope = 'class' AND c.target_key = ?
    `).all(className).map((c) => ({
      day_of_week: c.day_of_week,
      period: c.period,
      subject: c.subject,
      detail: c.teacher_name || c.detail || '',
      room: c.room,
      teacher_user_id: c.teacher_user_id || null,
      teacher_username: c.teacher_username || '',
      updated_at: c.updated_at,
    }));
    const slots = db.prepare('SELECT period, session, start_time, end_time, label, updated_at FROM timetable_slots ORDER BY period ASC').all();

    let teacherAccounts = [];
    let busyBySlot = {};
    if (auth.isModOrAbove(currentUser)) {
      teacherAccounts = listRegisteredTeacherAccounts(db);
      const otherAssignments = db.prepare(`
        SELECT target_key, day_of_week, period, subject, teacher_user_id
        FROM timetable_cells
        WHERE scope = 'class' AND teacher_user_id IS NOT NULL AND target_key != ?
      `).all(className);
      for (const a of otherAssignments) {
        const k = `${a.day_of_week}-${a.period}`;
        if (!busyBySlot[k]) busyBySlot[k] = [];
        busyBySlot[k].push({ teacher_user_id: a.teacher_user_id, class_name: a.target_key, subject: a.subject });
      }
    }

    return sendJson(res, 200, { class_name: className, cells, slots, teacherAccounts, busyBySlot });
  }

  if (pathname === '/api/timetable/class' && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được chỉnh sửa thời khoá biểu.')) return;
    const body = await readJsonBody(req);
    const className = String(body.class_name || '').trim();
    if (!classSet.has(className)) {
      return sendError(res, 400, 'Lớp học không hợp lệ.');
    }
    const cells = Array.isArray(body.cells) ? body.cells : [body];
    const err = upsertValidatedClassTimetable(db, className, cells, currentUser.id);
    if (err) return sendError(res, err.status, err.message);

    const updated = db.prepare(`
      SELECT c.day_of_week, c.period, c.subject, c.detail, c.room, c.teacher_user_id, c.updated_at,
             u.full_name AS teacher_name, u.username AS teacher_username
      FROM timetable_cells c
      LEFT JOIN users u ON u.id = c.teacher_user_id
      WHERE c.scope = 'class' AND c.target_key = ?
    `).all(className).map((c) => ({
      day_of_week: c.day_of_week,
      period: c.period,
      subject: c.subject,
      detail: c.teacher_name || c.detail || '',
      room: c.room,
      teacher_user_id: c.teacher_user_id || null,
      teacher_username: c.teacher_username || '',
      updated_at: c.updated_at,
    }));
    return sendJson(res, 200, { class_name: className, cells: updated });
  }

  if (pathname === '/api/timetable/teachers' && method === 'GET') {
    if (!requireCheck(res, currentUser, auth.isTeacherOrAbove, 'Chỉ giáo viên trở lên mới được xem thời khoá biểu giáo viên.')) return;
    // STRICT REQUIREMENT: ONLY registered user accounts with 'giao_vien' role!
    const teachers = listRegisteredTeacherAccounts(db);
    return sendJson(res, 200, { teachers });
  }

  if (pathname === '/api/timetable/teacher' && method === 'GET') {
    if (!requireCheck(res, currentUser, auth.isTeacherOrAbove, 'Chỉ giáo viên trở lên mới được xem thời khoá biểu giáo viên.')) return;
    const teacherAccounts = listRegisteredTeacherAccounts(db);
    const reqId = Number(urlObj.searchParams.get('teacher_id')) || 0;
    const reqKey = String(urlObj.searchParams.get('teacher_key') || '').trim();

    let teacher = null;
    if (reqId) teacher = teacherAccounts.find((t) => t.id === reqId);
    else if (reqKey) teacher = teacherAccounts.find((t) => t.key === reqKey || t.username === reqKey);
    else teacher = teacherAccounts.find((t) => t.id === currentUser.id) || teacherAccounts[0] || null;

    const slots = db.prepare('SELECT period, session, start_time, end_time, label, updated_at FROM timetable_slots ORDER BY period ASC').all();
    if (!teacher) {
      return sendJson(res, 200, { teacher: null, teacher_key: '', cells: [], slots });
    }

    // Automatically synced from unified class timetable cells where teacher_user_id = teacher.id!
    const rows = db.prepare(`
      SELECT target_key AS class_name, day_of_week, period, subject, room, updated_at
      FROM timetable_cells
      WHERE scope = 'class' AND teacher_user_id = ?
    `).all(teacher.id);

    const cells = rows.map((r) => ({
      day_of_week: r.day_of_week,
      period: r.period,
      class_name: r.class_name,
      raw_subject: r.subject,
      subject: `${r.class_name} — ${r.subject}`,
      detail: `Lớp ${r.class_name}`,
      room: r.room,
      teacher_user_id: teacher.id,
      updated_at: r.updated_at,
    }));
    return sendJson(res, 200, { teacher, teacher_key: teacher.key, cells, slots });
  }

  if (pathname === '/api/timetable/teacher' && method === 'PUT') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được chỉnh sửa thời khoá biểu giáo viên.')) return;
    const body = await readJsonBody(req);
    const teacherAccounts = listRegisteredTeacherAccounts(db);
    const reqId = Number(body.teacher_id) || 0;
    const reqKey = String(body.teacher_key || '').trim();
    const teacher = reqId
      ? teacherAccounts.find((t) => t.id === reqId)
      : teacherAccounts.find((t) => t.key === reqKey || t.username === reqKey);
    if (!teacher) {
      return sendError(res, 400, 'Giáo viên giảng dạy phải là giáo viên đã có tài khoản trong hệ thống.');
    }

    const day = Number(body.day_of_week);
    const period = Number(body.period);
    if (day < 2 || day > 8 || period < 1 || period > 10) {
      return sendError(res, 400, 'Thứ hoặc tiết học không hợp lệ.');
    }

    const className = String(body.class_name || '').trim();
    const subject = String(body.subject || '').trim();
    const room = String(body.room || '').trim();

    if (!className && !subject) {
      // Clear whatever class this teacher was teaching at (day, period)
      db.prepare("DELETE FROM timetable_cells WHERE scope = 'class' AND teacher_user_id = ? AND day_of_week = ? AND period = ?")
        .run(teacher.id, day, period);
      return sendJson(res, 200, { ok: true });
    }

    if (!classSet.has(className)) {
      return sendError(res, 400, 'Vui lòng chọn lớp học hợp lệ để xếp lịch dạy.');
    }
    const err = upsertValidatedClassTimetable(db, className, [{ day_of_week: day, period, subject, room, teacher_user_id: teacher.id }], currentUser.id);
    if (err) return sendError(res, err.status, err.message);

    return sendJson(res, 200, { ok: true });
  }

  // ==================== DOCUMENTS: SPLIT (GIÁO VIÊN vs HỌC SINH) + LIKE + COMMENT + AUTHOR-ONLY EDIT ====================
  if (pathname === '/api/documents' && method === 'GET') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền xem tài liệu học tập.')) return;
    const reqAudience = String(urlObj.searchParams.get('audience') || '').trim();
    const mineOnly = urlObj.searchParams.get('mine') === '1';
    const subject = String(urlObj.searchParams.get('subject') || '').trim();
    const grade = String(urlObj.searchParams.get('grade') || '').trim();
    const search = String(urlObj.searchParams.get('search') || '').trim().toLowerCase();

    let docs = [];
    let resolvedAudience = reqAudience;

    if (mineOnly) {
      if (!auth.hasRole(currentUser, 'giao_vien')) {
        return sendError(res, 403, 'Chỉ giáo viên mới có mục tài liệu tự đăng.');
      }
      docs = db.prepare('SELECT * FROM documents WHERE author_id = ? ORDER BY id DESC').all(currentUser.id);
      if (reqAudience === 'giao_vien' || reqAudience === 'hoc_sinh') {
        docs = docs.filter((d) => d.audience === reqAudience);
      }
    } else {
      if (reqAudience === 'giao_vien') {
        if (!auth.canViewDocumentAudience(currentUser, 'giao_vien')) {
          return sendError(res, 403, 'Tài liệu của giáo viên chỉ giáo viên mới có quyền xem.');
        }
        docs = db.prepare("SELECT * FROM documents WHERE audience = 'giao_vien' ORDER BY id DESC").all();
      } else if (reqAudience === 'hoc_sinh') {
        if (!auth.canViewDocumentAudience(currentUser, 'hoc_sinh')) {
          return sendError(res, 403, 'Tài liệu học sinh chỉ học sinh và giáo viên mới có quyền xem.');
        }
        docs = db.prepare("SELECT * FROM documents WHERE audience = 'hoc_sinh' ORDER BY id DESC").all();
      } else {
        // Default based on role when audience is omitted
        if (auth.canViewDocumentAudience(currentUser, 'giao_vien')) {
          resolvedAudience = 'giao_vien';
          docs = db.prepare("SELECT * FROM documents WHERE audience = 'giao_vien' ORDER BY id DESC").all();
        } else if (auth.canViewDocumentAudience(currentUser, 'hoc_sinh')) {
          resolvedAudience = 'hoc_sinh';
          docs = db.prepare("SELECT * FROM documents WHERE audience = 'hoc_sinh' ORDER BY id DESC").all();
        } else {
          return sendJson(res, 200, { documents: [], audience: '' });
        }
      }
    }

    if (subject && subject !== 'Tất cả') {
      docs = docs.filter((d) => d.subject === subject);
    }
    if (grade && grade !== 'Tất cả') {
      docs = docs.filter((d) => d.grade === grade);
    }
    if (search) {
      docs = docs.filter(
        (d) =>
          d.title.toLowerCase().includes(search) ||
          d.description.toLowerCase().includes(search) ||
          d.author_name.toLowerCase().includes(search) ||
          d.subject.toLowerCase().includes(search)
      );
    }

    // Batch fetch like & comment counts
    const likeCounts = new Map(
      db.prepare('SELECT document_id, COUNT(*) AS cnt FROM document_likes GROUP BY document_id').all().map((r) => [r.document_id, r.cnt])
    );
    const myLikes = new Set(
      db.prepare('SELECT document_id FROM document_likes WHERE user_id = ?').all(currentUser.id).map((r) => r.document_id)
    );
    const commentCounts = new Map(
      db.prepare('SELECT document_id, COUNT(*) AS cnt FROM document_comments GROUP BY document_id').all().map((r) => [r.document_id, r.cnt])
    );

    const enriched = docs.map((d) => ({
      id: d.id,
      title: d.title,
      subject: d.subject,
      grade: d.grade,
      audience: d.audience || 'hoc_sinh',
      description: d.description,
      external_url: d.external_url,
      has_file: Boolean(d.file_path),
      file_name: d.file_name,
      file_size: d.file_size,
      download_count: d.download_count,
      like_count: likeCounts.get(d.id) || 0,
      liked_by_me: myLikes.has(d.id),
      comment_count: commentCounts.get(d.id) || 0,
      author_id: d.author_id,
      author_name: d.author_name,
      created_at: d.created_at,
      updated_at: d.updated_at,
      can_edit: d.author_id === currentUser.id, // STRICT: ONLY author can edit!
      can_delete: d.author_id === currentUser.id || auth.isModOrAbove(currentUser),
    }));
    return sendJson(res, 200, { documents: enriched, audience: resolvedAudience });
  }

  if (pathname === '/api/documents' && method === 'POST') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền tải tài liệu lên.')) return;

    if (!auth.hasRole(currentUser, 'giao_vien')) {
      return sendError(
        res,
        403,
        'Chỉ tài khoản có vai trò Giáo viên mới được tải tài liệu lên. Học sinh và các vai trò khác chỉ được xem và tải về.'
      );
    }
    if (!currentUser.subjects || currentUser.subjects.length === 0) {
      return sendError(
        res,
        400,
        'Tài khoản giáo viên của bạn chưa được gán bộ môn phụ trách. Vui lòng liên hệ Admin cập nhật bộ môn trước khi đăng tài liệu.'
      );
    }

    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const requestedSubject = String(body.subject || '').trim();
    const assignedSubject = requestedSubject || currentUser.subjects[0];
    const audience = body.audience === 'giao_vien' ? 'giao_vien' : 'hoc_sinh';
    const grade = String(body.grade || 'Chung').trim();
    const description = String(body.description || '').trim();
    const externalUrl = String(body.external_url || '').trim();

    if (!currentUser.subjects.includes(assignedSubject)) {
      return sendError(
        res,
        403,
        `Giáo viên chỉ được tải lên tài liệu thuộc bộ môn mình giảng dạy (${currentUser.subjects.join(', ')}).`
      );
    }

    if (title.length < 3) {
      return sendError(res, 400, 'Vui lòng nhập tiêu đề tài liệu (tối thiểu 3 ký tự).');
    }
    if (!externalUrl && !body.file_data) {
      return sendError(res, 400, 'Vui lòng đính kèm tệp tài liệu hoặc nhập đường dẫn chia sẻ.');
    }
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      return sendError(res, 400, 'Đường dẫn chia sẻ phải bắt đầu bằng http:// hoặc https://.');
    }

    let fileInfo = { filePath: '', fileName: '', fileSize: 0 };
    if (body.file_data && body.file_name) {
      fileInfo = httpUtils.saveBase64Document(body.file_data, body.file_name);
    }

    const info = db.prepare(`
      INSERT INTO documents (title, subject, grade, audience, description, external_url, file_path, file_name, file_size, author_id, author_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title,
      assignedSubject,
      grade,
      audience,
      description,
      externalUrl,
      fileInfo.filePath,
      fileInfo.fileName,
      fileInfo.fileSize,
      currentUser.id,
      currentUser.full_name
    );

    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(info.lastInsertRowid);
    return sendJson(res, 201, { document: doc });
  }

  const docLikeMatch = pathname.match(/^\/api\/documents\/(\d+)\/like$/);
  if (docLikeMatch && method === 'POST') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(docLikeMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc) return sendError(res, 404, 'Không tìm thấy tài liệu.');
    if (!auth.canViewDocument(currentUser, doc)) {
      return sendError(res, 403, 'Bạn không có quyền truy cập tài liệu này.');
    }

    const existing = db.prepare('SELECT 1 FROM document_likes WHERE document_id = ? AND user_id = ?').get(id, currentUser.id);
    let liked;
    if (existing) {
      db.prepare('DELETE FROM document_likes WHERE document_id = ? AND user_id = ?').run(id, currentUser.id);
      liked = false;
    } else {
      db.prepare('INSERT INTO document_likes (document_id, user_id) VALUES (?, ?)').run(id, currentUser.id);
      liked = true;
    }
    const likeCount = db.prepare('SELECT COUNT(*) AS c FROM document_likes WHERE document_id = ?').get(id).c;
    return sendJson(res, 200, { liked, like_count: likeCount });
  }

  const docCommentDelMatch = pathname.match(/^\/api\/documents\/(\d+)\/comments\/(\d+)$/);
  if (docCommentDelMatch && method === 'DELETE') {
    if (!requireMember(res, currentUser)) return;
    const docId = Number(docCommentDelMatch[1]);
    const commentId = Number(docCommentDelMatch[2]);
    const comment = db.prepare('SELECT * FROM document_comments WHERE id = ? AND document_id = ?').get(commentId, docId);
    if (!comment) return sendError(res, 404, 'Không tìm thấy bình luận.');
    if (comment.user_id !== currentUser.id && !auth.isModOrAbove(currentUser)) {
      return sendError(res, 403, 'Bạn chỉ có thể xoá bình luận của chính mình.');
    }
    db.prepare('DELETE FROM document_comments WHERE id = ?').run(commentId);
    const commentCount = db.prepare('SELECT COUNT(*) AS c FROM document_comments WHERE document_id = ?').get(docId).c;
    return sendJson(res, 200, { ok: true, comment_count: commentCount });
  }

  const docCommentsMatch = pathname.match(/^\/api\/documents\/(\d+)\/comments$/);
  if (docCommentsMatch && method === 'GET') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(docCommentsMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc) return sendError(res, 404, 'Không tìm thấy tài liệu.');
    if (!auth.canViewDocument(currentUser, doc)) {
      return sendError(res, 403, 'Bạn không có quyền xem bình luận của tài liệu này.');
    }
    const comments = db
      .prepare('SELECT * FROM document_comments WHERE document_id = ? ORDER BY id ASC')
      .all(id)
      .map((c) => ({
        ...c,
        author_roles: auth.parseRoles(c.author_roles),
        can_delete: c.user_id === currentUser.id || auth.isModOrAbove(currentUser),
      }));
    return sendJson(res, 200, { comments });
  }

  if (docCommentsMatch && method === 'POST') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(docCommentsMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc) return sendError(res, 404, 'Không tìm thấy tài liệu.');
    if (!auth.canViewDocument(currentUser, doc)) {
      return sendError(res, 403, 'Bạn không có quyền bình luận trên tài liệu này.');
    }
    const body = await readJsonBody(req);
    const content = String(body.content || '').trim();
    if (content.length < 1 || content.length > 1000) {
      return sendError(res, 400, 'Nội dung bình luận phải từ 1 đến 1000 ký tự.');
    }
    const info = db.prepare(`
      INSERT INTO document_comments (document_id, user_id, author_name, author_roles, content)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, currentUser.id, currentUser.full_name, JSON.stringify(currentUser.roles), content);

    const created = db.prepare('SELECT * FROM document_comments WHERE id = ?').get(info.lastInsertRowid);
    const commentCount = db.prepare('SELECT COUNT(*) AS c FROM document_comments WHERE document_id = ?').get(id).c;
    return sendJson(res, 201, {
      comment: {
        ...created,
        author_roles: currentUser.roles,
        can_delete: true,
      },
      comment_count: commentCount,
    });
  }

  const docDownloadMatch = pathname.match(/^\/api\/documents\/(\d+)\/download$/);
  if (docDownloadMatch && method === 'GET') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền tải tài liệu.')) return;
    const id = Number(docDownloadMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc || !doc.file_path) return sendError(res, 404, 'Không tìm thấy tệp tài liệu.');
    if (!auth.canViewDocument(currentUser, doc)) {
      return sendError(res, 403, 'Bạn không có quyền tải tài liệu thuộc phân khu này.');
    }
    const fullPath = path.resolve(UPLOADS_DIR, doc.file_path);
    if (!fullPath.startsWith(path.resolve(UPLOADS_DIR))) {
      return sendError(res, 403, 'Đường dẫn tệp không hợp lệ.');
    }
    db.prepare('UPDATE documents SET download_count = download_count + 1 WHERE id = ?').run(id);
    httpUtils.serveFile(res, fullPath, {
      downloadName: doc.file_name || 'tai-lieu',
      cacheControl: 'private, no-store',
    });
    return;
  }

  const docMatch = pathname.match(/^\/api\/documents\/(\d+)$/);
  if (docMatch && method === 'PUT') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(docMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc) return sendError(res, 404, 'Không tìm thấy tài liệu.');

    // STRICT REQUIREMENT: ONLY the author can edit their own document; cannot edit anyone else's!
    if (doc.author_id !== currentUser.id) {
      return sendError(res, 403, 'Người đăng tài liệu chỉ có thể sửa tài liệu của chính mình, không thể sửa tài liệu của người khác.');
    }

    const body = await readJsonBody(req);
    const title = String(body.title ?? doc.title).trim();
    const grade = String(body.grade ?? doc.grade).trim();
    const audience = body.audience ? (body.audience === 'giao_vien' ? 'giao_vien' : 'hoc_sinh') : doc.audience;
    const description = String(body.description ?? doc.description).trim();
    const externalUrl = String(body.external_url ?? doc.external_url).trim();

    if (title.length < 3) return sendError(res, 400, 'Tiêu đề tài liệu phải tối thiểu 3 ký tự.');
    const nextSubject = body.subject ? String(body.subject).trim() : doc.subject;
    if (nextSubject !== doc.subject && !currentUser.subjects.includes(nextSubject)) {
      return sendError(res, 403, `Không thể đổi sang bộ môn ngoài phạm vi giảng dạy của bạn (${currentUser.subjects.join(', ')}).`);
    }
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      return sendError(res, 400, 'Đường dẫn chia sẻ phải bắt đầu bằng http:// hoặc https://.');
    }

    let filePath = doc.file_path;
    let fileName = doc.file_name;
    let fileSize = doc.file_size;

    if (body.remove_file) {
      if (doc.file_path) httpUtils.deleteUploadByRel(doc.file_path);
      filePath = '';
      fileName = '';
      fileSize = 0;
    } else if (body.file_data && body.file_name) {
      const saved = httpUtils.saveBase64Document(body.file_data, body.file_name);
      if (doc.file_path) httpUtils.deleteUploadByRel(doc.file_path);
      filePath = saved.filePath;
      fileName = saved.fileName;
      fileSize = saved.fileSize;
    }

    if (!externalUrl && !filePath) {
      return sendError(res, 400, 'Tài liệu phải có tệp đính kèm hoặc đường dẫn chia sẻ.');
    }

    db.prepare(`
      UPDATE documents
      SET title = ?, subject = ?, grade = ?, audience = ?, description = ?, external_url = ?, file_path = ?, file_name = ?, file_size = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(title, nextSubject, grade, audience, description, externalUrl, filePath, fileName, fileSize, id);

    const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    return sendJson(res, 200, { document: updated });
  }

  if (docMatch && method === 'DELETE') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(docMatch[1]);
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!doc) return sendError(res, 404, 'Không tìm thấy tài liệu.');
    const canDel = auth.isModOrAbove(currentUser) || doc.author_id === currentUser.id;
    if (!canDel) {
      return sendError(res, 403, 'Bạn chỉ được xoá tài liệu do chính mình đăng tải.');
    }
    if (doc.file_path) httpUtils.deleteUploadByRel(doc.file_path);
    db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== VIOLATIONS & AUDIT HISTORY (VI PHẠM) ====================
  if (pathname === '/api/violations' && method === 'GET') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền xem mục Vi phạm.')) return;
    const status = String(urlObj.searchParams.get('status') || '').trim();
    const className = String(urlObj.searchParams.get('class_name') || '').trim();
    const weekStart = String(urlObj.searchParams.get('week_start') || '').trim();
    const search = String(urlObj.searchParams.get('search') || '').trim().toLowerCase();
    const page = Math.max(1, Number(urlObj.searchParams.get('page')) || 1);
    const limit = Math.min(50, Math.max(5, Number(urlObj.searchParams.get('limit')) || 20));

    const all = db.prepare('SELECT * FROM violations ORDER BY id DESC').all();
    const countsByStatus = { all: all.length, cho_nhan: 0, cho_duyet: 0, da_duyet: 0, tu_choi: 0 };
    for (const v of all) {
      if (countsByStatus[v.status] !== undefined) countsByStatus[v.status]++;
    }

    let filtered = all;
    if (status && status !== 'all') filtered = filtered.filter((v) => v.status === status);
    if (className && className !== 'all') filtered = filtered.filter((v) => v.class_name === className);
    if (weekStart && validateDateStr(weekStart)) {
      const weekEnd = httpUtils.addDays(weekStart, 6);
      filtered = filtered.filter((v) => v.violation_date >= weekStart && v.violation_date <= weekEnd);
    }
    const canSeeReporter = auth.canViewViolationReporter(currentUser);
    if (search) {
      filtered = filtered.filter(
        (v) =>
          (v.student_name && v.student_name.toLowerCase().includes(search)) ||
          (v.student_uuid && v.student_uuid.toLowerCase().includes(search)) ||
          (v.class_name && v.class_name.toLowerCase().includes(search)) ||
          v.violation_type_name.toLowerCase().includes(search) ||
          v.description.toLowerCase().includes(search) ||
          (canSeeReporter && v.reported_by_name.toLowerCase().includes(search))
      );
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit).map((v) => ({
      ...maskViolationForViewer(v, currentUser),
      can_claim: canUserClaimViolation(currentUser, v),
      can_review: auth.isQtvDoanOrAbove(currentUser),
      can_delete: auth.isModOrAbove(currentUser),
    }));

    return sendJson(res, 200, { items, total, page: safePage, totalPages, countsByStatus });
  }

  if (pathname === '/api/violations' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isSaoDoOrAbove, 'Chỉ Sao đỏ trở lên mới được khai báo vi phạm.')) return;
    const body = await readJsonBody(req);
    const violationTypeId = Number(body.violation_type_id);
    const description = String(body.description || '').trim();
    const className = String(body.class_name || '').trim();
    const violationDate = validateDateStr(body.violation_date) ? body.violation_date : httpUtils.getTodayVnDate();

    if (!body.image_data) return sendError(res, 400, 'Bắt buộc phải đính kèm hình ảnh minh chứng vi phạm.');
    if (!violationTypeId) return sendError(res, 400, 'Vui lòng chọn loại lỗi vi phạm.');
    if (description.length < 3) return sendError(res, 400, 'Vui lòng mô tả chi tiết hành vi vi phạm.');
    if (className && !classSet.has(className)) return sendError(res, 400, 'Lớp học không hợp lệ.');

    const vType = db.prepare('SELECT * FROM violation_types WHERE id = ? AND active = 1').get(violationTypeId);
    if (!vType) return sendError(res, 400, 'Loại lỗi vi phạm không tồn tại.');

    const imageUrl = httpUtils.saveBase64Image(body.image_data, 'violations');

    const info = db.prepare(`
      INSERT INTO violations (
        violation_date, class_name, violation_type_id, violation_type_name,
        points_deducted, description, image_url, status, reported_by, reported_by_name
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'cho_nhan', ?, ?)
    `).run(violationDate, className, vType.id, vType.name, vType.points, description, imageUrl, currentUser.id, currentUser.full_name);

    const violationId = info.lastInsertRowid;
    db.prepare(`
      INSERT INTO violation_history (violation_id, actor_id, actor_name, action, old_status, new_status, old_points, new_points, old_type_name, new_type_name, note)
      VALUES (?, ?, ?, 'Tạo báo cáo vi phạm', '', 'cho_nhan', NULL, ?, '', ?, ?)
    `).run(
      violationId,
      currentUser.id,
      currentUser.full_name,
      vType.points,
      vType.name,
      className ? `Ghi nhận nghi vấn lớp ${className}: ${description}` : description
    );

    const created = db.prepare('SELECT * FROM violations WHERE id = ?').get(violationId);
    return sendJson(res, 201, { violation: created });
  }

  const vClaimMatch = pathname.match(/^\/api\/violations\/(\d+)\/claim$/);
  if (vClaimMatch && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isBiThuOrAbove, 'Chỉ Bí thư lớp hoặc QTV Đoàn trường mới được nhận vi phạm.')) return;
    const id = Number(vClaimMatch[1]);
    const v = db.prepare('SELECT * FROM violations WHERE id = ?').get(id);
    if (!v) return sendError(res, 404, 'Không tìm thấy vi phạm.');

    const isHigher = auth.isQtvDoanOrAbove(currentUser);
    if (!isHigher && v.status !== 'cho_nhan') {
      return sendError(res, 400, 'Vi phạm này đã được tiếp nhận hoặc đã xét duyệt.');
    }

    const body = await readJsonBody(req);
    const studentUuid = String(body.student_uuid || '').trim();
    const note = String(body.note || '').trim();
    if (!studentUuid) return sendError(res, 400, 'Vui lòng chọn học sinh (mã UUID) vi phạm.');

    const studentRow = db.prepare('SELECT * FROM users WHERE uuid = ? AND is_guest = 0').get(studentUuid);
    if (!studentRow) return sendError(res, 404, 'Không tìm thấy học sinh có mã UUID này.');
    const student = auth.sanitizeUser(studentRow);
    if (!student.class_name || !classSet.has(student.class_name)) {
      return sendError(res, 400, 'Tài khoản được chọn chưa được gán lớp học hợp lệ.');
    }

    if (!isHigher) {
      if (!currentUser.class_name) {
        return sendError(res, 403, 'Tài khoản Bí thư của bạn chưa được gán lớp học.');
      }
      if (v.class_name && v.class_name !== currentUser.class_name) {
        return sendError(res, 403, `Chỉ bí thư lớp ${v.class_name} mới có thể nhận vi phạm này. Bạn không được nhận hộ lớp khác!`);
      }
      if (student.class_name !== currentUser.class_name) {
        return sendError(res, 403, `Bí thư lớp ${currentUser.class_name} chỉ được nhận vi phạm cho học sinh thuộc lớp ${currentUser.class_name}!`);
      }
    }

    const oldStatus = v.status;
    const nextStatus = v.status === 'cho_nhan' ? 'cho_duyet' : v.status;

    db.prepare(`
      UPDATE violations
      SET class_name = ?, student_id = ?, student_uuid = ?, student_name = ?,
          status = ?, claimed_by = ?, claimed_by_name = ?, claimed_at = datetime('now'),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(student.class_name, student.id, student.uuid, student.full_name, nextStatus, currentUser.id, currentUser.full_name, id);

    db.prepare(`
      INSERT INTO violation_history (violation_id, actor_id, actor_name, action, old_status, new_status, old_points, new_points, old_type_name, new_type_name, note)
      VALUES (?, ?, ?, 'Bí thư lớp nhận vi phạm', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      currentUser.id,
      currentUser.full_name,
      oldStatus,
      nextStatus,
      v.points_deducted,
      v.points_deducted,
      v.violation_type_name,
      v.violation_type_name,
      `Xác nhận học sinh ${student.full_name} (Lớp ${student.class_name} — UUID: ${student.uuid})${note ? `. Ghi chú: ${note}` : ''}`
    );

    const updated = db.prepare('SELECT * FROM violations WHERE id = ?').get(id);
    return sendJson(res, 200, { violation: updated });
  }

  const vReviewMatch = pathname.match(/^\/api\/violations\/(\d+)\/review$/);
  if (vReviewMatch && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove, 'Chỉ QTV Đoàn trường, Mod hoặc Admin mới được xét duyệt vi phạm.')) return;
    const id = Number(vReviewMatch[1]);
    const v = db.prepare('SELECT * FROM violations WHERE id = ?').get(id);
    if (!v) return sendError(res, 404, 'Không tìm thấy vi phạm.');

    const body = await readJsonBody(req);
    const nextStatus = String(body.status || '').trim();
    if (!['da_duyet', 'tu_choi', 'cho_duyet'].includes(nextStatus)) {
      return sendError(res, 400, 'Trạng thái xét duyệt không hợp lệ.');
    }

    let nextTypeId = v.violation_type_id;
    let nextTypeName = v.violation_type_name;
    let nextPoints = v.points_deducted;

    if (body.violation_type_id && Number(body.violation_type_id) !== v.violation_type_id) {
      const vt = db.prepare('SELECT * FROM violation_types WHERE id = ?').get(Number(body.violation_type_id));
      if (!vt) return sendError(res, 400, 'Loại lỗi vi phạm không tồn tại.');
      nextTypeId = vt.id;
      nextTypeName = vt.name;
      nextPoints = vt.points;
    }
    if (body.points_deducted !== undefined && body.points_deducted !== '') {
      const p = Math.round(Number(body.points_deducted));
      if (Number.isNaN(p) || p < 0 || p > 100) return sendError(res, 400, 'Điểm trừ phải từ 0 đến 100.');
      nextPoints = p;
    }

    let nextClass = v.class_name;
    let nextStudentId = v.student_id;
    let nextStudentUuid = v.student_uuid;
    let nextStudentName = v.student_name;

    if (body.student_uuid && body.student_uuid !== v.student_uuid) {
      const sRow = db.prepare('SELECT * FROM users WHERE uuid = ? AND is_guest = 0').get(String(body.student_uuid).trim());
      if (!sRow) return sendError(res, 404, 'Không tìm thấy học sinh với UUID đã chọn.');
      const s = auth.sanitizeUser(sRow);
      nextStudentId = s.id;
      nextStudentUuid = s.uuid;
      nextStudentName = s.full_name;
      if (s.class_name) nextClass = s.class_name;
    } else if (body.class_name !== undefined && body.class_name !== v.class_name) {
      const cn = String(body.class_name || '').trim();
      if (cn && !classSet.has(cn)) return sendError(res, 400, 'Lớp học không hợp lệ.');
      nextClass = cn;
    }

    if (nextStatus === 'da_duyet' && !nextClass) {
      return sendError(res, 400, 'Cần xác định lớp học trước khi duyệt trừ điểm.');
    }

    const note = String(body.note || '').trim();
    const isChangeAfterReview = v.status === 'da_duyet' || v.status === 'tu_choi';
    const actionLabel = isChangeAfterReview ? 'Thay đổi quyết định xét duyệt' : 'Xét duyệt vi phạm';

    db.prepare(`
      UPDATE violations
      SET status = ?, violation_type_id = ?, violation_type_name = ?, points_deducted = ?,
          class_name = ?, student_id = ?, student_uuid = ?, student_name = ?,
          reviewed_by = ?, reviewed_by_name = ?, reviewed_at = datetime('now'),
          review_note = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      nextStatus,
      nextTypeId,
      nextTypeName,
      nextPoints,
      nextClass,
      nextStudentId,
      nextStudentUuid,
      nextStudentName,
      currentUser.id,
      currentUser.full_name,
      note,
      id
    );

    db.prepare(`
      INSERT INTO violation_history (
        violation_id, actor_id, actor_name, action,
        old_status, new_status, old_points, new_points,
        old_type_name, new_type_name, note
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, currentUser.id, currentUser.full_name, actionLabel, v.status, nextStatus, v.points_deducted, nextPoints, v.violation_type_name, nextTypeName, note);

    const updated = db.prepare('SELECT * FROM violations WHERE id = ?').get(id);
    const history = db.prepare('SELECT * FROM violation_history WHERE violation_id = ? ORDER BY id DESC').all(id);
    return sendJson(res, 200, {
      violation: maskViolationForViewer(updated, currentUser),
      history: maskViolationHistoryForViewer(history, updated, currentUser),
    });
  }

  const vMatch = pathname.match(/^\/api\/violations\/(\d+)$/);
  if (vMatch && method === 'GET') {
    if (!requireMember(res, currentUser)) return;
    const id = Number(vMatch[1]);
    const v = db.prepare('SELECT * FROM violations WHERE id = ?').get(id);
    if (!v) return sendError(res, 404, 'Không tìm thấy vi phạm.');
    const history = db.prepare('SELECT * FROM violation_history WHERE violation_id = ? ORDER BY id DESC').all(id);
    return sendJson(res, 200, {
      violation: {
        ...maskViolationForViewer(v, currentUser),
        can_claim: canUserClaimViolation(currentUser, v),
        can_review: auth.isQtvDoanOrAbove(currentUser),
        can_delete: auth.isModOrAbove(currentUser),
      },
      history: maskViolationHistoryForViewer(history, v, currentUser),
    });
  }

  if (vMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isModOrAbove, 'Chỉ Admin hoặc Mod mới được xoá bản ghi vi phạm.')) return;
    const id = Number(vMatch[1]);
    const existing = db.prepare('SELECT image_url FROM violations WHERE id = ?').get(id);
    if (!existing) return sendError(res, 404, 'Không tìm thấy vi phạm.');
    httpUtils.deleteUploadByUrl(existing.image_url);
    db.prepare('DELETE FROM violations WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  // ==================== CLASS RANKINGS (BẢNG XẾP HẠNG LỚP) ====================
  if (pathname === '/api/rankings' && method === 'GET') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền xem bảng xếp hạng.')) return;
    const period = String(urlObj.searchParams.get('period') || 'all');
    const weekStart = String(urlObj.searchParams.get('week_start') || httpUtils.getMondayOfDate(httpUtils.getTodayVnDate()));
    const gradeFilter = String(urlObj.searchParams.get('grade') || 'all');

    let approved = db.prepare(`
      SELECT id, violation_date, class_name, student_name, student_uuid, violation_type_name, points_deducted, description
      FROM violations
      WHERE status = 'da_duyet' AND class_name != ''
      ORDER BY violation_date DESC, id DESC
    `).all();

    const dateRows = db.prepare('SELECT DISTINCT violation_date FROM violations ORDER BY violation_date DESC').all();
    const weekSet = new Set([httpUtils.getMondayOfDate(httpUtils.getTodayVnDate())]);
    for (const r of dateRows) {
      if (validateDateStr(r.violation_date)) weekSet.add(httpUtils.getMondayOfDate(r.violation_date));
    }
    const availableWeeks = Array.from(weekSet)
      .sort()
      .reverse()
      .map((mon) => ({ week_start: mon, week_end: httpUtils.addDays(mon, 6) }));

    if (period === 'week' && validateDateStr(weekStart)) {
      const weekEnd = httpUtils.addDays(weekStart, 6);
      approved = approved.filter((v) => v.violation_date >= weekStart && v.violation_date <= weekEnd);
    }

    const byClass = new Map();
    for (const cls of allClasses) {
      byClass.set(cls, {
        class_name: cls,
        grade: gradeMap.get(cls) || null,
        base_score: SCHOOL_CONFIG.baseScore,
        violation_count: 0,
        total_deducted: 0,
        score: SCHOOL_CONFIG.baseScore,
        violations: [],
      });
    }

    for (const v of approved) {
      const entry = byClass.get(v.class_name);
      if (!entry) continue;
      entry.violation_count += 1;
      entry.total_deducted += Number(v.points_deducted) || 0;
      entry.score = entry.base_score - entry.total_deducted;
      entry.violations.push(v);
    }

    let list = Array.from(byClass.values());
    if (['10', '11', '12'].includes(gradeFilter)) {
      list = list.filter((x) => String(x.grade) === gradeFilter);
    }

    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.violation_count !== b.violation_count) return a.violation_count - b.violation_count;
      return allClasses.indexOf(a.class_name) - allClasses.indexOf(b.class_name);
    });

    let currentRank = 1;
    for (let i = 0; i < list.length; i++) {
      if (i > 0 && list[i].score < list[i - 1].score) currentRank = i + 1;
      list[i].rank = currentRank;
      list[i].rating =
        list[i].score >= 95 ? 'Xuất sắc' : list[i].score >= 85 ? 'Tốt' : list[i].score >= 70 ? 'Khá' : 'Cần cố gắng';
    }

    return sendJson(res, 200, {
      period,
      week_start: weekStart,
      week_end: validateDateStr(weekStart) ? httpUtils.addDays(weekStart, 6) : '',
      grade: gradeFilter,
      availableWeeks,
      rankings: list,
    });
  }

  // ==================== WEEKLY DUTY ROSTER (PHÂN CÔNG TRỰC TUẦN) ====================
  if (pathname === '/api/duty/schedule' && method === 'GET') {
    if (!requireMember(res, currentUser, 'Tài khoản khách không có quyền xem phân công trực tuần.')) return;
    const weeks = db.prepare('SELECT * FROM duty_weeks ORDER BY effective_date DESC, id DESC').all();
    const requestedWeekId = Number(urlObj.searchParams.get('week_id')) || (weeks[0] ? weeks[0].id : 0);
    const activeWeek = weeks.find((w) => w.id === requestedWeekId) || weeks[0] || null;

    const assignmentsMap = {};
    for (const cls of allClasses) assignmentsMap[cls] = [];

    if (activeWeek) {
      const rows = db.prepare(`
        SELECT da.id, da.target_class, da.sao_do_user_id, u.username, u.full_name, u.class_name AS sao_do_class, u.uuid
        FROM duty_assignments da
        JOIN users u ON u.id = da.sao_do_user_id
        WHERE da.week_id = ?
        ORDER BY da.id ASC
      `).all(activeWeek.id);

      for (const r of rows) {
        if (assignmentsMap[r.target_class]) {
          assignmentsMap[r.target_class].push({
            id: r.id,
            user_id: r.sao_do_user_id,
            username: r.username,
            full_name: r.full_name,
            sao_do_class: r.sao_do_class || '',
            uuid: r.uuid,
          });
        }
      }
    }

    let saoDoCandidates = [];
    if (auth.isQtvDoanOrAbove(currentUser)) {
      saoDoCandidates = db
        .prepare('SELECT id, uuid, username, full_name, roles, class_name, is_guest FROM users WHERE is_guest = 0 ORDER BY class_name ASC, full_name ASC')
        .all()
        .map(auth.sanitizeUser)
        .filter((u) => u.roles.includes('sao_do'))
        .map((u) => ({
          id: u.id,
          uuid: u.uuid,
          username: u.username,
          full_name: u.full_name,
          class_name: u.class_name,
        }));
    }

    return sendJson(res, 200, { weeks, activeWeek, assignments: assignmentsMap, saoDoCandidates });
  }

  if (pathname === '/api/duty/weeks' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove, 'Chỉ Admin, Mod hoặc QTV Đoàn trường mới được tạo tuần trực mới.')) return;
    const body = await readJsonBody(req);
    const effectiveDate = String(body.effective_date || '').trim();
    const label = String(body.label || '').trim();
    const copyFromLatest = body.copy_from_latest !== false;

    if (!validateDateStr(effectiveDate)) return sendError(res, 400, 'Ngày áp dụng phải đúng định dạng YYYY-MM-DD.');
    const dup = db.prepare('SELECT id FROM duty_weeks WHERE effective_date = ?').get(effectiveDate);
    if (dup) return sendError(res, 409, `Đã có lịch phân công áp dụng từ ngày ${effectiveDate}.`);

    const latest = db.prepare('SELECT id FROM duty_weeks ORDER BY effective_date DESC, id DESC LIMIT 1').get();
    const info = db.prepare('INSERT INTO duty_weeks (effective_date, label, created_by) VALUES (?, ?, ?)').run(effectiveDate, label, currentUser.id);
    const newWeekId = info.lastInsertRowid;

    let copiedCount = 0;
    if (copyFromLatest && latest) {
      const prevRows = db.prepare('SELECT target_class, sao_do_user_id FROM duty_assignments WHERE week_id = ?').all(latest.id);
      const ins = db.prepare('INSERT OR IGNORE INTO duty_assignments (week_id, target_class, sao_do_user_id, assigned_by) VALUES (?, ?, ?, ?)');
      for (const r of prevRows) {
        if (!classSet.has(r.target_class)) continue;
        ins.run(newWeekId, r.target_class, r.sao_do_user_id, currentUser.id);
        copiedCount++;
      }
    }

    const week = db.prepare('SELECT * FROM duty_weeks WHERE id = ?').get(newWeekId);
    return sendJson(res, 201, { week, copiedCount });
  }

  const dutyWeekMatch = pathname.match(/^\/api\/duty\/weeks\/(\d+)$/);
  if (dutyWeekMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove)) return;
    const id = Number(dutyWeekMatch[1]);
    db.prepare('DELETE FROM duty_weeks WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/duty/assignments' && method === 'POST') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove, 'Chỉ Admin, Mod hoặc QTV Đoàn trường mới được phân công sao đỏ.')) return;
    const body = await readJsonBody(req);
    const weekId = Number(body.week_id);
    const targetClass = String(body.target_class || '').trim();
    const saoDoUserId = Number(body.sao_do_user_id);

    if (!weekId || !classSet.has(targetClass) || !saoDoUserId) {
      return sendError(res, 400, 'Vui lòng chọn tuần, lớp được chấm và tài khoản sao đỏ hợp lệ.');
    }

    const week = db.prepare('SELECT id FROM duty_weeks WHERE id = ?').get(weekId);
    if (!week) return sendError(res, 404, 'Không tìm thấy tuần phân công.');

    const candidateRow = db.prepare('SELECT * FROM users WHERE id = ? AND is_guest = 0').get(saoDoUserId);
    if (!candidateRow) return sendError(res, 404, 'Không tìm thấy tài khoản sao đỏ.');
    const candidate = auth.sanitizeUser(candidateRow);
    if (!candidate.roles.includes('sao_do')) {
      return sendError(res, 400, 'Chỉ có thể phân công tài khoản có chức vụ Sao đỏ.');
    }

    try {
      const info = db.prepare(`
        INSERT INTO duty_assignments (week_id, target_class, sao_do_user_id, assigned_by)
        VALUES (?, ?, ?, ?)
      `).run(weekId, targetClass, saoDoUserId, currentUser.id);
      return sendJson(res, 201, {
        assignment: {
          id: info.lastInsertRowid,
          week_id: weekId,
          target_class: targetClass,
          user_id: candidate.id,
          username: candidate.username,
          full_name: candidate.full_name,
          sao_do_class: candidate.class_name,
        },
      });
    } catch {
      return sendError(res, 409, 'Sao đỏ này đã được phân công trực lớp này trong tuần hiện tại.');
    }
  }

  const dutyAssignMatch = pathname.match(/^\/api\/duty\/assignments\/(\d+)$/);
  if (dutyAssignMatch && method === 'DELETE') {
    if (!requireCheck(res, currentUser, auth.isQtvDoanOrAbove)) return;
    const id = Number(dutyAssignMatch[1]);
    db.prepare('DELETE FROM duty_assignments WHERE id = ?').run(id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/duty/export' && method === 'GET') {
    if (!requireMember(res, currentUser)) return;
    const weekId = Number(urlObj.searchParams.get('week_id'));
    const week = weekId
      ? db.prepare('SELECT * FROM duty_weeks WHERE id = ?').get(weekId)
      : db.prepare('SELECT * FROM duty_weeks ORDER BY effective_date DESC, id DESC LIMIT 1').get();

    const rows = week
      ? db.prepare(`
          SELECT da.target_class, u.full_name, u.username, u.class_name AS sao_do_class
          FROM duty_assignments da
          JOIN users u ON u.id = da.sao_do_user_id
          WHERE da.week_id = ?
          ORDER BY da.target_class ASC, u.full_name ASC
        `).all(week.id)
      : [];

    const byClass = new Map();
    for (const cls of allClasses) byClass.set(cls, []);
    for (const r of rows) {
      if (byClass.has(r.target_class)) byClass.get(r.target_class).push(r);
    }

    const lines = [
      ['Khối', 'Lớp được chấm', 'Sao đỏ phụ trách', 'Tên đăng nhập', 'Lớp của sao đỏ', 'Áp dụng từ ngày'].map(httpUtils.csvEscape).join(','),
    ];
    const dateLabel = week ? week.effective_date : '';
    for (const cls of allClasses) {
      const grade = `Khối ${gradeMap.get(cls) || ''}`;
      const list = byClass.get(cls);
      if (list.length === 0) {
        lines.push([grade, cls, '(Chưa phân công)', '', '', dateLabel].map(httpUtils.csvEscape).join(','));
      } else {
        for (const item of list) {
          lines.push([grade, cls, item.full_name, item.username, item.sao_do_class || '', dateLabel].map(httpUtils.csvEscape).join(','));
        }
      }
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const filename = `phan-cong-truc-tuan-${dateLabel || 'cnhb'}.csv`;
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    res.end(csvContent);
    return;
  }

  return sendError(res, 404, 'Không tìm thấy API yêu cầu.');
}

function canUserClaimViolation(user, violation) {
  if (!user || !violation || auth.isGuest(user)) return false;
  if (auth.isQtvDoanOrAbove(user)) return true;
  if (!auth.hasRole(user, 'bi_thu')) return false;
  if (violation.status !== 'cho_nhan') return false;
  if (!user.class_name) return false;
  if (violation.class_name && violation.class_name !== user.class_name) return false;
  return true;
}

function maskViolationForViewer(v, currentUser) {
  if (!v) return v;
  if (auth.canViewViolationReporter(currentUser)) {
    return { ...v, reporter_visible: true, is_my_report: Boolean(currentUser && v.reported_by === currentUser.id) };
  }
  const isMine = Boolean(currentUser && v.reported_by === currentUser.id);
  return {
    ...v,
    reported_by: null,
    reported_by_name: isMine ? 'Bạn (ẩn danh với người khác)' : 'Ẩn danh (Chỉ QTV Đoàn trường xem được)',
    reporter_visible: false,
    is_my_report: isMine,
  };
}

function maskViolationHistoryForViewer(history, violation, currentUser) {
  if (!Array.isArray(history)) return [];
  if (auth.canViewViolationReporter(currentUser)) return history;
  const isMine = Boolean(currentUser && violation && violation.reported_by === currentUser.id);
  return history.map((h) => {
    if (h.action === 'Tạo báo cáo vi phạm') {
      return {
        ...h,
        actor_id: null,
        actor_name: isMine ? 'Bạn (ẩn danh với người khác)' : 'Sao đỏ (Ẩn danh)',
      };
    }
    return h;
  });
}

function listRegisteredTeacherAccounts(db) {
  return db
    .prepare('SELECT id, uuid, username, full_name, roles, subject, subjects, is_guest FROM users WHERE is_guest = 0 ORDER BY full_name ASC')
    .all()
    .map(auth.sanitizeUser)
    .filter((u) => u.roles.includes('giao_vien'))
    .map((u) => ({
      id: u.id,
      uuid: u.uuid,
      key: `user:${u.username}`,
      username: u.username,
      full_name: u.full_name,
      subject: u.subject,
      subjects: u.subjects,
      label: u.subject ? `${u.full_name} (@${u.username} — ${u.subject})` : `${u.full_name} (@${u.username})`,
    }));
}

function upsertValidatedClassTimetable(db, className, cells, updatedBy) {
  const upsertStmt = db.prepare(`
    INSERT INTO timetable_cells (scope, target_key, day_of_week, period, subject, detail, room, teacher_user_id, updated_by, updated_at)
    VALUES ('class', ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(scope, target_key, day_of_week, period)
    DO UPDATE SET
      subject = excluded.subject,
      detail = excluded.detail,
      room = excluded.room,
      teacher_user_id = excluded.teacher_user_id,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `);
  const delStmt = db.prepare(`
    DELETE FROM timetable_cells WHERE scope = 'class' AND target_key = ? AND day_of_week = ? AND period = ?
  `);

  for (const c of cells) {
    const day = Number(c.day_of_week);
    const period = Number(c.period);
    if (day < 2 || day > 8 || period < 1 || period > 10) {
      return { status: 400, message: 'Thứ (2–8) hoặc tiết học (1–10) không hợp lệ.' };
    }
    const subject = String(c.subject || '').trim();
    const room = String(c.room || '').trim();
    const teacherId = Number(c.teacher_user_id) || 0;

    if (!subject && !teacherId && !room) {
      delStmt.run(className, day, period);
      continue;
    }

    if (!subject) {
      return { status: 400, message: 'Vui lòng nhập tên môn học cho tiết học này.' };
    }
    if (!teacherId) {
      return { status: 400, message: 'Giáo viên giảng dạy trong thời khoá biểu bắt buộc phải chọn từ tài khoản Giáo viên đã có trong hệ thống.' };
    }

    const tRow = db.prepare('SELECT * FROM users WHERE id = ? AND is_guest = 0').get(teacherId);
    if (!tRow) {
      return { status: 400, message: 'Không tìm thấy tài khoản giáo viên đã chọn.' };
    }
    const teacher = auth.sanitizeUser(tRow);
    if (!teacher.roles.includes('giao_vien')) {
      return { status: 400, message: `Tài khoản "${teacher.full_name}" không có vai trò Giáo viên nên không thể xếp vào thời khoá biểu.` };
    }

    // STRICT DOUBLE-BOOKING CHECK: A teacher cannot teach two different classes in the same (day, period)!
    const conflict = db.prepare(`
      SELECT target_key, subject
      FROM timetable_cells
      WHERE scope = 'class'
        AND teacher_user_id = ?
        AND day_of_week = ?
        AND period = ?
        AND target_key != ?
      LIMIT 1
    `).get(teacher.id, day, period, className);

    if (conflict) {
      const dayLabel = day === 8 ? 'Chủ nhật' : `Thứ ${day}`;
      return {
        status: 409,
        message: `Xung đột lịch dạy! Giáo viên ${teacher.full_name} (@${teacher.username}) đã được xếp dạy lớp ${conflict.target_key} (${conflict.subject}) vào ${dayLabel}, Tiết ${period}. Không thể xếp 1 giáo viên vào nhiều lớp trong cùng 1 tiết!`,
      };
    }

    upsertStmt.run(className, day, period, subject, teacher.full_name, room, teacher.id, updatedBy);
  }
  return null;
}

module.exports = { handleApi };
