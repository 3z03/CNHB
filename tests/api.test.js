'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnhb-portal-test-'));
process.env.DATA_DIR = tmpDataDir;

const { createServer } = require('../server');
const { closeDb } = require('../src/db');

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }

  async req(method, urlPath, body) {
    const headers = { 'X-Requested-With': 'fetch' };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers,
      body: payload,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.endsWith('=')) this.cookie = '';
      else this.cookie = pair;
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
}

async function runTests() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Running 20-suite E2E API & RBAC test suite against ${baseUrl}...`);

  const anon = new TestClient(baseUrl);
  const autoGuest = new TestClient(baseUrl);
  const admin = new TestClient(baseUrl);
  const mod = new TestClient(baseUrl);
  const qtv = new TestClient(baseUrl);
  const gvToan = new TestClient(baseUrl);
  const gvVan = new TestClient(baseUrl);
  const biThu10TL1 = new TestClient(baseUrl);
  const biThu11A1 = new TestClient(baseUrl);
  const saoDo = new TestClient(baseUrl);
  const saoDo2 = new TestClient(baseUrl);
  const hocSinh10TL1 = new TestClient(baseUrl);
  const hocSinh11A1 = new TestClient(baseUrl);

  try {
    // 1. Initial setup state + role groups without Nhóm 1 / Nhóm 2
    let r = await anon.req('GET', '/api/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.data.needsSetup, true);
    assert.equal(r.data.allClasses.length, 31, 'Seeded with 31 default classes');
    assert.equal(r.data.autoCreatedGuest, false);
    for (const roleItem of r.data.roles) {
      assert.ok(!/Nhóm\s*[12]/i.test(roleItem.group), `Role group must not contain Nhóm 1/2: ${roleItem.group}`);
      assert.ok(!/Nhóm\s*[12]/i.test(roleItem.label), `Role label must not contain Nhóm 1/2: ${roleItem.label}`);
    }

    // 2. Unauthenticated blocked on protected endpoints (401)
    for (const ep of [
      '/api/timetable/class',
      '/api/timetable/slots',
      '/api/documents',
      '/api/violations',
      '/api/rankings',
      '/api/duty/schedule',
      '/api/accounts',
    ]) {
      assert.equal((await anon.req('GET', ep)).status, 401, `Unauthenticated must get 401 on ${ep}`);
    }

    // 3. SPA routes return 200 HTML shell (including /post/:id; removed routes return 404)
    for (const spaRoute of [
      '/thong-tin',
      '/tuyen-sinh',
      '/giao-vien',
      '/noi-quy',
      '/dang-nhap',
      '/thoi-khoa-bieu',
      '/xep-hang',
      '/phan-cong-truc-tuan',
      '/post/1',
    ]) {
      const sr = await anon.req('GET', spaRoute);
      assert.equal(sr.status, 200, `SPA route ${spaRoute} should return 200`);
      assert.ok(String(sr.data).includes('<div id="app-shell">'));
    }
    for (const removedSpa of ['/xep-hang-hoc-sinh', '/tra-cuu-hoc-sinh']) {
      assert.equal((await anon.req('GET', removedSpa)).status, 404, `Removed SPA route ${removedSpa} should return 404`);
    }

    // 4. First-run Admin Setup
    r = await admin.req('POST', '/api/auth/setup', {
      username: 'admin',
      full_name: 'Quản trị viên CNHB',
      password: 'adminpassword',
    });
    assert.equal(r.status, 201);
    const adminUser = r.data.user;
    assert.equal((await anon.req('POST', '/api/auth/setup', { username: 'admin2', full_name: 'Fake', password: 'password123' })).status, 409);

    // 5. Auto-create Guest ('khach') on first visit + strict guest isolation
    r = await autoGuest.req('GET', '/api/bootstrap');
    assert.equal(r.status, 200);
    assert.equal(r.data.autoCreatedGuest, true);
    assert.deepEqual(r.data.user.roles, ['khach']);

    assert.equal((await autoGuest.req('GET', '/api/news')).status, 200);
    assert.equal((await autoGuest.req('GET', '/api/admissions')).status, 200);
    assert.equal((await autoGuest.req('GET', '/api/admissions/results')).status, 404, 'Removed admissions results API must return 404');
    assert.equal((await autoGuest.req('GET', '/api/timetable/class?class_name=10%20To%C3%A1n%20L%C3%BD%201')).status, 200);
    assert.equal((await autoGuest.req('GET', '/api/timetable/slots')).status, 200);

    for (const blockedEp of [
      '/api/timetable/teachers',
      '/api/documents',
      '/api/violations',
      '/api/rankings',
      '/api/duty/schedule',
      '/api/accounts',
    ]) {
      assert.equal((await autoGuest.req('GET', blockedEp)).status, 403, `Guest must get 403 on ${blockedEp}`);
    }

    // 6. Create test accounts for all roles
    assert.equal(
      (await admin.req('POST', '/api/accounts', { username: 'gv_nosub', full_name: 'GV No Sub', password: 'password1', roles: ['giao_vien'] })).status,
      400
    );

    const mkUser = async (payload) => {
      const res = await admin.req('POST', '/api/accounts', payload);
      assert.equal(res.status, 201, `Create ${payload.username} failed: ${JSON.stringify(res.data)}`);
      return res.data.user;
    };

    const uMod = await mkUser({ username: 'mod1', full_name: 'Điều hành 1', password: 'password1', roles: ['mod'] });
    const uQtv = await mkUser({ username: 'qtv1', full_name: 'QTV Đoàn trường', password: 'password1', roles: ['qtv_doan'] });
    // Multi-subject teacher: teaches BOTH Toán học and Tin học!
    const uGvToan = await mkUser({ username: 'gv_toan', full_name: 'Thầy Nguyễn Toán', password: 'password1', roles: ['giao_vien'], subjects: ['Toán học', 'Tin học'] });
    assert.deepEqual(uGvToan.subjects, ['Toán học', 'Tin học']);
    const uGvVan = await mkUser({ username: 'gv_van', full_name: 'Cô Trần Văn', password: 'password1', roles: ['giao_vien'], subject: 'Ngữ văn' });
    const uBiThu1 = await mkUser({ username: 'bithu_10tl1', full_name: 'Bí thư 10TL1', password: 'password1', roles: ['bi_thu', 'hoc_sinh'], class_name: '10 Toán Lý 1' });
    const uBiThu2 = await mkUser({ username: 'bithu_11a1', full_name: 'Bí thư 11A1', password: 'password1', roles: ['bi_thu', 'hoc_sinh'], class_name: '11A1' });
    const uSaoDo = await mkUser({ username: 'saodo1', full_name: 'Sao đỏ 11C1', password: 'password1', roles: ['sao_do', 'hoc_sinh'], class_name: '11C1' });
    const uSaoDo2 = await mkUser({ username: 'saodo2', full_name: 'Sao đỏ 11C2', password: 'password1', roles: ['sao_do', 'hoc_sinh'], class_name: '11C2' });
    const uHs1 = await mkUser({ username: 'hs_10tl1', full_name: 'Nguyễn Minh An', password: 'password1', roles: ['hoc_sinh'], class_name: '10 Toán Lý 1' });
    const uHs2 = await mkUser({ username: 'hs_11a1', full_name: 'Trần Gia Bảo', password: 'password1', roles: ['hoc_sinh'], class_name: '11A1' });

    for (const [client, username] of [
      [mod, 'mod1'],
      [qtv, 'qtv1'],
      [gvToan, 'gv_toan'],
      [gvVan, 'gv_van'],
      [biThu10TL1, 'bithu_10tl1'],
      [biThu11A1, 'bithu_11a1'],
      [saoDo, 'saodo1'],
      [saoDo2, 'saodo2'],
      [hocSinh10TL1, 'hs_10tl1'],
      [hocSinh11A1, 'hs_11a1'],
    ]) {
      assert.equal((await client.req('POST', '/api/auth/login', { username, password: 'password1' })).status, 200);
    }

    // 7. Admin/Mod role hierarchy + QTV Đoàn trường granting sao_do & bi_thu ONLY!
    assert.equal((await mod.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs1.uuid, role: 'mod', action: 'add' })).status, 403);
    assert.equal((await admin.req('POST', '/api/accounts/role-by-uuid', { uuid: adminUser.uuid, role: 'admin', action: 'remove' })).status, 400);

    // QTV Đoàn CAN add/remove sao_do and bi_thu
    r = await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'sao_do', action: 'add' });
    assert.equal(r.status, 200);
    assert.ok(r.data.user.roles.includes('sao_do'));
    r = await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'bi_thu', action: 'add' });
    assert.equal(r.status, 200);
    assert.ok(r.data.user.roles.includes('bi_thu'));
    // QTV Đoàn CANNOT grant giao_vien, mod, admin, qtv_doan or touch mod account
    assert.equal((await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'giao_vien', action: 'add' })).status, 403);
    assert.equal((await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'mod', action: 'add' })).status, 403);
    assert.equal((await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uMod.uuid, role: 'sao_do', action: 'add' })).status, 403);
    // Clean up uHs2 back to pure hoc_sinh
    await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'sao_do', action: 'remove' });
    await qtv.req('POST', '/api/accounts/role-by-uuid', { uuid: uHs2.uuid, role: 'bi_thu', action: 'remove' });

    // 8. News max 3 images + Single post detail endpoint (/api/news/:id)
    const postRes = await mod.req('POST', '/api/news', {
      title: 'Khai giảng',
      content: 'Thông báo tập trung sáng thứ 2.',
      images: [TINY_PNG_DATA_URL, TINY_PNG_DATA_URL, TINY_PNG_DATA_URL],
    });
    assert.equal(postRes.status, 201);
    const createdPostId = postRes.data.post.id;
    const postDet = await autoGuest.req('GET', `/api/news/${createdPostId}`);
    assert.equal(postDet.status, 200);
    assert.equal(postDet.data.post.id, createdPostId);
    assert.equal(postDet.data.post.title, 'Khai giảng');
    assert.equal((await autoGuest.req('GET', '/api/news/999999')).status, 404);
    assert.equal(
      (await mod.req('POST', '/api/news', {
        title: '4 ảnh',
        content: 'Quá giới hạn',
        images: [TINY_PNG_DATA_URL, TINY_PNG_DATA_URL, TINY_PNG_DATA_URL, TINY_PNG_DATA_URL],
      })).status,
      400
    );

    // 9. Editable Timetable Slots + Registered Teacher Enforcement + NO Double-Booking + Free-Text Subject
    assert.equal((await hocSinh10TL1.req('PUT', '/api/timetable/slots', { slots: [{ period: 1, start_time: '07:00' }] })).status, 403);
    r = await mod.req('PUT', '/api/timetable/slots', { slots: [{ period: 1, start_time: '07:00', end_time: '07:45', label: 'Mùa hè' }] });
    assert.equal(r.status, 200);
    assert.equal(r.data.slots.find((s) => s.period === 1).start_time, '07:00');
    assert.equal((await hocSinh10TL1.req('GET', '/api/timetable/teachers')).status, 403);
    assert.equal((await gvToan.req('GET', '/api/timetable/teachers')).status, 200);

    // Must require registered teacher account (reject missing or non-teacher student account!)
    assert.equal((await mod.req('PUT', '/api/timetable/class', { class_name: '10 Toán Lý 1', day_of_week: 2, period: 1, subject: 'Toán chuyên đề' })).status, 400);
    assert.equal((await mod.req('PUT', '/api/timetable/class', { class_name: '10 Toán Lý 1', day_of_week: 2, period: 1, subject: 'Toán chuyên đề', teacher_user_id: uHs1.id })).status, 400);

    // Free-text subject + registered teacher succeeds!
    assert.equal(
      (await mod.req('PUT', '/api/timetable/class', { class_name: '10 Toán Lý 1', day_of_week: 2, period: 1, subject: 'Ôn thi HSG Toán tự điền', teacher_user_id: uGvToan.id, room: 'P.101' })).status,
      200
    );

    // DOUBLE-BOOKING CHECK: Same teacher CANNOT be scheduled in another class at the same (day=2, period=1)!
    assert.equal(
      (await mod.req('PUT', '/api/timetable/class', { class_name: '11A1', day_of_week: 2, period: 1, subject: 'Tin học', teacher_user_id: uGvToan.id })).status,
      409,
      'Must block double-booking the same teacher in two classes during the same period'
    );

    // Same teacher at a DIFFERENT period (day=2, period=2) succeeds and syncs to Teacher Timetable!
    assert.equal(
      (await mod.req('PUT', '/api/timetable/class', { class_name: '11A1', day_of_week: 2, period: 2, subject: 'Tin học ứng dụng', teacher_user_id: uGvToan.id })).status,
      200
    );
    const gvTt = await gvToan.req('GET', `/api/timetable/teacher?teacher_id=${uGvToan.id}`);
    assert.equal(gvTt.status, 200);
    assert.equal(gvTt.data.cells.length, 2, 'Teacher timetable must auto-sync both scheduled classes');

    // 10. Violations workflow + STRICT REPORTER PRIVACY (ONLY QTV Đoàn sees Sao đỏ reporter!) + Bí thư isolation
    const rulesRes = await admin.req('GET', '/api/rules');
    const ruleLate = rulesRes.data.rules.find((x) => x.code === 'DI_MUON');
    const rulePhone = rulesRes.data.rules.find((x) => x.code === 'DIEN_THOAI');

    r = await saoDo.req('POST', '/api/violations', {
      violation_type_id: ruleLate.id,
      class_name: '10 Toán Lý 1',
      description: 'Đi muộn 10 phút',
      image_data: TINY_PNG_DATA_URL,
    });
    assert.equal(r.status, 201);
    const violationId = r.data.violation.id;
    assert.equal((await autoGuest.req('GET', r.data.violation.image_url)).status, 403);

    // Reporter privacy check: ONLY QTV Đoàn sees 'Sao đỏ 11C1'; other sao đỏ (saoDo2), bí thư, học sinh, GV, mod, admin do NOT!
    const qtvList = await qtv.req('GET', '/api/violations');
    assert.equal(qtvList.data.items[0].reported_by, uSaoDo.id);
    assert.equal(qtvList.data.items[0].reported_by_name, 'Sao đỏ 11C1');
    const qtvDet = await qtv.req('GET', `/api/violations/${violationId}`);
    assert.equal(qtvDet.data.history[0].actor_name, 'Sao đỏ 11C1');

    for (const [label, client] of [
      ['other sao_do', saoDo2],
      ['bi_thu', biThu10TL1],
      ['hoc_sinh', hocSinh10TL1],
      ['giao_vien', gvToan],
      ['mod', mod],
      ['admin without qtv_doan', admin],
    ]) {
      const vl = await client.req('GET', '/api/violations');
      assert.equal(vl.data.items[0].reported_by, null, `${label} must NOT receive reported_by ID`);
      assert.ok(!vl.data.items[0].reported_by_name.includes('Sao đỏ 11C1'), `${label} must NOT see reporter name`);
      const vd = await client.req('GET', `/api/violations/${violationId}`);
      assert.equal(vd.data.violation.reported_by, null);
      assert.ok(!vd.data.history[0].actor_name.includes('Sao đỏ 11C1'), `${label} must NOT see reporter in history`);
    }
    // Search side-channel check: saoDo2 searching by reporter name gets 0 results; qtv gets 1 result!
    assert.equal((await saoDo2.req('GET', '/api/violations?search=Sao%20%C4%91%E1%BB%8F%2011C1')).data.items.length, 0);
    assert.equal((await qtv.req('GET', '/api/violations?search=Sao%20%C4%91%E1%BB%8F%2011C1')).data.items.length, 1);

    assert.equal((await biThu11A1.req('POST', `/api/violations/${violationId}/claim`, { student_uuid: uHs1.uuid })).status, 403);
    assert.equal((await biThu10TL1.req('POST', `/api/violations/${violationId}/claim`, { student_uuid: uHs1.uuid })).status, 200);
    assert.equal((await qtv.req('POST', `/api/violations/${violationId}/review`, { status: 'da_duyet' })).status, 200);
    r = await qtv.req('POST', `/api/violations/${violationId}/review`, { status: 'da_duyet', violation_type_id: rulePhone.id, points_deducted: rulePhone.points });
    assert.equal(r.data.history.length, 4);
    const rk = await hocSinh10TL1.req('GET', '/api/rankings?period=all');
    assert.equal(rk.data.rankings.find((x) => x.class_name === '10 Toán Lý 1').score, 97);

    // 11. Removed endpoints (student rankings, student profiles, admission results) return 404
    for (const removedApi of [
      '/api/student-rankings',
      '/api/achievement-criteria',
      '/api/students',
      `/api/students/${uHs1.id}/profile`,
      '/api/admissions/results',
    ]) {
      assert.equal((await admin.req('GET', removedApi)).status, 404, `Removed endpoint ${removedApi} must return 404`);
    }

    // 12. Duty Roster
    r = await qtv.req('POST', '/api/duty/weeks', { effective_date: '2026-12-07' });
    assert.equal((await qtv.req('POST', '/api/duty/assignments', { week_id: r.data.week.id, target_class: '10 Toán Lý 1', sao_do_user_id: uSaoDo.id })).status, 201);

    // 13. Split Documents:
    // - Students CAN view hoc_sinh docs, BLOCKED (403) on giao_vien docs
    // - Teachers CAN view BOTH giao_vien docs AND hoc_sinh docs
    // - Teachers of one subject (gvVan) CAN view/download/like/comment docs of teachers of other subjects (gvToan)
    // - Strict author-only edit & subject-bound upload remain enforced!
    assert.equal((await admin.req('POST', '/api/documents', { title: 'Admin Doc', subject: 'Toán học', audience: 'hoc_sinh', external_url: 'https://example.com' })).status, 403);
    assert.equal((await hocSinh10TL1.req('POST', '/api/documents', { title: 'HS Doc', subject: 'Toán học', audience: 'hoc_sinh', external_url: 'https://example.com' })).status, 403);
    assert.equal((await gvToan.req('POST', '/api/documents', { title: 'Wrong', subject: 'Ngữ văn', audience: 'hoc_sinh', external_url: 'https://example.com' })).status, 403);

    const tDocRes = await gvToan.req('POST', '/api/documents', {
      title: 'Giáo án Toán 10 nội bộ GV',
      subject: 'Toán học',
      audience: 'giao_vien',
      file_name: 'giao-an.txt',
      file_data: 'data:text/plain;base64,' + Buffer.from('Giao an mat GV').toString('base64'),
    });
    assert.equal(tDocRes.status, 201);
    const teacherDocId = tDocRes.data.document.id;

    const tinDocRes = await gvToan.req('POST', '/api/documents', {
      title: 'Bài tập lập trình Python 10',
      subject: 'Tin học',
      audience: 'hoc_sinh',
      external_url: 'https://example.com/tin10',
    });
    assert.equal(tinDocRes.status, 201, 'Multi-subject teacher can upload to their 2nd assigned subject');

    const sDocRes = await gvToan.req('POST', '/api/documents', {
      title: 'Đề cương Toán 10 cho học sinh',
      subject: 'Toán học',
      audience: 'hoc_sinh',
      file_name: 'de-cuong-hs.txt',
      file_data: 'data:text/plain;base64,' + Buffer.from('De cuong HS').toString('base64'),
    });
    assert.equal(sDocRes.status, 201);
    const studentDocId = sDocRes.data.document.id;

    // Student CAN see/download/like/comment 'hoc_sinh' doc, BLOCKED (403) on 'giao_vien' doc!
    assert.equal((await hocSinh10TL1.req('GET', '/api/documents?audience=giao_vien')).status, 403, 'Student must NOT see teacher documents');
    assert.equal((await hocSinh10TL1.req('GET', `/api/documents/${teacherDocId}/download`)).status, 403);
    assert.equal((await hocSinh10TL1.req('POST', `/api/documents/${teacherDocId}/like`, {})).status, 403);
    assert.equal((await hocSinh10TL1.req('POST', `/api/documents/${teacherDocId}/comments`, { content: 'Spy' })).status, 403);

    const hsDocs = await hocSinh10TL1.req('GET', '/api/documents?audience=hoc_sinh');
    assert.equal(hsDocs.status, 200);
    assert.equal(hsDocs.data.documents.length, 2);
    assert.ok(hsDocs.data.documents.some((d) => d.id === studentDocId));
    assert.equal((await hocSinh10TL1.req('GET', `/api/documents/${studentDocId}/download`)).data, 'De cuong HS');

    // Cross-subject & Student-doc access for Teachers:
    // gvVan (Ngữ văn) CAN see & download gvToan's (Toán học) docs in BOTH 'giao_vien' and 'hoc_sinh'!
    const gvDocs = await gvVan.req('GET', '/api/documents?audience=giao_vien');
    assert.equal(gvDocs.status, 200);
    assert.equal(gvDocs.data.documents.length, 1);
    assert.equal((await gvVan.req('GET', `/api/documents/${teacherDocId}/download`)).data, 'Giao an mat GV');

    const gvViewingHsDocs = await gvVan.req('GET', '/api/documents?audience=hoc_sinh');
    assert.equal(gvViewingHsDocs.status, 200, 'Teacher CAN browse student documents');
    assert.equal(gvViewingHsDocs.data.documents.length, 2, 'Teacher sees student docs from other subjects');
    assert.equal((await gvVan.req('GET', `/api/documents/${studentDocId}/download`)).data, 'De cuong HS');
    assert.equal((await gvVan.req('POST', `/api/documents/${studentDocId}/like`, {})).status, 200);
    assert.equal((await gvVan.req('POST', `/api/documents/${studentDocId}/comments`, { content: 'Hay quá thầy ơi' })).status, 201);

    // Author (gvToan) CAN view their own uploaded docs via ?mine=1 across both sections
    const myDocs = await gvToan.req('GET', '/api/documents?mine=1');
    assert.equal(myDocs.status, 200);
    assert.equal(myDocs.data.documents.length, 3);

    // LIKES & COMMENTS on documents
    let lk = await hocSinh10TL1.req('POST', `/api/documents/${studentDocId}/like`, {});
    assert.equal(lk.status, 200);
    assert.equal(lk.data.liked, true);
    assert.equal(lk.data.like_count, 2);
    lk = await hocSinh10TL1.req('POST', `/api/documents/${studentDocId}/like`, {});
    assert.equal(lk.data.liked, false);
    assert.equal(lk.data.like_count, 1);

    const cmt = await hocSinh10TL1.req('POST', `/api/documents/${studentDocId}/comments`, { content: 'Tài liệu rất dễ hiểu ạ!' });
    assert.equal(cmt.status, 201);
    assert.equal(cmt.data.comment_count, 2);
    const cmtList = await hocSinh10TL1.req('GET', `/api/documents/${studentDocId}/comments`);
    assert.equal(cmtList.data.comments.length, 2);

    // STRICT AUTHOR-ONLY EDIT: author CAN edit, other teacher / mod / admin CANNOT edit!
    assert.equal((await gvVan.req('PUT', `/api/documents/${teacherDocId}`, { title: 'Sửa trộm' })).status, 403, 'Other teacher cannot edit author doc');
    assert.equal((await mod.req('PUT', `/api/documents/${teacherDocId}`, { title: 'Mod sửa' })).status, 403, 'Mod cannot edit another author doc');
    assert.equal((await admin.req('PUT', `/api/documents/${teacherDocId}`, { title: 'Admin sửa' })).status, 403, 'Admin cannot edit another author doc');

    const editOwn = await gvToan.req('PUT', `/api/documents/${teacherDocId}`, { title: 'Giáo án Toán 10 (Đã cập nhật)' });
    assert.equal(editOwn.status, 200);
    assert.equal(editOwn.data.document.title, 'Giáo án Toán 10 (Đã cập nhật)');
    // Author still cannot change subject!
    assert.equal((await gvToan.req('PUT', `/api/documents/${teacherDocId}`, { subject: 'Vật lý' })).status, 403);

    // 16. NEW SUITE: Admin-Only Dynamic Class Creation & Deletion!
    assert.equal((await mod.req('POST', '/api/classes', { name: '10 Chuyên Anh', grade: 10 })).status, 403, 'Only Admin can add classes');
    assert.equal((await gvToan.req('POST', '/api/classes', { name: '10 Chuyên Anh', grade: 10 })).status, 403);

    const addCls = await admin.req('POST', '/api/classes', { name: '10 Chuyên Anh', grade: 10 });
    assert.equal(addCls.status, 201);
    const newClassId = addCls.data.classItem.id;
    assert.equal(addCls.data.allClasses.length, 32);
    assert.ok(addCls.data.allClasses.includes('10 Chuyên Anh'));

    // New class immediately works in Timetable with a registered teacher!
    assert.equal((await mod.req('PUT', '/api/timetable/class', { class_name: '10 Chuyên Anh', day_of_week: 2, period: 3, subject: 'Tiếng Anh tăng cường', teacher_user_id: uGvVan.id })).status, 200);

    // Mod cannot delete class (403); Admin CAN delete class (200)!
    assert.equal((await mod.req('DELETE', `/api/classes/${newClassId}`)).status, 403);
    const delCls = await admin.req('DELETE', `/api/classes/${newClassId}`);
    assert.equal(delCls.status, 200);
    assert.equal(delCls.data.allClasses.length, 31);
    assert.ok(!delCls.data.allClasses.includes('10 Chuyên Anh'));

    // 17. Guest upgrade on login
    const upg = await autoGuest.req('POST', '/api/auth/login', { username: 'hs_10tl1', password: 'password1' });
    assert.equal(upg.status, 200);
    assert.equal(upg.data.capabilities.isGuest, false);

    // 18. Password reset hierarchy
    assert.equal((await qtv.req('POST', `/api/accounts/${uHs1.id}/reset-password`, { new_password: 'newpass123' })).status, 200);
    assert.equal((await qtv.req('POST', `/api/accounts/${uGvToan.id}/reset-password`, { new_password: 'newpass123' })).status, 403);
    assert.equal((await gvToan.req('POST', `/api/accounts/${uQtv.id}/reset-password`, { new_password: 'newpass456' })).status, 200);
    assert.equal((await gvToan.req('POST', `/api/accounts/${uMod.id}/reset-password`, { new_password: 'newpass456' })).status, 403);

    // 19. Self password change
    const hsRelogin = new TestClient(baseUrl);
    assert.equal((await hsRelogin.req('POST', '/api/auth/login', { username: 'hs_10tl1', password: 'newpass123' })).status, 200);
    assert.equal((await hsRelogin.req('POST', '/api/auth/change-password', { current_password: 'newpass123', new_password: 'selfpass789' })).status, 200);

    // 20. Brute-force lockout after 10 wrong attempts
    const brute = new TestClient(baseUrl);
    for (let i = 1; i <= 9; i++) {
      assert.equal((await brute.req('POST', '/api/auth/login', { username: 'hs_11a1', password: 'wrongpassword' })).status, 401);
    }
    assert.equal((await brute.req('POST', '/api/auth/login', { username: 'hs_11a1', password: 'wrongpassword' })).status, 429);
    assert.equal((await brute.req('POST', '/api/auth/login', { username: 'hs_11a1', password: 'password1' })).status, 429);

    console.log('ALL 20 END-TO-END API, RBAC, ADMISSIONS, PROFILES, SPLIT DOCS & DYNAMIC CLASSES TESTS PASSED!');
  } finally {
    server.close();
    closeDb();
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
