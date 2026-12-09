'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const {
  DATA_DIR,
  DB_PATH,
  UPLOADS_DIR,
  CLASSES_BY_GRADE,
  DEFAULT_TIMETABLE_SLOTS,
  DEFAULT_VIOLATION_TYPES,
  DEFAULT_ACHIEVEMENT_CRITERIA,
} = require('./config');

let dbInstance = null;

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const sub of ['news', 'violations', 'teachers', 'docs', 'admissions', 'avatars']) {
    fs.mkdirSync(path.join(UPLOADS_DIR, sub), { recursive: true });
  }
}

function getDb() {
  if (dbInstance) return dbInstance;
  ensureDirs();
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  initSchema(db);
  runMigrations(db);
  seedDefaults(db);
  dbInstance = db;
  return db;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS school_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      grade INTEGER NOT NULL CHECK(grade IN (10, 11, 12)),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      roles TEXT NOT NULL DEFAULT '["hoc_sinh"]',
      class_name TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      subjects TEXT NOT NULL DEFAULT '[]',
      is_guest INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT DEFAULT '',
      study_team TEXT DEFAULT '',
      clubs TEXT NOT NULL DEFAULT '[]',
      profile_achievements TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_users_uuid ON users(uuid);
    CREATE INDEX IF NOT EXISTS idx_users_class ON users(class_name);

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS news_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Thông báo',
      content TEXT NOT NULL,
      images TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      author_id INTEGER,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS admission_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'Thông báo tuyển sinh',
      summary TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      highlight_value TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      external_link TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      author_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS admission_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admission_year TEXT NOT NULL DEFAULT '2026',
      class_name TEXT NOT NULL,
      student_name TEXT NOT NULL,
      exam_code TEXT DEFAULT '',
      total_score REAL NOT NULL,
      score_details TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_adm_res_lookup ON admission_results(admission_year, class_name);

    CREATE TABLE IF NOT EXISTS teacher_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      position TEXT DEFAULT 'Giáo viên bộ môn',
      qualification TEXT DEFAULT '',
      homeroom_class TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      achievements TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      email TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS violation_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 2,
      category TEXT NOT NULL DEFAULT 'Nề nếp',
      description TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS timetable_slots (
      period INTEGER PRIMARY KEY CHECK(period BETWEEN 1 AND 10),
      session TEXT NOT NULL CHECK(session IN ('sang', 'chieu')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL DEFAULT '',
      label TEXT NOT NULL DEFAULT '',
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_cells (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope TEXT NOT NULL CHECK(scope IN ('class', 'teacher')),
      target_key TEXT NOT NULL,
      day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 2 AND 8),
      period INTEGER NOT NULL CHECK(period BETWEEN 1 AND 10),
      subject TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      room TEXT NOT NULL DEFAULT '',
      teacher_user_id INTEGER,
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(scope, target_key, day_of_week, period),
      FOREIGN KEY (teacher_user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_timetable_lookup ON timetable_cells(scope, target_key);

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      grade TEXT NOT NULL DEFAULT 'Chung',
      audience TEXT NOT NULL DEFAULT 'hoc_sinh' CHECK(audience IN ('giao_vien', 'hoc_sinh')),
      description TEXT DEFAULT '',
      external_url TEXT DEFAULT '',
      file_path TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      author_id INTEGER,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_documents_subject ON documents(subject);

    CREATE TABLE IF NOT EXISTS document_likes (
      document_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (document_id, user_id),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_roles TEXT NOT NULL DEFAULT '[]',
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_doc_comments_doc ON document_comments(document_id);

    CREATE TABLE IF NOT EXISTS student_academic_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      grade_year INTEGER NOT NULL CHECK(grade_year IN (10, 11, 12)),
      school_year_label TEXT DEFAULT '',
      midterm_1 REAL,
      final_1 REAL,
      midterm_2 REAL,
      final_2 REAL,
      conduct_1 TEXT DEFAULT '',
      conduct_2 TEXT DEFAULT '',
      conduct_year TEXT DEFAULT '',
      achievements_note TEXT DEFAULT '',
      updated_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, grade_year),
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS violations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      violation_date TEXT NOT NULL,
      class_name TEXT DEFAULT '',
      student_id INTEGER,
      student_uuid TEXT DEFAULT '',
      student_name TEXT DEFAULT '',
      violation_type_id INTEGER,
      violation_type_name TEXT NOT NULL,
      points_deducted INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      image_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'cho_nhan' CHECK(status IN ('cho_nhan', 'cho_duyet', 'da_duyet', 'tu_choi')),
      reported_by INTEGER,
      reported_by_name TEXT NOT NULL,
      claimed_by INTEGER,
      claimed_by_name TEXT DEFAULT '',
      claimed_at TEXT DEFAULT '',
      reviewed_by INTEGER,
      reviewed_by_name TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT '',
      review_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (violation_type_id) REFERENCES violation_types(id) ON DELETE SET NULL,
      FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (claimed_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_violations_status ON violations(status);
    CREATE INDEX IF NOT EXISTS idx_violations_class ON violations(class_name);
    CREATE INDEX IF NOT EXISTS idx_violations_date ON violations(violation_date);

    CREATE TABLE IF NOT EXISTS violation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      violation_id INTEGER NOT NULL,
      actor_id INTEGER,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      old_status TEXT DEFAULT '',
      new_status TEXT DEFAULT '',
      old_points INTEGER,
      new_points INTEGER,
      old_type_name TEXT DEFAULT '',
      new_type_name TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (violation_id) REFERENCES violations(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vhist_vid ON violation_history(violation_id);

    CREATE TABLE IF NOT EXISTS duty_weeks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      effective_date TEXT NOT NULL UNIQUE,
      label TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS duty_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      week_id INTEGER NOT NULL,
      target_class TEXT NOT NULL,
      sao_do_user_id INTEGER NOT NULL,
      assigned_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(week_id, target_class, sao_do_user_id),
      FOREIGN KEY (week_id) REFERENCES duty_weeks(id) ON DELETE CASCADE,
      FOREIGN KEY (sao_do_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_duty_week ON duty_assignments(week_id);

    CREATE TABLE IF NOT EXISTS achievement_criteria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'lượt',
      weight REAL NOT NULL DEFAULT 1,
      value_mode TEXT NOT NULL DEFAULT 'count' CHECK(value_mode IN ('count', 'score')),
      description TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS student_achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      student_uuid TEXT NOT NULL,
      student_name TEXT NOT NULL,
      class_name TEXT NOT NULL,
      criteria_id INTEGER NOT NULL,
      criteria_name TEXT NOT NULL,
      subject TEXT DEFAULT '',
      value REAL NOT NULL,
      weight REAL NOT NULL,
      earned_points REAL NOT NULL,
      recorded_date TEXT NOT NULL,
      note TEXT DEFAULT '',
      recorded_by INTEGER,
      recorded_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (criteria_id) REFERENCES achievement_criteria(id) ON DELETE RESTRICT,
      FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sa_student ON student_achievements(student_id);
    CREATE INDEX IF NOT EXISTS idx_sa_date ON student_achievements(recorded_date);
    CREATE INDEX IF NOT EXISTS idx_sa_class ON student_achievements(class_name);
    CREATE INDEX IF NOT EXISTS idx_sa_criteria ON student_achievements(criteria_id);
  `);
}

function runMigrations(db) {
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!userCols.has('is_guest')) db.exec('ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0;');
  if (!userCols.has('avatar_url')) db.exec("ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT '';");
  if (!userCols.has('study_team')) db.exec("ALTER TABLE users ADD COLUMN study_team TEXT DEFAULT '';");
  if (!userCols.has('clubs')) db.exec("ALTER TABLE users ADD COLUMN clubs TEXT NOT NULL DEFAULT '[]';");
  if (!userCols.has('profile_achievements')) db.exec("ALTER TABLE users ADD COLUMN profile_achievements TEXT DEFAULT '';");
  if (!userCols.has('subjects')) {
    db.exec("ALTER TABLE users ADD COLUMN subjects TEXT NOT NULL DEFAULT '[]';");
  }

  // Backfill users.subjects from legacy single users.subject column when empty
  const legacyTeachers = db
    .prepare("SELECT id, subject, subjects FROM users WHERE subject != '' AND (subjects = '[]' OR subjects = '')")
    .all();
  if (legacyTeachers.length > 0) {
    const upd = db.prepare('UPDATE users SET subjects = ? WHERE id = ?');
    for (const u of legacyTeachers) {
      const list = String(u.subject)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (list.length > 0) upd.run(JSON.stringify(Array.from(new Set(list))), u.id);
    }
  }

  const docCols = new Set(db.prepare('PRAGMA table_info(documents)').all().map((c) => c.name));
  if (!docCols.has('audience')) {
    db.exec("ALTER TABLE documents ADD COLUMN audience TEXT NOT NULL DEFAULT 'hoc_sinh';");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_documents_audience ON documents(audience);');

  const ttCols = new Set(db.prepare('PRAGMA table_info(timetable_cells)').all().map((c) => c.name));
  if (!ttCols.has('teacher_user_id')) {
    db.exec('ALTER TABLE timetable_cells ADD COLUMN teacher_user_id INTEGER;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_tt_teacher_slot ON timetable_cells(scope, teacher_user_id, day_of_week, period);');
}

function seedDefaults(db) {
  const clsCount = db.prepare('SELECT COUNT(*) AS c FROM school_classes').get().c;
  if (clsCount === 0) {
    const stmt = db.prepare('INSERT INTO school_classes (name, grade, sort_order) VALUES (?, ?, ?)');
    for (const grade of [10, 11, 12]) {
      const list = CLASSES_BY_GRADE[grade] || [];
      list.forEach((name, idx) => stmt.run(name, grade, idx + 1));
    }
  }

  const vtCount = db.prepare('SELECT COUNT(*) AS c FROM violation_types').get().c;
  if (vtCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO violation_types (code, name, points, category, description)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const vt of DEFAULT_VIOLATION_TYPES) {
      stmt.run(vt.code, vt.name, vt.points, vt.category, vt.description);
    }
  }

  const slotCount = db.prepare('SELECT COUNT(*) AS c FROM timetable_slots').get().c;
  if (slotCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO timetable_slots (period, session, start_time, end_time, label)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const s of DEFAULT_TIMETABLE_SLOTS) {
      stmt.run(s.period, s.session, s.start_time, s.end_time, s.label);
    }
  }

  const critCount = db.prepare('SELECT COUNT(*) AS c FROM achievement_criteria').get().c;
  if (critCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO achievement_criteria (code, name, unit, weight, value_mode, description, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of DEFAULT_ACHIEVEMENT_CRITERIA) {
      stmt.run(c.code, c.name, c.unit, c.weight, c.value_mode, c.description, c.sort_order);
    }
  }

  const admCount = db.prepare('SELECT COUNT(*) AS c FROM admission_items').get().c;
  if (admCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO admission_items (title, section, summary, content, highlight_value, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      'Tuyển sinh lớp 10 năm học mới',
      'Thông tin chung',
      'Thông tin chỉ tiêu, tổ hợp môn và hồ sơ đăng ký dự tuyển vào trường THPT CNHB.',
      'Nhà trường tổ chức tuyển sinh lớp 10 với các lớp định hướng chuyên sâu (Toán Lý, Toán Hoá, Toán Tin) và các lớp tổ hợp C, D. Thí sinh đăng ký trực tuyến hoặc nộp hồ sơ trực tiếp tại Văn phòng nhà trường trong giờ hành chính. Quản trị viên có thể chỉnh sửa trực tiếp nội dung này bằng tài khoản Admin hoặc Mod.',
      '10 lớp khối 10',
      1
    );
    stmt.run(
      'Mốc thời gian dự kiến',
      'Lịch tuyển sinh',
      'Các mốc nộp hồ sơ, thi tuyển và công bố điểm chuẩn.',
      '- Phát hành và tiếp nhận hồ sơ: Tháng 5 hàng năm.\n- Kỳ thi tuyển sinh lớp 10: Đầu tháng 6.\n- Công bố kết quả & nhập học: Cuối tháng 6.\nVui lòng theo dõi Bảng tin để cập nhật thông báo chính thức mới nhất từ Hội đồng tuyển sinh.',
      'Tháng 5 – 6',
      2
    );
  }
}

function getClassesData(db) {
  const rows = db.prepare('SELECT id, name, grade, sort_order, created_at FROM school_classes ORDER BY grade ASC, sort_order ASC, id ASC').all();
  const classesByGrade = { 10: [], 11: [], 12: [] };
  const allClasses = [];
  const classSet = new Set();
  const gradeMap = new Map();
  for (const r of rows) {
    if (!classesByGrade[r.grade]) classesByGrade[r.grade] = [];
    classesByGrade[r.grade].push(r.name);
    allClasses.push(r.name);
    classSet.add(r.name);
    gradeMap.set(r.name, r.grade);
  }
  return { classes: rows, classesByGrade, allClasses, classSet, gradeMap };
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = {
  getDb,
  getClassesData,
  closeDb,
  ensureDirs,
};
