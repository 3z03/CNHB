'use strict';

// =========================================================================
// ACADEMIC VIEWS:
// - Thời khoá biểu (7x10 + Khung giờ bắt đầu/kết thúc tiết học có thể sửa + Khách xem được TKB trường)
// - Kho tài liệu (CHỈ vai trò Giáo viên mới được tải lên & chỉ thuộc bộ môn phụ trách; Học sinh chỉ xem & tải về)
// =========================================================================

// -------------------- 6. THỜI KHOÁ BIỂU (/thoi-khoa-bieu) --------------------
App.views.timetable = async function renderTimetable(container) {
  const caps = App.state.caps;
  const user = App.state.user || {};
  const canViewTeacher = Boolean(caps.canViewTeacherTimetable);
  const canEdit = Boolean(caps.canEditTimetable);

  let activeTab = 'class';
  let selectedClass = user.class_name || (App.state.bootstrap.allClasses[0] || '10 Toán Lý 1');
  let teacherList = [];
  let selectedTeacherId = 0;
  let currentSlots = [];
  let classTeacherAccounts = [];
  let busyBySlot = {};

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Kế hoạch giảng dạy</div>
          <h1 class="hero-title">Thời khoá biểu 7 ngày trong tuần</h1>
          <p class="hero-desc">Lịch học chi tiết từ Thứ 2 đến Chủ nhật (10 tiết/ngày) kèm khung giờ bắt đầu từng tiết học.</p>
        </div>
        <div class="hero-actions">
          ${canEdit ? '<button class="btn btn-amber" id="btn-edit-slots">Chỉnh sửa khung giờ tiết học</button>' : ''}
          <button class="btn btn-hero-outline" id="btn-print-tt">In thời khoá biểu</button>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        ${
          caps.isGuest
            ? '<div class="alert alert-emerald no-print">Bạn đang xem thời khoá biểu công khai của nhà trường bằng <strong>Tài khoản Khách</strong>. Đăng nhập tài khoản học sinh/giáo viên để xem thêm tài liệu, xếp hạng và thi đua.</div>'
            : ''
        }

        <div class="tabs-bar">
          <button class="tab-btn active" data-tt-tab="class">Theo lớp học (${(App.state.bootstrap && App.state.bootstrap.allClasses.length) || 0} lớp)</button>
          ${canViewTeacher ? '<button class="tab-btn" data-tt-tab="teacher">Thời khoá biểu Giáo viên</button>' : ''}
        </div>

        <div class="filter-bar" id="tt-controls"></div>
        ${
          canEdit
            ? '<div class="alert alert-emerald no-print"><strong>Chế độ chỉnh sửa:</strong> Bạn đang có quyền Admin/Mod. Bấm trực tiếp vào bất kỳ ô tiết học nào trên bảng để nhập môn học, hoặc bấm <strong>"Chỉnh sửa khung giờ tiết học"</strong> để cập nhật giờ bắt đầu mỗi tiết.</div>'
            : ''
        }
        <div id="tt-grid-wrap"><div class="empty-state">Đang tải thời khoá biểu...</div></div>
      </div>
    </section>
  `;

  document.getElementById('btn-print-tt').addEventListener('click', () => window.print());
  const btnSlots = document.getElementById('btn-edit-slots');
  if (btnSlots) btnSlots.addEventListener('click', openSlotsEditorModal);

  container.querySelectorAll('[data-tt-tab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      activeTab = btn.dataset.ttTab;
      container.querySelectorAll('[data-tt-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      await renderControlsAndLoad();
    });
  });

  async function renderControlsAndLoad() {
    const ctrl = document.getElementById('tt-controls');
    if (activeTab === 'class') {
      ctrl.innerHTML = `
        <div class="filter-field compact">
          <label class="filter-label">Chọn lớp học</label>
          <select id="tt-class-sel" class="select">${App.renderClassOptions(selectedClass)}</select>
        </div>
        <div style="margin-left:auto;font-size:0.85rem;color:var(--slate-600)">
          Đang xem: <strong style="color:var(--emerald-900)">Lớp ${App.esc(selectedClass)}</strong>
        </div>
      `;
      document.getElementById('tt-class-sel').addEventListener('change', async (e) => {
        selectedClass = e.target.value;
        await renderControlsAndLoad();
      });
      await loadClassTimetable();
    } else {
      const tData = await App.api('/api/timetable/teachers');
      teacherList = tData.teachers || [];
      if (!selectedTeacherId || !teacherList.some((t) => t.id === selectedTeacherId)) {
        const mine = teacherList.find((t) => t.id === user.id);
        selectedTeacherId = mine ? mine.id : teacherList[0] ? teacherList[0].id : 0;
      }
      ctrl.innerHTML = `
        <div class="filter-field">
          <label class="filter-label">Chọn giáo viên (chỉ giáo viên đã có tài khoản)</label>
          <select id="tt-teacher-sel" class="select">
            ${
              teacherList.length > 0
                ? teacherList
                    .map((t) => `<option value="${t.id}" ${t.id === selectedTeacherId ? 'selected' : ''}>${App.esc(t.label)}</option>`)
                    .join('')
                : '<option value="">Chưa có tài khoản Giáo viên nào</option>'
            }
          </select>
        </div>
        <div style="margin-left:auto;font-size:0.83rem;color:var(--slate-600)">
          Tự động đồng bộ từ TKB các lớp • Không trùng tiết
        </div>
      `;
      document.getElementById('tt-teacher-sel').addEventListener('change', async (e) => {
        selectedTeacherId = Number(e.target.value) || 0;
        await loadTeacherTimetable();
      });
      await loadTeacherTimetable();
    }
  }

  async function loadClassTimetable() {
    const data = await App.api(`/api/timetable/class?class_name=${encodeURIComponent(selectedClass)}`);
    currentSlots = data.slots || currentSlots;
    classTeacherAccounts = data.teacherAccounts || [];
    busyBySlot = data.busyBySlot || {};
    renderGrid(data.cells || [], 'class');
  }

  async function loadTeacherTimetable() {
    if (!selectedTeacherId) {
      document.getElementById('tt-grid-wrap').innerHTML =
        '<div class="empty-state"><h3>Chưa có tài khoản Giáo viên</h3><p>Admin/Mod hãy tạo tài khoản có vai trò Giáo viên bộ môn trong mục Tài khoản để xếp lịch giảng dạy.</p></div>';
      return;
    }
    const data = await App.api(`/api/timetable/teacher?teacher_id=${encodeURIComponent(selectedTeacherId)}`);
    currentSlots = data.slots || currentSlots;
    renderGrid(data.cells || [], 'teacher');
  }

  function renderGrid(cells, scope) {
    const cellMap = new Map();
    for (const c of cells) {
      cellMap.set(`${c.day_of_week}-${c.period}`, c);
    }
    const slotMap = new Map();
    for (const s of currentSlots) {
      slotMap.set(s.period, s);
    }

    const days = [
      { num: 2, label: 'Thứ 2' },
      { num: 3, label: 'Thứ 3' },
      { num: 4, label: 'Thứ 4' },
      { num: 5, label: 'Thứ 5' },
      { num: 6, label: 'Thứ 6' },
      { num: 7, label: 'Thứ 7' },
      { num: 8, label: 'Chủ nhật' },
    ];

    let rowsHtml = '';
    for (let period = 1; period <= 10; period++) {
      if (period === 1) {
        rowsHtml += `<tr class="tt-session-row"><td colspan="8">Buổi sáng — Tiết 1 đến Tiết 5</td></tr>`;
      } else if (period === 6) {
        rowsHtml += `<tr class="tt-session-row"><td colspan="8">Buổi chiều — Tiết 6 đến Tiết 10</td></tr>`;
      }
      const slot = slotMap.get(period);
      const timeRange = slot
        ? slot.end_time
          ? `${slot.start_time} – ${slot.end_time}`
          : `Bắt đầu ${slot.start_time}`
        : '';

      rowsHtml += `
        <tr>
          <td class="tt-period-cell tabular">
            <div>Tiết ${period}</div>
            ${timeRange ? `<div class="tt-time-badge">${App.esc(timeRange)}</div>` : ''}
            ${slot && slot.label ? `<div class="tt-slot-note">${App.esc(slot.label)}</div>` : ''}
          </td>
      `;
      for (const d of days) {
        const item = cellMap.get(`${d.num}-${period}`);
        rowsHtml += `
          <td class="tt-cell ${canEdit ? 'editable' : ''}" data-day="${d.num}" data-period="${period}">
            ${
              item && (item.subject || item.detail || item.room)
                ? `<div class="tt-subject">${App.esc(item.subject)}</div>
                   ${item.detail ? `<div class="tt-detail">${App.esc(item.detail)}</div>` : ''}
                   ${item.room ? `<span class="tt-room">${App.esc(item.room)}</span>` : ''}`
                : `<div class="tt-empty">${canEdit ? '+ Nhập' : '—'}</div>`
            }
          </td>
        `;
      }
      rowsHtml += '</tr>';
    }

    const wrap = document.getElementById('tt-grid-wrap');
    wrap.innerHTML = `
      <div class="table-wrap">
        <table class="tt-table">
          <thead>
            <tr>
              <th class="tt-period-col">Tiết / Giờ</th>
              ${days.map((d) => `<th>${d.label}</th>`).join('')}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    if (canEdit) {
      wrap.querySelectorAll('.tt-cell.editable').forEach((td) => {
        td.addEventListener('click', () => {
          const day = Number(td.dataset.day);
          const period = Number(td.dataset.period);
          const existing = cellMap.get(`${day}-${period}`) || { subject: '', detail: '', room: '' };
          openCellEditor(scope, day, period, existing);
        });
      });
    }
  }

  function openSlotsEditorModal() {
    const slotMap = new Map(currentSlots.map((s) => [s.period, s]));
    const rows = [];
    for (let p = 1; p <= 10; p++) {
      const s = slotMap.get(p) || { period: p, start_time: '07:15', end_time: '08:00', label: '' };
      rows.push(`
        <tr>
          <td class="tabular"><strong>Tiết ${p}</strong> <span style="font-size:0.75rem;color:var(--slate-500)">(${p <= 5 ? 'Sáng' : 'Chiều'})</span></td>
          <td><input type="time" class="input sl-start" data-p="${p}" value="${App.esc(s.start_time)}" required /></td>
          <td><input type="time" class="input sl-end" data-p="${p}" value="${App.esc(s.end_time)}" /></td>
          <td><input type="text" class="input sl-label" data-p="${p}" value="${App.esc(s.label || '')}" placeholder="VD: Sau ra chơi..." maxlength="50" /></td>
        </tr>
      `);
    }

    App.openModal({
      title: 'Chỉnh sửa khung giờ bắt đầu các tiết học',
      wide: true,
      bodyHtml: `
        <div class="alert alert-emerald">
          Khung giờ này áp dụng chung cho toàn bộ bảng thời khoá biểu của các lớp và giáo viên (mùa hè / mùa đông có thể cập nhật nhanh tại đây).
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Tiết</th>
                <th>Giờ bắt đầu *</th>
                <th>Giờ kết thúc</th>
                <th>Ghi chú (tuỳ chọn)</th>
              </tr>
            </thead>
            <tbody>${rows.join('')}</tbody>
          </table>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="sl-cancel">Huỷ</button>
        <button class="btn btn-primary" id="sl-save">Lưu khung giờ</button>
      `,
      onMount({ close }) {
        document.getElementById('sl-cancel').addEventListener('click', close);
        document.getElementById('sl-save').addEventListener('click', async () => {
          const slotsPayload = [];
          for (let p = 1; p <= 10; p++) {
            const start = document.querySelector(`.sl-start[data-p="${p}"]`).value.trim();
            const end = document.querySelector(`.sl-end[data-p="${p}"]`).value.trim();
            const label = document.querySelector(`.sl-label[data-p="${p}"]`).value.trim();
            slotsPayload.push({ period: p, start_time: start, end_time: end, label });
          }
          try {
            const res = await App.api('/api/timetable/slots', { method: 'PUT', body: { slots: slotsPayload } });
            currentSlots = res.slots || [];
            App.toast('Đã cập nhật khung giờ các tiết học!');
            close();
            if (activeTab === 'class') await loadClassTimetable();
            else await loadTeacherTimetable();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openCellEditor(scope, day, period, existing) {
    const dayLabel = day === 8 ? 'Chủ nhật' : `Thứ ${day}`;
    const slot = currentSlots.find((s) => s.period === period);
    const slotInfo = slot ? ` (${slot.start_time}${slot.end_time ? ` – ${slot.end_time}` : ''})` : '';
    const isClassScope = scope === 'class';
    const allSuggestions = [...((App.state.bootstrap && App.state.bootstrap.subjects) || []), 'Chào cờ', 'Sinh hoạt lớp', 'Ôn tập', 'Hoạt động ngoại khoá'];

    if (isClassScope) {
      const busyList = busyBySlot[`${day}-${period}`] || [];
      const busyMap = new Map(busyList.map((b) => [b.teacher_user_id, b]));
      const currentTid = existing.teacher_user_id || 0;

      App.openModal({
        title: `Xếp tiết Lớp ${selectedClass} — ${dayLabel}, Tiết ${period}${slotInfo}`,
        bodyHtml: `
          ${
            classTeacherAccounts.length === 0
              ? '<div class="alert alert-rose">Chưa có tài khoản Giáo viên nào trong hệ thống. Vào mục <a href="/tai-khoan" data-link style="text-decoration:underline;font-weight:700">Tài khoản</a> để tạo tài khoản Giáo viên trước khi xếp thời khoá biểu.</div>'
              : '<div class="alert alert-emerald">Giáo viên bắt buộc chọn từ danh sách giáo viên đã có tài khoản. Hệ thống tự chặn nếu giáo viên đã bận dạy lớp khác trong tiết này.</div>'
          }
          <div class="form-group">
            <label class="form-label">Giáo viên giảng dạy (tài khoản đã đăng ký) *</label>
            <select id="ttc-teacher" class="select">
              <option value="">-- Chọn giáo viên --</option>
              ${classTeacherAccounts
                .map((t) => {
                  const busy = busyMap.get(t.id);
                  const busyText = busy ? ` [ĐANG BẬN: Lớp ${busy.class_name} — ${busy.subject}]` : '';
                  return `<option value="${t.id}" ${t.id === currentTid ? 'selected' : ''} ${busy ? 'disabled' : ''}>${App.esc(t.label)}${App.esc(busyText)}</option>`;
                })
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Môn học (có thể tự điền bất kỳ môn nào) *</label>
            <input id="ttc-sub" list="ttc-sub-list" class="input" value="${App.esc(existing.subject || '')}" placeholder="Nhập tên môn học (VD: Toán học, Chào cờ, Ôn thi HSG...)" />
            <datalist id="ttc-sub-list">
              ${allSuggestions.map((s) => `<option value="${App.esc(s)}"></option>`).join('')}
            </datalist>
          </div>
          <div class="form-group">
            <label class="form-label">Phòng học (tuỳ chọn)</label>
            <input id="ttc-room" class="input" value="${App.esc(existing.room || '')}" placeholder="VD: P.204, Phòng Tin 1..." />
          </div>
        `,
        footerHtml: `
          <button class="btn btn-soft-danger" id="ttc-clear" style="margin-right:auto">Xoá trống ô</button>
          <button class="btn btn-outline" id="ttc-cancel">Huỷ</button>
          <button class="btn btn-primary" id="ttc-save" ${classTeacherAccounts.length === 0 ? 'disabled' : ''}>Lưu tiết học</button>
        `,
        onMount({ close }) {
          const tSel = document.getElementById('ttc-teacher');
          const subInp = document.getElementById('ttc-sub');
          tSel.addEventListener('change', () => {
            const found = classTeacherAccounts.find((t) => t.id === Number(tSel.value));
            if (found && !subInp.value.trim() && found.subjects && found.subjects.length === 1) {
              subInp.value = found.subjects[0];
            }
          });
          document.getElementById('ttc-cancel').addEventListener('click', close);
          document.getElementById('ttc-clear').addEventListener('click', async () => {
            try {
              await App.api('/api/timetable/class', {
                method: 'PUT',
                body: { class_name: selectedClass, day_of_week: day, period, subject: '', teacher_user_id: 0, room: '' },
              });
              App.toast('Đã xoá trống tiết học.');
              close();
              await loadClassTimetable();
            } catch (err) {
              App.toast(err.message, 'error');
            }
          });
          document.getElementById('ttc-save').addEventListener('click', async () => {
            try {
              await App.api('/api/timetable/class', {
                method: 'PUT',
                body: {
                  class_name: selectedClass,
                  day_of_week: day,
                  period,
                  teacher_user_id: Number(tSel.value) || 0,
                  subject: subInp.value.trim(),
                  room: document.getElementById('ttc-room').value.trim(),
                },
              });
              App.toast('Đã lưu thời khoá biểu.');
              close();
              await loadClassTimetable();
            } catch (err) {
              App.toast(err.message, 'error');
            }
          });
        },
      });
    } else {
      const currentTeacher = teacherList.find((t) => t.id === selectedTeacherId);
      App.openModal({
        title: `Xếp lịch dạy ${currentTeacher ? currentTeacher.full_name : ''} — ${dayLabel}, Tiết ${period}${slotInfo}`,
        bodyHtml: `
          <div class="alert alert-emerald">Lưu từ lịch giáo viên sẽ tự đồng bộ trực tiếp sang thời khoá biểu của lớp được chọn và chống trùng tiết.</div>
          <div class="form-group">
            <label class="form-label">Lớp giảng dạy *</label>
            <select id="ttc-cls" class="select">${App.renderClassOptions(existing.class_name || '', true, '-- Chọn lớp --')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Môn học (có thể tự điền) *</label>
            <input id="ttc-sub" list="ttc-sub-list-t" class="input" value="${App.esc(existing.raw_subject || (currentTeacher && currentTeacher.subjects && currentTeacher.subjects[0]) || '')}" placeholder="Nhập tên môn học..." />
            <datalist id="ttc-sub-list-t">
              ${allSuggestions.map((s) => `<option value="${App.esc(s)}"></option>`).join('')}
            </datalist>
          </div>
          <div class="form-group">
            <label class="form-label">Phòng học (tuỳ chọn)</label>
            <input id="ttc-room" class="input" value="${App.esc(existing.room || '')}" placeholder="VD: P.204..." />
          </div>
        `,
        footerHtml: `
          <button class="btn btn-soft-danger" id="ttc-clear" style="margin-right:auto">Xoá tiết này</button>
          <button class="btn btn-outline" id="ttc-cancel">Huỷ</button>
          <button class="btn btn-primary" id="ttc-save">Lưu lịch dạy</button>
        `,
        onMount({ close }) {
          document.getElementById('ttc-cancel').addEventListener('click', close);
          document.getElementById('ttc-clear').addEventListener('click', async () => {
            try {
              await App.api('/api/timetable/teacher', {
                method: 'PUT',
                body: { teacher_id: selectedTeacherId, day_of_week: day, period, class_name: '', subject: '', room: '' },
              });
              App.toast('Đã xoá tiết dạy.');
              close();
              await loadTeacherTimetable();
            } catch (err) {
              App.toast(err.message, 'error');
            }
          });
          document.getElementById('ttc-save').addEventListener('click', async () => {
            try {
              await App.api('/api/timetable/teacher', {
                method: 'PUT',
                body: {
                  teacher_id: selectedTeacherId,
                  day_of_week: day,
                  period,
                  class_name: document.getElementById('ttc-cls').value,
                  subject: document.getElementById('ttc-sub').value.trim(),
                  room: document.getElementById('ttc-room').value.trim(),
                },
              });
              App.toast('Đã lưu và đồng bộ thời khoá biểu!');
              close();
              await loadTeacherTimetable();
            } catch (err) {
              App.toast(err.message, 'error');
            }
          });
        },
      });
    }
  }

  await renderControlsAndLoad();
};

// -------------------- 7. KHO TÀI LIỆU (/tai-lieu) --------------------
// - Phân ra 2 phân khu: Tài liệu Giáo viên (chỉ GV thấy) & Tài liệu Học sinh (GV và HS đều xem được)
// - Giáo viên bộ môn này được phép xem tài liệu của giáo viên bộ môn khác
// - Giáo viên còn có tab "Tài liệu tôi đã đăng" để chỉnh sửa/quản lý bài mình đã đăng ở cả 2 phân khu
// - Cho phép Thích (Like) & Bình luận (Comment)
// - Người đăng chỉ được sửa tài liệu của chính mình, không sửa được tài liệu của người khác
App.views.documents = async function renderDocuments(container) {
  const caps = App.state.caps;
  const user = App.state.user;
  const canUpload = Boolean(caps.canUploadDocuments);
  const canSeeTeacher = Boolean(caps.canViewTeacherDocs);
  const canSeeStudent = Boolean(caps.canViewStudentDocs);

  let activeTab = canSeeTeacher ? 'giao_vien' : canSeeStudent ? 'hoc_sinh' : 'none';
  let docsCache = [];

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Học liệu phân khu</div>
          <h1 class="hero-title">Kho tài liệu Giáo viên &amp; Học sinh</h1>
          <p class="hero-desc">Tài liệu giáo viên chỉ giáo viên mới xem được; tài liệu học sinh cho phép cả giáo viên và học sinh xem. Giáo viên có thể xem tài liệu của mọi bộ môn, thích, bình luận và tác giả tự chỉnh sửa tài liệu của mình.</p>
        </div>
        <div class="hero-actions">
          ${canUpload ? `<button class="btn btn-amber" id="btn-upload-doc">+ Đăng tài liệu mới</button>` : ''}
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        ${
          canUpload
            ? `<div class="alert alert-emerald">Bạn đang đăng nhập với vai trò <strong>Giáo viên</strong> phụ trách bộ môn: <strong>${App.esc((user.subjects || []).join(', '))}</strong>. Bạn có thể xem tài liệu của giáo viên các bộ môn khác (cả phân khu Giáo viên và Học sinh) và đăng tài liệu thuộc bộ môn mình phụ trách.</div>`
            : !canSeeTeacher && !canSeeStudent
              ? '<div class="alert alert-amber">Tài khoản của bạn hiện không có vai trò <strong>Giáo viên</strong> hay <strong>Học sinh</strong>. Theo quy định phân khu, tài liệu của giáo viên chỉ giáo viên mới thấy và tài liệu học sinh chỉ giáo viên hoặc học sinh mới thấy.</div>'
              : ''
        }

        <div class="tabs-bar" id="doc-tabs">
          ${canSeeTeacher ? `<button class="tab-btn ${activeTab === 'giao_vien' ? 'active' : ''}" data-doc-tab="giao_vien">Tài liệu của Giáo viên</button>` : ''}
          ${canSeeStudent ? `<button class="tab-btn ${activeTab === 'hoc_sinh' ? 'active' : ''}" data-doc-tab="hoc_sinh">Tài liệu Học sinh</button>` : ''}
          ${caps.hasTeacherRole ? `<button class="tab-btn ${activeTab === 'mine' ? 'active' : ''}" data-doc-tab="mine">Tài liệu tôi đã đăng</button>` : ''}
        </div>

        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Bộ môn</label>
            <select id="doc-subject" class="select">${App.renderSubjectOptions('', true, 'Tất cả bộ môn')}</select>
          </div>
          <div class="filter-field compact">
            <label class="filter-label">Khối lớp</label>
            <select id="doc-grade" class="select">
              <option value="Tất cả">Tất cả khối</option>
              <option value="Khối 10">Khối 10</option>
              <option value="Khối 11">Khối 11</option>
              <option value="Khối 12">Khối 12</option>
              <option value="Chung">Dùng chung</option>
            </select>
          </div>
          <div class="filter-field">
            <label class="filter-label">Tìm tài liệu</label>
            <input id="doc-search" class="input" type="search" placeholder="Nhập tên tài liệu, mô tả hoặc tên giáo viên..." />
          </div>
        </div>

        <div id="doc-list"><div class="empty-state">Đang tải danh sách tài liệu...</div></div>
      </div>
    </section>
  `;

  document.getElementById('doc-tabs').querySelectorAll('[data-doc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.docTab;
      document.getElementById('doc-tabs').querySelectorAll('[data-doc-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      load();
    });
  });

  async function load() {
    const el = document.getElementById('doc-list');
    if (activeTab === 'none') {
      el.innerHTML = '<div class="empty-state"><h3>Không có phân khu tài liệu nào khả dụng cho vai trò hiện tại</h3></div>';
      return;
    }
    const qs = new URLSearchParams({
      subject: document.getElementById('doc-subject').value || 'Tất cả',
      grade: document.getElementById('doc-grade').value,
      search: document.getElementById('doc-search').value.trim(),
    });
    if (activeTab === 'mine') {
      qs.set('mine', '1');
    } else {
      qs.set('audience', activeTab);
    }

    const data = await App.api(`/api/documents?${qs}`);
    docsCache = data.documents || [];
    if (docsCache.length === 0) {
      el.innerHTML = `<div class="empty-state"><h3>Chưa có tài liệu phù hợp</h3><p>${canUpload ? `Bấm "+ Đăng tài liệu môn ${App.esc(user.subject)}" để chia sẻ bài giảng hoặc đề cương.` : 'Hiện chưa có tài liệu nào trong phân khu này.'}</p></div>`;
      return;
    }

    el.innerHTML = `<div class="news-grid">${docsCache
      .map(
        (d) => `
        <article class="card" style="display:flex;flex-direction:column;gap:10px" data-doc-card="${d.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="badge ${d.audience === 'giao_vien' ? 'badge-purple' : 'badge-indigo'}">${d.audience === 'giao_vien' ? 'Tài liệu Giáo viên' : 'Tài liệu Học sinh'}</span>
              <span class="badge badge-emerald">${App.esc(d.subject)}</span>
              <span class="badge badge-amber">${App.esc(d.grade)}</span>
            </div>
            <div style="display:flex;gap:6px">
              ${d.can_edit ? `<button class="btn btn-outline btn-xs btn-edit-doc" data-id="${d.id}">Sửa</button>` : ''}
              ${d.can_delete ? `<button class="btn btn-soft-danger btn-xs btn-del-doc" data-id="${d.id}">Xoá</button>` : ''}
            </div>
          </div>
          <h2 class="news-title">${App.esc(d.title)}</h2>
          ${d.description ? `<p class="news-content">${App.esc(d.description)}</p>` : ''}
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px">
            ${
              d.has_file
                ? `<a class="btn btn-primary btn-sm" href="/api/documents/${d.id}/download">Tải về (${App.esc(App.formatBytes(d.file_size))})</a>`
                : ''
            }
            ${
              d.external_url
                ? `<a class="btn btn-outline btn-sm" href="${App.esc(d.external_url)}" target="_blank" rel="noopener noreferrer">Xem liên kết &nearr;</a>`
                : ''
            }
          </div>
          <div class="doc-interact-bar">
            <button type="button" class="btn-like ${d.liked_by_me ? 'liked' : ''}" data-like-id="${d.id}">
              <span>${d.liked_by_me ? '❤️' : '🤍'}</span>
              <span>Thích (<span class="like-cnt tabular">${d.like_count}</span>)</span>
            </button>
            <button type="button" class="btn btn-outline btn-xs btn-doc-comments" data-cid="${d.id}">
              💬 Bình luận (<span class="cmt-cnt tabular">${d.comment_count}</span>)
            </button>
          </div>
          <div class="news-meta">
            <span>GV: <strong>${App.esc(d.author_name)}</strong></span>
            <span class="tabular">${App.esc(App.formatDate(d.created_at))}${d.has_file ? ` • ${d.download_count} lượt tải` : ''}</span>
          </div>
        </article>
      `
      )
      .join('')}</div>`;

    el.querySelectorAll('[data-like-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await App.api(`/api/documents/${btn.dataset.likeId}/like`, { method: 'POST', body: {} });
          btn.classList.toggle('liked', res.liked);
          btn.querySelector('span:first-child').textContent = res.liked ? '❤️' : '🤍';
          btn.querySelector('.like-cnt').textContent = res.like_count;
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });

    el.querySelectorAll('.btn-doc-comments').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = docsCache.find((x) => x.id === Number(btn.dataset.cid));
        if (doc) openCommentsModal(doc, btn);
      });
    });

    el.querySelectorAll('.btn-edit-doc').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = docsCache.find((x) => x.id === Number(btn.dataset.id));
        if (doc) openDocModal(doc);
      });
    });

    el.querySelectorAll('.btn-del-doc').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('Xoá tài liệu này?')) return;
        try {
          await App.api(`/api/documents/${b.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá tài liệu.');
          await load();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  async function openCommentsModal(doc, triggerBtn) {
    App.openModal({
      title: `Bình luận — ${doc.title}`,
      wide: true,
      bodyHtml: `
        <div id="dcm-list" class="doc-comments-list"><div style="color:var(--slate-500);font-size:0.88rem">Đang tải bình luận...</div></div>
        <form id="dcm-form">
          <div class="form-group" style="margin-bottom:10px">
            <label class="form-label">Viết bình luận của bạn</label>
            <textarea id="dcm-input" class="textarea" rows="2" maxlength="1000" required placeholder="Đặt câu hỏi hoặc chia sẻ cảm nhận về tài liệu này..."></textarea>
          </div>
          <div style="display:flex;justify-content:flex-end">
            <button type="submit" class="btn btn-primary btn-sm">Gửi bình luận</button>
          </div>
        </form>
      `,
      async onMount() {
        async function loadComments() {
          const data = await App.api(`/api/documents/${doc.id}/comments`);
          const list = data.comments || [];
          const listEl = document.getElementById('dcm-list');
          if (!listEl) return;
          if (list.length === 0) {
            listEl.innerHTML = '<div style="text-align:center;padding:24px;color:var(--slate-500)">Chưa có bình luận nào. Hãy là người đầu tiên bình luận!</div>';
            return;
          }
          listEl.innerHTML = list
            .map(
              (c) => `
              <div class="doc-comment-item">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <strong>${App.esc(c.author_name)}</strong>
                    ${App.renderRoleBadges(c.author_roles)}
                  </div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span class="tabular" style="font-size:0.76rem;color:var(--slate-500)">${App.esc(App.formatDate(c.created_at))}</span>
                    ${c.can_delete ? `<button class="btn btn-soft-danger btn-xs btn-del-cmt" data-cmtid="${c.id}">Xoá</button>` : ''}
                  </div>
                </div>
                <div style="white-space:pre-line;color:var(--slate-800)">${App.esc(c.content)}</div>
              </div>
            `
            )
            .join('');

          listEl.querySelectorAll('.btn-del-cmt').forEach((b) => {
            b.addEventListener('click', async () => {
              try {
                const res = await App.api(`/api/documents/${doc.id}/comments/${b.dataset.cmtid}`, { method: 'DELETE' });
                if (triggerBtn) triggerBtn.querySelector('.cmt-cnt').textContent = res.comment_count;
                await loadComments();
              } catch (err) {
                App.toast(err.message, 'error');
              }
            });
          });
        }

        document.getElementById('dcm-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const inp = document.getElementById('dcm-input');
          const content = inp.value.trim();
          if (!content) return;
          try {
            const res = await App.api(`/api/documents/${doc.id}/comments`, { method: 'POST', body: { content } });
            inp.value = '';
            if (triggerBtn) triggerBtn.querySelector('.cmt-cnt').textContent = res.comment_count;
            await loadComments();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });

        await loadComments();
      },
    });
  }

  function openDocModal(existing = null) {
    const mySubjects = Array.isArray(user.subjects) && user.subjects.length > 0 ? user.subjects : user.subject ? [user.subject] : [];
    const selectedSubject = existing ? existing.subject : mySubjects[0] || '';
    const subjectChoices = existing && !mySubjects.includes(existing.subject) ? [existing.subject, ...mySubjects] : mySubjects;
    const defaultAudience = existing ? existing.audience : activeTab === 'giao_vien' ? 'giao_vien' : 'hoc_sinh';
    let filePayload = null;

    App.openModal({
      title: existing ? `Chỉnh sửa tài liệu của bạn` : `Đăng tài liệu học tập mới`,
      wide: true,
      bodyHtml: `
        <div class="alert alert-emerald">
          Bộ môn được phép đăng: <strong>${App.esc(subjectChoices.join(', '))}</strong> (chỉ thuộc các bộ môn tài khoản giáo viên phụ trách).
        </div>
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Tiêu đề tài liệu *</label>
            <input id="df-title" class="input" value="${App.esc(existing ? existing.title : '')}" placeholder="VD: Đề cương ôn tập Giữa kỳ I..." />
          </div>
          <div class="form-group">
            <label class="form-label">Bộ môn giảng dạy *</label>
            <select id="df-subject" class="select" ${subjectChoices.length <= 1 ? 'disabled' : ''}>
              ${subjectChoices.map((s) => `<option value="${App.esc(s)}" ${s === selectedSubject ? 'selected' : ''}>${App.esc(s)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Phân khu hiển thị *</label>
            <select id="df-audience" class="select">
              <option value="hoc_sinh" ${defaultAudience === 'hoc_sinh' ? 'selected' : ''}>Tài liệu Học sinh (học sinh &amp; giáo viên xem được)</option>
              <option value="giao_vien" ${defaultAudience === 'giao_vien' ? 'selected' : ''}>Tài liệu Giáo viên (chỉ giáo viên xem được)</option>
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Khối lớp</label>
            <select id="df-grade" class="select">
              ${['Khối 10', 'Khối 11', 'Khối 12', 'Chung']
                .map((g) => `<option value="${g}" ${(existing ? existing.grade : 'Chung') === g ? 'selected' : ''}>${g === 'Chung' ? 'Dùng chung' : g}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label">Mô tả nội dung</label>
            <textarea id="df-desc" class="textarea" rows="3" placeholder="Tóm tắt nội dung bài học...">${App.esc(existing ? existing.description : '')}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label">${existing ? 'Thay tệp đính kèm mới (tuỳ chọn — tối đa 10MB)' : 'Tải lên tệp đính kèm (PDF, DOCX, PPTX, XLSX, ZIP, ảnh — tối đa 10MB)'}</label>
            <input id="df-file" type="file" class="input" />
            <div id="df-file-info" class="form-hint">${existing && existing.has_file ? `Tệp hiện tại: ${App.esc(existing.file_name)} (${App.formatBytes(existing.file_size)})` : ''}</div>
          </div>
          <div class="form-group full">
            <label class="form-label">Hoặc đường dẫn chia sẻ (Google Drive, YouTube, OneDrive...)</label>
            <input id="df-url" class="input" value="${App.esc(existing ? existing.external_url : '')}" placeholder="https://drive.google.com/..." />
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="df-cancel">Huỷ</button>
        <button class="btn btn-primary" id="df-save">${existing ? 'Lưu thay đổi' : 'Tải tài liệu lên'}</button>
      `,
      onMount({ close }) {
        document.getElementById('df-file').addEventListener('change', async (e) => {
          const f = e.target.files[0];
          const info = document.getElementById('df-file-info');
          if (!f) {
            filePayload = null;
            return;
          }
          if (f.size > 10 * 1024 * 1024) {
            App.toast('Tệp vượt quá giới hạn 10MB.', 'error');
            e.target.value = '';
            return;
          }
          try {
            const dataUrl = await App.readFileAsDataUrl(f);
            filePayload = { name: f.name, data: dataUrl };
            info.textContent = `Đã chọn tệp mới: ${f.name} (${App.formatBytes(f.size)})`;
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });

        document.getElementById('df-cancel').addEventListener('click', close);
        document.getElementById('df-save').addEventListener('click', async () => {
          const chosenSubj = document.getElementById('df-subject').value;
          const payload = {
            title: document.getElementById('df-title').value.trim(),
            subject: chosenSubj,
            audience: document.getElementById('df-audience').value,
            grade: document.getElementById('df-grade').value,
            description: document.getElementById('df-desc').value.trim(),
            external_url: document.getElementById('df-url').value.trim(),
            file_name: filePayload ? filePayload.name : undefined,
            file_data: filePayload ? filePayload.data : undefined,
          };
          try {
            if (existing) {
              await App.api(`/api/documents/${existing.id}`, { method: 'PUT', body: payload });
              App.toast('Đã cập nhật tài liệu của bạn!');
            } else {
              await App.api('/api/documents', { method: 'POST', body: payload });
              App.toast(`Đã đăng tài liệu bộ môn ${chosenSubj}!`);
            }
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  document.getElementById('doc-subject').addEventListener('change', load);
  document.getElementById('doc-grade').addEventListener('change', load);
  let timer;
  document.getElementById('doc-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, 220);
  });
  const btnUpload = document.getElementById('btn-upload-doc');
  if (btnUpload) btnUpload.addEventListener('click', () => openDocModal(null));

  await load();
};
