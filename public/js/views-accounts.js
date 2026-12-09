'use strict';

// =========================================================================
// ACCOUNTS VIEW (/tai-khoan):
// - Tài khoản cá nhân & Đổi mật khẩu (ai đăng nhập cũng dùng được)
// - Cấp lại mật khẩu (Admin, Mod, Giáo viên, QTV Đoàn trường)
// - Đổi vai trò nhanh theo UUID (Admin, Mod — chỉ Admin gán/gỡ Admin & Mod)
// - Tạo & Quản lý toàn bộ tài khoản + Nhập nhanh nhiều tài khoản (Admin, Mod)
// =========================================================================

App.views.accounts = async function renderAccounts(container) {
  const user = App.state.user;
  const caps = App.state.caps;
  const allRoles = (App.state.bootstrap && App.state.bootstrap.roles) || [];

  let activeSection = caps.canManageAccounts ? 'manage' : 'profile';

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Bảo mật & Phân quyền</div>
          <h1 class="hero-title">Quản lý tài khoản</h1>
          <p class="hero-desc">Quản lý hồ sơ cá nhân, đổi mật khẩu, cấp lại mật khẩu cho học sinh và phân quyền đa chức vụ theo mã UUID.</p>
        </div>
        <div class="hero-actions">
          ${caps.canManageAccounts ? '<button class="btn btn-amber" id="btn-acc-new">+ Tạo tài khoản mới</button>' : ''}
          ${caps.canManageAccounts ? '<button class="btn btn-hero-outline" id="btn-acc-bulk">Nhập nhiều tài khoản</button>' : ''}
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div class="tabs-bar" id="acc-tabs">
          <button class="tab-btn ${activeSection === 'profile' ? 'active' : ''}" data-sec="profile">Tài khoản của tôi &amp; Đổi mật khẩu</button>
          ${caps.canResetOthersPassword ? `<button class="tab-btn ${activeSection === 'reset' ? 'active' : ''}" data-sec="reset">Cấp lại mật khẩu</button>` : ''}
          ${caps.canManageDoanRoles ? `<button class="tab-btn ${activeSection === 'uuid' ? 'active' : ''}" data-sec="uuid">${caps.canManageAccounts ? 'Đổi vai trò theo UUID' : 'Cấp chức vụ Sao đỏ / Bí thư'}</button>` : ''}
          ${caps.canManageDoanRoles && !caps.canManageAccounts ? `<button class="tab-btn ${activeSection === 'doan' ? 'active' : ''}" data-sec="doan">Danh sách gán Sao đỏ &amp; Bí thư</button>` : ''}
          ${caps.canManageAccounts ? `<button class="tab-btn ${activeSection === 'manage' ? 'active' : ''}" data-sec="manage">Danh sách tài khoản</button>` : ''}
          ${caps.canManageClasses ? `<button class="tab-btn ${activeSection === 'classes' ? 'active' : ''}" data-sec="classes">Quản lý lớp học (Admin)</button>` : ''}
        </div>

        <div id="acc-content"></div>
      </div>
    </section>
  `;

  document.getElementById('acc-tabs').querySelectorAll('[data-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSection = btn.dataset.sec;
      document.getElementById('acc-tabs').querySelectorAll('[data-sec]').forEach((b) => b.classList.toggle('active', b === btn));
      renderActiveSection();
    });
  });

  const btnNew = document.getElementById('btn-acc-new');
  if (btnNew) btnNew.addEventListener('click', () => openAccountModal(null));
  const btnBulk = document.getElementById('btn-acc-bulk');
  if (btnBulk) btnBulk.addEventListener('click', openBulkImportModal);

  async function renderActiveSection() {
    const el = document.getElementById('acc-content');
    if (activeSection === 'profile') {
      renderProfileSection(el);
    } else if (activeSection === 'reset') {
      await renderResetPasswordSection(el);
    } else if (activeSection === 'uuid') {
      renderRoleByUuidSection(el);
    } else if (activeSection === 'doan') {
      await renderDoanRoleQuickSection(el);
    } else if (activeSection === 'manage') {
      await renderManageUsersSection(el);
    } else if (activeSection === 'classes') {
      await renderManageClassesSection(el);
    }
  }

  // ---- SECTION 1: PROFILE & SELF PASSWORD CHANGE ----
  function renderProfileSection(el) {
    el.innerHTML = `
      <div class="form-grid" style="align-items:start">
        <div class="card">
          <div class="card-header"><h2 class="card-title">Thông tin tài khoản của bạn</h2></div>
          <div style="display:flex;flex-direction:column;gap:12px;font-size:0.92rem">
            <div><span style="color:var(--slate-500)">Họ và tên:</span> <strong>${App.esc(user.full_name)}</strong></div>
            <div><span style="color:var(--slate-500)">Tên đăng nhập:</span> <strong>@${App.esc(user.username)}</strong></div>
            <div>
              <span style="color:var(--slate-500)">Mã UUID định danh:</span><br />
              <div style="display:flex;align-items:center;gap:8px;margin-top:5px;flex-wrap:wrap">
                <span class="uuid-pill">${App.esc(user.uuid)}</span>
                <button class="btn btn-outline btn-xs" id="btn-copy-my-uuid">Sao chép UUID</button>
              </div>
            </div>
            <div><span style="color:var(--slate-500)">Lớp học:</span> <strong>${App.esc(user.class_name || 'Chưa gán lớp')}</strong></div>
            ${user.subject ? `<div><span style="color:var(--slate-500)">Bộ môn giảng dạy:</span> <strong>${App.esc(user.subject)}</strong></div>` : ''}
            ${user.study_team ? `<div><span style="color:var(--slate-500)">Đội tuyển đang học tập:</span> <span class="badge badge-indigo">${App.esc(user.study_team)}</span></div>` : ''}
            ${
              user.clubs && user.clubs.length > 0
                ? `<div>
                     <span style="color:var(--slate-500)">Câu lạc bộ đang tham gia:</span>
                     <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
                       ${user.clubs.map((c) => `<span class="club-pill">${App.esc(c.name)} • <strong>${App.esc(c.role)}</strong></span>`).join('')}
                     </div>
                   </div>`
                : ''
            }
            <div>
              <span style="color:var(--slate-500)">Chức vụ đang đảm nhận:</span>
              <div style="margin-top:6px">${App.renderRoleBadges(user.roles)}</div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h2 class="card-title">Đổi mật khẩu cá nhân</h2></div>
          <form id="self-pw-form">
            <div class="form-group">
              <label class="form-label">Mật khẩu hiện tại *</label>
              <input id="sp-old" type="password" class="input" required autocomplete="current-password" />
            </div>
            <div class="form-group">
              <label class="form-label">Mật khẩu mới (tối thiểu 6 ký tự) *</label>
              <input id="sp-new" type="password" class="input" required minlength="6" autocomplete="new-password" />
            </div>
            <div class="form-group">
              <label class="form-label">Nhập lại mật khẩu mới *</label>
              <input id="sp-new2" type="password" class="input" required minlength="6" autocomplete="new-password" />
            </div>
            <button type="submit" class="btn btn-primary">Cập nhật mật khẩu</button>
          </form>
        </div>
      </div>
    `;

    document.getElementById('btn-copy-my-uuid').addEventListener('click', () => {
      App.copyText(user.uuid, 'Đã sao chép mã UUID của bạn.');
    });

    document.getElementById('self-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newPw = document.getElementById('sp-new').value;
      const newPw2 = document.getElementById('sp-new2').value;
      if (newPw !== newPw2) {
        App.toast('Mật khẩu nhập lại không khớp.', 'error');
        return;
      }
      try {
        await App.api('/api/auth/change-password', {
          method: 'POST',
          body: {
            current_password: document.getElementById('sp-old').value,
            new_password: newPw,
          },
        });
        e.target.reset();
        App.toast('Đổi mật khẩu thành công!');
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });
  }

  // ---- SECTION 2: RESET PASSWORD FOR OTHERS ----
  async function renderResetPasswordSection(el) {
    const scopeNote = caps.isAdmin
      ? 'Bạn có quyền Admin: có thể cấp lại mật khẩu cho mọi tài khoản.'
      : caps.isModOrAbove
        ? 'Bạn có quyền Mod: có thể cấp lại mật khẩu cho tất cả tài khoản trừ Admin và Mod.'
        : caps.isTeacherOrAbove
          ? 'Bạn có quyền Giáo viên: có thể cấp lại mật khẩu cho học sinh, sao đỏ, bí thư và QTV Đoàn trường (không cấp lại cho Admin/Mod/GV khác).'
          : 'Bạn có quyền QTV Đoàn trường: chỉ có thể cấp lại mật khẩu cho học sinh (bao gồm Sao đỏ, Bí thư lớp).';

    el.innerHTML = `
      <div class="alert alert-emerald">${scopeNote}</div>
      <div class="filter-bar">
        <div class="filter-field">
          <label class="filter-label">Tìm tài khoản cần cấp lại mật khẩu</label>
          <input id="rp-search" class="input" type="search" placeholder="Nhập họ tên, tên đăng nhập, lớp hoặc mã UUID..." />
        </div>
      </div>
      <div id="rp-table"><div class="empty-state">Đang tải danh sách...</div></div>
    `;

    async function loadList() {
      const q = document.getElementById('rp-search').value.trim();
      const data = await App.api(`/api/accounts?mode=reset&search=${encodeURIComponent(q)}`);
      const users = (data.users || []).filter((u) => u.id !== user.id && u.can_reset_password);
      const wrap = document.getElementById('rp-table');
      if (users.length === 0) {
        wrap.innerHTML = '<div class="empty-state"><h3>Không tìm thấy tài khoản phù hợp</h3></div>';
        return;
      }
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Họ và tên</th>
                <th>Tên đăng nhập</th>
                <th>Lớp</th>
                <th>Chức vụ</th>
                <th style="text-align:right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${users
                .map(
                  (u) => `
                <tr>
                  <td><strong>${App.esc(u.full_name)}</strong></td>
                  <td>@${App.esc(u.username)}</td>
                  <td>${App.esc(u.class_name || '—')}</td>
                  <td>${App.renderRoleBadges(u.roles)}</td>
                  <td style="text-align:right">
                    <button class="btn btn-amber btn-xs btn-do-reset" data-id="${u.id}" data-name="${App.esc(u.full_name)}">Cấp mật khẩu mới</button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
      wrap.querySelectorAll('.btn-do-reset').forEach((b) => {
        b.addEventListener('click', () => openResetModal(Number(b.dataset.id), b.dataset.name));
      });
    }

    let timer;
    document.getElementById('rp-search').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(loadList, 200);
    });
    await loadList();
  }

  // ---- SECTION 3: ROLE BY UUID (Admin / Mod / QTV Đoàn trường for Sao đỏ & Bí thư) ----
  function renderRoleByUuidSection(el) {
    const assignableRoles = caps.isAdmin
      ? allRoles
      : caps.isModOrAbove
        ? allRoles.filter((r) => r.key !== 'admin' && r.key !== 'mod')
        : allRoles.filter((r) => r.key === 'sao_do' || r.key === 'bi_thu');

    const allSubjects = (App.state.bootstrap && App.state.bootstrap.subjects) || [];

    el.innerHTML = `
      <div class="card" style="max-width:780px">
        <div class="card-header">
          <h2 class="card-title">${caps.canManageAccounts ? 'Thay đổi vai trò nhanh bằng mã UUID' : 'Cấp / gỡ chức vụ Sao đỏ &amp; Bí thư lớp (QTV Đoàn trường)'}</h2>
        </div>
        <p style="margin-top:0;color:var(--slate-600);font-size:0.89rem">
          Dán mã UUID của học sinh/người dùng để xem thông tin hiện tại và thêm hoặc gỡ chức vụ ngay lập tức.
          ${
            caps.isAdmin
              ? '<strong>Bạn là Admin</strong> nên có thể cấp/gỡ tất cả chức vụ kể cả Admin và Mod.'
              : caps.isModOrAbove
                ? '<strong>Lưu ý:</strong> Chỉ Admin mới được cấp hoặc gỡ quyền Admin và Mod.'
                : '<strong>Quyền QTV Đoàn trường:</strong> Bạn có thể thêm hoặc gỡ chức vụ <strong>Sao đỏ</strong> và <strong>Bí thư lớp</strong> cho học sinh.'
          }
        </p>

        <div class="form-group">
          <label class="form-label">Mã UUID tài khoản *</label>
          <div style="display:flex;gap:8px">
            <input id="ru-uuid" class="input" placeholder="VD: 550e8400-e29b-41d4-a716-446655440000" />
            <button type="button" class="btn btn-outline" id="ru-lookup">Tra cứu</button>
          </div>
        </div>

        <div id="ru-preview"></div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Chọn chức vụ muốn thêm hoặc gỡ *</label>
            <select id="ru-role" class="select">
              ${assignableRoles.map((r) => `<option value="${App.esc(r.key)}">${App.esc(r.label)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Cập nhật lớp học (nếu là học sinh / bí thư)</label>
            <select id="ru-class" class="select">${App.renderClassOptions('', true, '-- Giữ nguyên lớp hiện tại --')}</select>
          </div>
          ${
            caps.canManageAccounts
              ? `<div class="form-group full">
                   <label class="form-label">Bộ môn giảng dạy (có thể chọn nhiều môn nếu cấp vai trò Giáo viên)</label>
                   <div class="role-checkbox-grid">
                     ${allSubjects
                       .map(
                         (s) => `
                       <label class="role-check-item">
                         <input type="checkbox" class="ru-subj-cb" value="${App.esc(s)}" />
                         <span>${App.esc(s)}</span>
                       </label>
                     `
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
        </div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
          <button type="button" class="btn btn-primary" id="ru-add">+ Thêm quyền này</button>
          <button type="button" class="btn btn-soft-danger" id="ru-remove">&minus; Gỡ quyền này</button>
        </div>
      </div>
    `;

    async function doLookup() {
      const uuid = document.getElementById('ru-uuid').value.trim();
      const box = document.getElementById('ru-preview');
      if (!uuid) {
        box.innerHTML = '';
        return;
      }
      try {
        const data = await App.api(`/api/accounts/lookup?uuid=${encodeURIComponent(uuid)}`);
        const u = data.user;
        box.innerHTML = `
          <div class="alert alert-emerald">
            <div><strong>${App.esc(u.full_name)}</strong> (@${App.esc(u.username)}) ${u.class_name ? `• Lớp ${App.esc(u.class_name)}` : ''}</div>
            <div style="margin-top:6px">Quyền hiện tại: ${App.renderRoleBadges(u.roles)}</div>
          </div>
        `;
      } catch (err) {
        box.innerHTML = `<div class="alert alert-rose">${App.esc(err.message)}</div>`;
      }
    }

    async function submitRole(action) {
      const uuid = document.getElementById('ru-uuid').value.trim();
      const role = document.getElementById('ru-role').value;
      const cls = document.getElementById('ru-class').value;
      const checkedSubjs = Array.from(document.querySelectorAll('.ru-subj-cb:checked')).map((cb) => cb.value);
      if (!uuid) {
        App.toast('Vui lòng nhập mã UUID.', 'error');
        return;
      }
      try {
        const payload = { uuid, role, action };
        if (cls) payload.class_name = cls;
        if (checkedSubjs.length > 0) payload.subjects = checkedSubjs;
        const data = await App.api('/api/accounts/role-by-uuid', { method: 'POST', body: payload });
        App.toast(action === 'add' ? 'Đã thêm chức vụ thành công!' : 'Đã gỡ chức vụ thành công!');
        const u = data.user;
        if (u.id === user.id) {
          await App.refreshBootstrap();
          App.renderHeaderAndFooter();
        }
        document.getElementById('ru-preview').innerHTML = `
          <div class="alert alert-emerald">
            <div><strong>${App.esc(u.full_name)}</strong> (@${App.esc(u.username)}) ${u.class_name ? `• Lớp ${App.esc(u.class_name)}` : ''}${u.subject ? ` • BM: ${App.esc(u.subject)}` : ''}</div>
            <div style="margin-top:6px">Quyền mới: ${App.renderRoleBadges(u.roles)}</div>
          </div>
        `;
      } catch (err) {
        App.toast(err.message, 'error');
      }
    }

    document.getElementById('ru-lookup').addEventListener('click', doLookup);
    document.getElementById('ru-add').addEventListener('click', () => submitRole('add'));
    document.getElementById('ru-remove').addEventListener('click', () => submitRole('remove'));
  }

  // ---- SECTION 3B: QUICK DOAN ROLE LIST FOR QTV ĐOÀN TRƯỜNG ----
  async function renderDoanRoleQuickSection(el) {
    el.innerHTML = `
      <div class="alert alert-emerald">
        <strong>Quyền Quản trị viên Đoàn trường:</strong> Tìm học sinh theo lớp hoặc tên rồi bấm nút để thêm/gỡ nhanh chức vụ <strong>Sao đỏ</strong> hoặc <strong>Bí thư lớp</strong>.
      </div>
      <div class="filter-bar">
        <div class="filter-field compact">
          <label class="filter-label">Lọc theo lớp</label>
          <select id="dq-class" class="select">${App.renderClassOptions('', true, 'Tất cả lớp')}</select>
        </div>
        <div class="filter-field">
          <label class="filter-label">Tìm học sinh</label>
          <input id="dq-search" class="input" type="search" placeholder="Họ tên, tên đăng nhập hoặc UUID..." />
        </div>
      </div>
      <div id="dq-table"><div class="empty-state">Đang tải danh sách...</div></div>
    `;

    async function loadDoanList() {
      const qs = new URLSearchParams({
        class_name: document.getElementById('dq-class').value,
        search: document.getElementById('dq-search').value.trim(),
      });
      const data = await App.api(`/api/accounts?${qs}`);
      const list = (data.users || []).filter((u) => u.can_manage_doan_roles);
      const wrap = document.getElementById('dq-table');
      if (list.length === 0) {
        wrap.innerHTML = '<div class="empty-state"><h3>Không tìm thấy tài khoản phù hợp</h3></div>';
        return;
      }
      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Họ tên</th>
                <th>Lớp</th>
                <th>Chức vụ hiện tại</th>
                <th style="text-align:right">Gán nhanh Sao đỏ / Bí thư</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((u) => {
                  const isSD = u.roles.includes('sao_do');
                  const isBT = u.roles.includes('bi_thu');
                  return `
                    <tr>
                      <td>
                        <strong>${App.esc(u.full_name)}</strong>
                        <div style="font-size:0.76rem;color:var(--slate-500)">@${App.esc(u.username)}</div>
                      </td>
                      <td>${App.esc(u.class_name || '—')}</td>
                      <td>${App.renderRoleBadges(u.roles)}</td>
                      <td style="text-align:right;white-space:nowrap">
                        <button class="btn ${isSD ? 'btn-soft-danger' : 'btn-amber'} btn-xs btn-dq-toggle" data-uuid="${App.esc(u.uuid)}" data-role="sao_do" data-act="${isSD ? 'remove' : 'add'}">
                          ${isSD ? 'Gỡ Sao đỏ' : '+ Sao đỏ'}
                        </button>
                        <button class="btn ${isBT ? 'btn-soft-danger' : 'btn-primary'} btn-xs btn-dq-toggle" data-uuid="${App.esc(u.uuid)}" data-role="bi_thu" data-act="${isBT ? 'remove' : 'add'}">
                          ${isBT ? 'Gỡ Bí thư' : '+ Bí thư lớp'}
                        </button>
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
      wrap.querySelectorAll('.btn-dq-toggle').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await App.api('/api/accounts/role-by-uuid', {
              method: 'POST',
              body: { uuid: b.dataset.uuid, role: b.dataset.role, action: b.dataset.act },
            });
            App.toast('Đã cập nhật chức vụ thành công!');
            await loadDoanList();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });
    }

    document.getElementById('dq-class').addEventListener('change', loadDoanList);
    let timer;
    document.getElementById('dq-search').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(loadDoanList, 200);
    });
    await loadDoanList();
  }

  // ---- SECTION 4: FULL ACCOUNT DIRECTORY (ADMIN / MOD) ----
  async function renderManageUsersSection(el) {
    el.innerHTML = `
      <div class="filter-bar">
        <div class="filter-field compact">
          <label class="filter-label">Lọc theo chức vụ</label>
          <select id="mu-role" class="select">
            <option value="">Tất cả chức vụ</option>
            ${allRoles.map((r) => `<option value="${App.esc(r.key)}">${App.esc(r.label)}</option>`).join('')}
          </select>
        </div>
        <div class="filter-field compact">
          <label class="filter-label">Lọc theo lớp</label>
          <select id="mu-class" class="select">${App.renderClassOptions('', true, 'Tất cả lớp')}</select>
        </div>
        <div class="filter-field">
          <label class="filter-label">Tìm kiếm tài khoản</label>
          <input id="mu-search" class="input" type="search" placeholder="Họ tên, tên đăng nhập hoặc mã UUID..." />
        </div>
      </div>
      <div id="mu-table"><div class="empty-state">Đang tải danh sách tài khoản...</div></div>
    `;

    let usersCache = [];

    async function loadUsers() {
      const qs = new URLSearchParams({
        role: document.getElementById('mu-role').value,
        class_name: document.getElementById('mu-class').value,
        search: document.getElementById('mu-search').value.trim(),
      });
      const data = await App.api(`/api/accounts?${qs}`);
      usersCache = data.users || [];
      const wrap = document.getElementById('mu-table');
      if (usersCache.length === 0) {
        wrap.innerHTML = '<div class="empty-state"><h3>Chưa có tài khoản phù hợp</h3></div>';
        return;
      }

      wrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Họ tên &amp; Tài khoản</th>
                <th>Mã UUID</th>
                <th>Lớp / Bộ môn</th>
                <th>Chức vụ</th>
                <th style="text-align:right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              ${usersCache
                .map(
                  (u) => `
                <tr>
                  <td>
                    <div style="font-weight:700">${App.esc(u.full_name)}</div>
                    <div style="font-size:0.78rem;color:var(--slate-500)">@${App.esc(u.username)}</div>
                  </td>
                  <td>
                    <button class="uuid-pill btn-copy-u" data-uuid="${App.esc(u.uuid)}" title="Bấm để sao chép toàn bộ UUID" style="cursor:pointer">
                      ${App.esc(u.uuid.slice(0, 13))}… 📋
                    </button>
                  </td>
                  <td style="font-size:0.84rem">
                    ${u.class_name ? `<div>Lớp <strong>${App.esc(u.class_name)}</strong></div>` : ''}
                    ${u.subject ? `<div style="color:var(--emerald-800)">BM: ${App.esc(u.subject)}</div>` : ''}
                    ${!u.class_name && !u.subject ? '<span style="color:var(--slate-400)">—</span>' : ''}
                  </td>
                  <td>${App.renderRoleBadges(u.roles)}</td>
                  <td style="text-align:right;white-space:nowrap">
                    ${u.can_manage ? `<button class="btn btn-outline btn-xs btn-edit-u" data-id="${u.id}">Sửa</button>` : ''}
                    ${u.can_reset_password && u.id !== user.id ? `<button class="btn btn-amber btn-xs btn-rst-u" data-id="${u.id}" data-name="${App.esc(u.full_name)}">Đặt lại MK</button>` : ''}
                    ${u.can_manage && u.id !== user.id ? `<button class="btn btn-soft-danger btn-xs btn-del-u" data-id="${u.id}" data-name="${App.esc(u.full_name)}">Xoá</button>` : ''}
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      wrap.querySelectorAll('.btn-copy-u').forEach((b) => {
        b.addEventListener('click', () => App.copyText(b.dataset.uuid, `Đã sao chép UUID: ${b.dataset.uuid}`));
      });
      wrap.querySelectorAll('.btn-edit-u').forEach((b) => {
        b.addEventListener('click', () => {
          const found = usersCache.find((x) => x.id === Number(b.dataset.id));
          if (found) openAccountModal(found, loadUsers);
        });
      });
      wrap.querySelectorAll('.btn-rst-u').forEach((b) => {
        b.addEventListener('click', () => openResetModal(Number(b.dataset.id), b.dataset.name));
      });
      wrap.querySelectorAll('.btn-del-u').forEach((b) => {
        b.addEventListener('click', async () => {
          if (!confirm(`Xoá vĩnh viễn tài khoản "${b.dataset.name}"?`)) return;
          try {
            await App.api(`/api/accounts/${b.dataset.id}`, { method: 'DELETE' });
            App.toast('Đã xoá tài khoản.');
            await loadUsers();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });
    }

    document.getElementById('mu-role').addEventListener('change', loadUsers);
    document.getElementById('mu-class').addEventListener('change', loadUsers);
    let timer;
    document.getElementById('mu-search').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(loadUsers, 220);
    });
    await loadUsers();
  }

  // ---- SECTION 5: DYNAMIC CLASSES MANAGEMENT (ADMIN ONLY) ----
  async function renderManageClassesSection(el) {
    el.innerHTML = `
      <div class="card" style="margin-bottom:18px">
        <div class="card-header"><h2 class="card-title">Thêm lớp học mới (Chỉ Admin)</h2></div>
        <div class="form-grid" style="align-items:end">
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label">Khối lớp *</label>
            <select id="mc-grade" class="select">
              <option value="10">Khối 10</option>
              <option value="11">Khối 11</option>
              <option value="12">Khối 12</option>
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label class="form-label">Tên lớp mới *</label>
            <div style="display:flex;gap:8px">
              <input id="mc-name" class="input" placeholder="VD: 10 Anh 1, 11 Toán Lý..." maxlength="40" />
              <button type="button" class="btn btn-primary" id="mc-add-btn">+ Thêm lớp</button>
            </div>
          </div>
        </div>
      </div>
      <div id="mc-list"><div class="empty-state">Đang tải danh sách lớp học...</div></div>
    `;

    async function loadClasses() {
      const data = await App.api('/api/classes');
      const list = data.classes || [];
      const wrap = document.getElementById('mc-list');

      let html = '';
      for (const g of [10, 11, 12]) {
        const gList = list.filter((c) => c.grade === g);
        html += `
          <section class="grade-section">
            <div class="grade-heading">
              <h2>Khối ${g}</h2>
              <span class="badge badge-amber">${gList.length} lớp</span>
            </div>
            <div class="duty-grid">
              ${gList
                .map(
                  (c) => `
                <div class="duty-card">
                  <div class="duty-card-head">
                    <span class="duty-class-name">${App.esc(c.name)}</span>
                    <span class="badge badge-emerald tabular">${c.student_count} thành viên</span>
                  </div>
                  <div style="display:flex;justify-content:flex-end">
                    <button class="btn btn-soft-danger btn-xs btn-del-cls" data-id="${c.id}" data-name="${App.esc(c.name)}" data-cnt="${c.student_count}">Xoá lớp</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </section>
        `;
      }
      wrap.innerHTML = html;

      wrap.querySelectorAll('.btn-del-cls').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const cnt = Number(btn.dataset.cnt) || 0;
          const warn = cnt > 0 ? `\nLưu ý: Hiện có ${cnt} tài khoản thuộc lớp này sẽ được gỡ tên lớp.` : '';
          if (!confirm(`Xoá lớp "${btn.dataset.name}" khỏi hệ thống?${warn}`)) return;
          try {
            await App.api(`/api/classes/${btn.dataset.id}`, { method: 'DELETE' });
            await App.refreshBootstrap();
            App.toast(`Đã xoá lớp ${btn.dataset.name}.`);
            await loadClasses();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });
    }

    document.getElementById('mc-add-btn').addEventListener('click', async () => {
      const name = document.getElementById('mc-name').value.trim();
      const grade = Number(document.getElementById('mc-grade').value);
      if (!name) {
        App.toast('Vui lòng nhập tên lớp học.', 'error');
        return;
      }
      try {
        await App.api('/api/classes', { method: 'POST', body: { name, grade } });
        document.getElementById('mc-name').value = '';
        await App.refreshBootstrap();
        App.toast(`Đã thêm lớp ${name} vào Khối ${grade}!`);
        await loadClasses();
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });

    await loadClasses();
  }

  function openResetModal(targetId, targetName) {
    App.openModal({
      title: `Cấp lại mật khẩu cho ${targetName}`,
      bodyHtml: `
        <div class="alert alert-amber">Các phiên đăng nhập cũ của tài khoản này sẽ tự động bị đăng xuất sau khi đặt mật khẩu mới.</div>
        <div class="form-group">
          <label class="form-label">Mật khẩu mới (tối thiểu 6 ký tự) *</label>
          <input id="rm-pw" type="password" class="input" minlength="6" placeholder="Nhập mật khẩu tạm thời..." />
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="rm-cancel">Huỷ</button>
        <button class="btn btn-primary" id="rm-save">Cấp mật khẩu mới</button>
      `,
      onMount({ close }) {
        document.getElementById('rm-cancel').addEventListener('click', close);
        document.getElementById('rm-save').addEventListener('click', async () => {
          try {
            await App.api(`/api/accounts/${targetId}/reset-password`, {
              method: 'POST',
              body: { new_password: document.getElementById('rm-pw').value },
            });
            App.toast(`Đã cấp lại mật khẩu cho ${targetName}.`);
            close();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openAccountModal(existing = null, onDone = null) {
    const selectedRoles = new Set(existing ? existing.roles : ['hoc_sinh']);
    const visibleRoles = allRoles.filter((r) => caps.isAdmin || (r.key !== 'admin' && r.key !== 'mod'));
    const defaultSubjects = (App.state.bootstrap && App.state.bootstrap.subjects) || [];
    const existingSubjects = existing ? (Array.isArray(existing.subjects) ? existing.subjects : existing.subject ? [existing.subject] : []) : [];
    const selectedSubjectsSet = new Set(existingSubjects);
    const extraCustomSubjects = existingSubjects.filter((s) => !defaultSubjects.includes(s)).join(', ');

    App.openModal({
      title: existing ? `Chỉnh sửa tài khoản @${existing.username}` : 'Tạo tài khoản mới',
      wide: true,
      bodyHtml: `
        <div class="form-grid">
          ${
            !existing
              ? `<div class="form-group">
                   <label class="form-label">Tên đăng nhập *</label>
                   <input id="af-user" class="input" placeholder="VD: hs_10toantin_01" />
                 </div>
                 <div class="form-group">
                   <label class="form-label">Mật khẩu ban đầu (tối thiểu 6 ký tự) *</label>
                   <input id="af-pass" type="password" class="input" placeholder="Nhập mật khẩu..." />
                 </div>`
              : ''
          }
          <div class="form-group ${existing ? 'full' : ''}">
            <label class="form-label">Họ và tên *</label>
            <input id="af-name" class="input" value="${App.esc(existing ? existing.full_name : '')}" placeholder="VD: Nguyễn Minh Anh" />
          </div>
          <div class="form-group">
            <label class="form-label">Lớp học (cho học sinh / sao đỏ / bí thư)</label>
            <select id="af-class" class="select">${App.renderClassOptions(existing ? existing.class_name : '', true, '-- Không gán lớp --')}</select>
          </div>
          <div class="form-group full">
            <label class="form-label">Chức vụ (có thể chọn nhiều chức vụ cùng lúc) *</label>
            <div class="role-checkbox-grid">
              ${visibleRoles
                .map(
                  (r) => `
                <label class="role-check-item">
                  <input type="checkbox" class="af-role-cb" value="${App.esc(r.key)}" ${selectedRoles.has(r.key) ? 'checked' : ''} />
                  <span>${App.esc(r.label)}</span>
                </label>
              `
                )
                .join('')}
            </div>
          </div>
          <div class="form-group full">
            <label class="form-label">Các bộ môn giảng dạy (có thể chọn nhiều bộ môn cho Giáo viên)</label>
            <div class="role-checkbox-grid">
              ${defaultSubjects
                .map(
                  (s) => `
                <label class="role-check-item">
                  <input type="checkbox" class="af-subj-cb" value="${App.esc(s)}" ${selectedSubjectsSet.has(s) ? 'checked' : ''} />
                  <span>${App.esc(s)}</span>
                </label>
              `
                )
                .join('')}
            </div>
            <input id="af-custom-subj" class="input" style="margin-top:8px" value="${App.esc(extraCustomSubjects)}" placeholder="Hoặc nhập thêm bộ môn khác (cách nhau bởi dấu phẩy, VD: Tiếng Pháp, STEM)..." />
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="af-cancel">Huỷ</button>
        <button class="btn btn-primary" id="af-save">${existing ? 'Lưu thay đổi' : 'Tạo tài khoản'}</button>
      `,
      onMount({ close }) {
        document.getElementById('af-cancel').addEventListener('click', close);
        document.getElementById('af-save').addEventListener('click', async () => {
          const roles = Array.from(document.querySelectorAll('.af-role-cb:checked')).map((cb) => cb.value);
          const checkedSubjects = Array.from(document.querySelectorAll('.af-subj-cb:checked')).map((cb) => cb.value);
          const extraSubjects = document
            .getElementById('af-custom-subj')
            .value.split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const subjects = Array.from(new Set([...checkedSubjects, ...extraSubjects]));

          const payload = {
            full_name: document.getElementById('af-name').value.trim(),
            class_name: document.getElementById('af-class').value,
            subjects,
            roles,
          };
          if (!existing) {
            payload.username = document.getElementById('af-user').value.trim();
            payload.password = document.getElementById('af-pass').value;
          }
          try {
            if (existing) {
              await App.api(`/api/accounts/${existing.id}`, { method: 'PUT', body: payload });
              App.toast('Đã cập nhật tài khoản.');
              if (existing.id === user.id) {
                await App.refreshBootstrap();
                App.renderHeaderAndFooter();
              }
            } else {
              await App.api('/api/accounts', { method: 'POST', body: payload });
              App.toast('Đã tạo tài khoản mới kèm mã UUID riêng.');
            }
            close();
            if (onDone) await onDone();
            else await renderActiveSection();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openBulkImportModal() {
    App.openModal({
      title: 'Nhập nhanh nhiều tài khoản học sinh',
      wide: true,
      bodyHtml: `
        <div class="alert alert-emerald">
          Mỗi dòng theo định dạng: <code>tên_đăng_nhập, Họ và tên, Tên lớp, Mật khẩu</code><br />
          Ví dụ:<br />
          <code>hs10tl1_01, Nguyễn Văn An, 10 Toán Lý 1, 123456</code><br />
          <code>hs10tl1_02, Trần Thị Bình, 10 Toán Lý 1, 123456</code>
        </div>
        <div class="form-group">
          <label class="form-label">Danh sách tài khoản (tối đa 200 dòng)</label>
          <textarea id="bi-text" class="textarea" rows="8" placeholder="hs10c1_01, Lê Minh Khôi, 10C1, 123456"></textarea>
        </div>
        <div id="bi-result"></div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="bi-cancel">Đóng</button>
        <button class="btn btn-primary" id="bi-run">Tạo hàng loạt</button>
      `,
      onMount({ close }) {
        document.getElementById('bi-cancel').addEventListener('click', close);
        document.getElementById('bi-run').addEventListener('click', async () => {
          const lines = document
            .getElementById('bi-text')
            .value.split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const items = lines.map((line) => {
            const parts = line.split(',').map((s) => s.trim());
            return {
              username: parts[0] || '',
              full_name: parts[1] || '',
              class_name: parts[2] || '',
              password: parts[3] || '',
              roles: ['hoc_sinh'],
            };
          });
          try {
            const res = await App.api('/api/accounts/bulk', { method: 'POST', body: { items } });
            document.getElementById('bi-result').innerHTML = `
              <div class="alert alert-emerald">Đã tạo thành công <strong>${res.createdCount}</strong> tài khoản.</div>
              ${
                res.errors && res.errors.length > 0
                  ? `<div class="alert alert-rose">${res.errors.map((e) => App.esc(e)).join('<br />')}</div>`
                  : ''
              }
            `;
            if (res.createdCount > 0) await renderActiveSection();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  await renderActiveSection();
};
