'use strict';

// =========================================================================
// MAIN APP SHELL: Navigation Bar (with dropdowns & Guest badge), Router & Boot
// =========================================================================

// access:
// - 'guest_ok': viewable by auto-created Guest ('khach') AND members
// - 'member': STRICTLY requires a real school account (hoc_sinh+); 'khach' is blocked
const ROUTES = {
  '/': { title: 'Bảng tin', view: 'news', access: 'guest_ok' },
  '/thong-tin': { title: 'Bảng tin', view: 'news', access: 'guest_ok' },
  '/tuyen-sinh': { title: 'Thông tin tuyển sinh', view: 'admissions', access: 'guest_ok' },
  '/giao-vien': { title: 'Giới thiệu giáo viên', view: 'teachers', access: 'guest_ok' },
  '/noi-quy': { title: 'Nội quy & Biểu điểm', view: 'rules', access: 'guest_ok' },
  '/dang-nhap': { title: 'Đăng nhập', view: 'login', access: 'guest_ok' },
  '/thoi-khoa-bieu': { title: 'Thời khoá biểu', view: 'timetable', access: 'guest_ok' },
  '/tai-lieu': { title: 'Kho tài liệu', view: 'documents', access: 'member' },
  '/vi-pham': { title: 'Quản lý vi phạm', view: 'violations', access: 'member' },
  '/xep-hang': { title: 'Bảng xếp hạng lớp', view: 'rankings', access: 'member' },
  '/phan-cong-truc-tuan': { title: 'Phân công trực tuần', view: 'duty', access: 'member' },
  '/tai-khoan': { title: 'Quản lý tài khoản', view: 'accounts', access: 'member' },
};

App.refreshBootstrap = async function refreshBootstrap() {
  const data = await App.api('/api/bootstrap');
  App.state.bootstrap = data;
  App.state.user = data.user || null;
  App.state.caps = data.capabilities || {};
  return data;
};

App.navigate = function navigate(url, replace = false) {
  const target = new URL(url, window.location.origin);
  const full = target.pathname + target.search;
  if (replace) {
    window.history.replaceState({}, '', full);
  } else if (full !== window.location.pathname + window.location.search) {
    window.history.pushState({}, '', full);
  }
  App.renderRoute();
};

App.renderHeaderAndFooter = function renderHeaderAndFooter() {
  const path = normalizePath(window.location.pathname);
  const user = App.state.user;
  const isMember = Boolean(App.state.caps && App.state.caps.isMember);
  const isGuest = !isMember;
  const schoolCode = App.SCHOOL || (App.state.bootstrap && App.state.bootstrap.school.code) || 'CNHB';
  const schoolDomain = (App.state.bootstrap && App.state.bootstrap.school.domain) || 'cnhb.edu.vn';

  const infoPaths = ['/', '/thong-tin', '/tuyen-sinh', '/giao-vien'];
  const isInfoActive = infoPaths.includes(path) || path.startsWith('/post/');
  const compPaths = ['/xep-hang', '/vi-pham', '/noi-quy', '/phan-cong-truc-tuan'];
  const lockBadge = isMember ? '' : '<span class="dropdown-meta">🔒 Nội bộ</span>';

  const header = document.getElementById('site-header');
  header.innerHTML = `
    <div class="nav-inner">
      <a href="/thong-tin" data-link class="brand-link">
        <div class="brand-emblem" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M12 2.5L4 6v5.8c0 4.9 3.4 9.2 8 10.7 4.6-1.5 8-5.8 8-10.7V6l-8-3.5z" stroke="#fbbf24" stroke-width="1.8" fill="rgba(251,191,36,0.14)"/>
            <path d="M8.5 11.2L12 9.4l3.5 1.8v4.3L12 13.8l-3.5 1.7v-4.3z" fill="#ffffff"/>
            <circle cx="12" cy="6.8" r="1.3" fill="#fbbf24"/>
          </svg>
        </div>
        <div class="brand-text">
          <span class="brand-code">${App.esc(schoolCode)}</span>
          <span class="brand-sub">Cổng thông tin nhà trường</span>
        </div>
      </a>

      <nav class="nav-links" id="main-nav-links" aria-label="Điều hướng chính">
        <div class="nav-item" data-dropdown>
          <button type="button" class="nav-dropdown-btn ${isInfoActive ? 'active' : ''}" aria-expanded="false">
            Thông tin
            <svg class="nav-chevron" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd"/></svg>
          </button>
          <div class="dropdown-panel">
            <a href="/thong-tin" data-link class="dropdown-link ${path === '/' || path === '/thong-tin' ? 'active' : ''}">
              <span>Bảng tin nhà trường</span>
            </a>
            <a href="/tuyen-sinh" data-link class="dropdown-link ${path === '/tuyen-sinh' ? 'active' : ''}">
              <span>Thông tin tuyển sinh</span>
            </a>
            <a href="/giao-vien" data-link class="dropdown-link ${path === '/giao-vien' ? 'active' : ''}">
              <span>Giới thiệu giáo viên</span>
            </a>
          </div>
        </div>

        <div class="nav-item" data-dropdown>
          <button type="button" class="nav-dropdown-btn ${compPaths.includes(path) ? 'active' : ''}" aria-expanded="false">
            Thi đua
            <svg class="nav-chevron" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd"/></svg>
          </button>
          <div class="dropdown-panel">
            <a href="/xep-hang" data-link class="dropdown-link ${path === '/xep-hang' ? 'active' : ''}">
              <span>Bảng xếp hạng lớp</span>${lockBadge}
            </a>
            <a href="/vi-pham" data-link class="dropdown-link ${path === '/vi-pham' ? 'active' : ''}">
              <span>Khai báo &amp; Xét duyệt vi phạm</span>${lockBadge}
            </a>
            <a href="/noi-quy" data-link class="dropdown-link ${path === '/noi-quy' ? 'active' : ''}">
              <span>Nội quy &amp; Biểu điểm</span>
            </a>
            <div class="dropdown-divider"></div>
            <a href="/phan-cong-truc-tuan" data-link class="dropdown-link ${path === '/phan-cong-truc-tuan' ? 'active' : ''}">
              <span>Phân công trực tuần</span>${lockBadge}
            </a>
          </div>
        </div>

        <a href="/thoi-khoa-bieu" data-link class="nav-link ${path === '/thoi-khoa-bieu' ? 'active' : ''}">Thời khoá biểu</a>
        <a href="/tai-lieu" data-link class="nav-link ${path === '/tai-lieu' ? 'active' : ''}">Tài liệu${isGuest ? ' 🔒' : ''}</a>
        ${isMember ? `<a href="/tai-khoan" data-link class="nav-link ${path === '/tai-khoan' ? 'active' : ''}">Tài khoản</a>` : ''}
      </nav>

      <div class="nav-right">
        ${
          isMember
            ? `<div class="nav-item" data-dropdown>
                 <button type="button" class="user-pill-btn" aria-expanded="false">
                   <span class="user-avatar-chip">${App.esc(App.initials(user.full_name))}</span>
                   <span class="user-pill-name">${App.esc(user.full_name)}</span>
                 </button>
                 <div class="dropdown-panel align-right">
                   <div style="padding:8px 10px 6px">
                     <div style="font-weight:700;font-size:0.9rem;color:var(--slate-900)">${App.esc(user.full_name)}</div>
                     <div style="font-size:0.76rem;color:var(--slate-500);margin-bottom:6px">@${App.esc(user.username)}${user.class_name ? ` • ${App.esc(user.class_name)}` : ''}${user.subject ? ` • ${App.esc(user.subject)}` : ''}</div>
                     ${App.renderRoleBadges(user.roles)}
                   </div>
                   <div class="dropdown-divider"></div>
                   <a href="/tai-khoan" data-link class="dropdown-link">Quản lý tài khoản &amp; Mật khẩu</a>
                   <button type="button" class="dropdown-link" id="btn-logout" style="color:var(--rose-700)">Đăng xuất</button>
                 </div>
               </div>`
            : `${user && user.is_guest ? `<span class="guest-badge-pill" title="Tài khoản khách tự động: ${App.esc(user.username)}">Khách</span>` : ''}
               <a href="/dang-nhap" data-link class="btn btn-amber btn-sm">Đăng nhập</a>`
        }
        <button type="button" class="mobile-toggle" id="btn-mobile-menu" aria-label="Mở menu">&#9776;</button>
      </div>
    </div>
  `;

  const dropdownItems = header.querySelectorAll('[data-dropdown]');
  dropdownItems.forEach((item) => {
    const trigger = item.querySelector('button');
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !item.classList.contains('open');
      dropdownItems.forEach((other) => other.classList.remove('open'));
      item.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', String(willOpen));
    });
  });

  document.getElementById('btn-mobile-menu').addEventListener('click', () => {
    document.getElementById('main-nav-links').classList.toggle('mobile-open');
  });

  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      try {
        await App.api('/api/auth/logout', { method: 'POST', body: {} });
        await App.refreshBootstrap();
        App.toast('Đã đăng xuất (đang chuyển sang chế độ Khách).');
        App.navigate('/dang-nhap', true);
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });
  }

  document.getElementById('site-footer').innerHTML = `
    <div class="container footer-inner">
      <div><strong>${App.esc(schoolCode)}</strong> — Cổng thông tin điện tử nhà trường (${App.esc(schoolDomain)})</div>
      <div>Thời khoá biểu • Tài liệu • Bảng xếp hạng lớp • Thi đua &amp; Trực tuần</div>
    </div>
  `;
};

function normalizePath(p) {
  if (!p || p === '/') return '/';
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

App.renderRoute = async function renderRoute() {
  const path = normalizePath(window.location.pathname);
  App.state.currentPath = path;

  const needsSetup = Boolean(App.state.bootstrap && App.state.bootstrap.needsSetup);
  if (needsSetup && path !== '/dang-nhap') {
    window.history.replaceState({}, '', '/dang-nhap');
    return App.renderRoute();
  }

  const postMatch = path.match(/^\/post\/(\d+)$/);
  const route = ROUTES[path] || (postMatch ? { title: 'Bài viết', view: 'postDetail', access: 'guest_ok', params: { id: Number(postMatch[1]) } } : null);
  App.renderHeaderAndFooter();

  const main = document.getElementById('app-main');
  if (!route) {
    document.title = `Không tìm thấy trang — ${App.SCHOOL}`;
    main.innerHTML = `
      <div class="container page-body">
        <div class="empty-state">
          <h3>404 — Không tìm thấy trang yêu cầu</h3>
          <p>Đường dẫn <code>${App.esc(path)}</code> không tồn tại trên cổng thông tin.</p>
          <a href="/thong-tin" data-link class="btn btn-primary" style="margin-top:12px">Quay về Bảng tin</a>
        </div>
      </div>
    `;
    return;
  }

  if (route.access === 'member' && (!App.state.user || App.state.caps.isGuest)) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    const reason = App.state.caps.isGuest ? '&reason=guest' : '';
    window.history.replaceState({}, '', `/dang-nhap?next=${next}${reason}`);
    return App.renderRoute();
  }

  document.title = `${route.title} — ${App.SCHOOL}`;
  const viewFn = App.views[route.view];
  if (typeof viewFn === 'function') {
    try {
      await viewFn(main, route.params || {});
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        await App.refreshBootstrap();
        if (App.state.caps.isGuest || !App.state.user) {
          App.navigate(`/dang-nhap?next=${encodeURIComponent(path)}&reason=guest`, true);
          return;
        }
      }
      main.innerHTML = `
        <div class="container page-body">
          <div class="alert alert-rose">Không thể tải trang: ${App.esc(err.message)}</div>
        </div>
      `;
    }
  }
};

document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-dropdown]')) {
    document.querySelectorAll('[data-dropdown].open').forEach((d) => d.classList.remove('open'));
  }

  const link = e.target.closest('a[data-link]');
  if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && link.target !== '_blank') {
    e.preventDefault();
    document.querySelectorAll('[data-dropdown].open').forEach((d) => d.classList.remove('open'));
    App.navigate(link.getAttribute('href'));
  }
});

window.addEventListener('popstate', () => {
  App.renderRoute();
});

(async function boot() {
  try {
    const bootData = await App.refreshBootstrap();
    if (bootData.autoCreatedGuest) {
      App.toast('Chào mừng! Hệ thống đã tự tạo phiên Tài khoản Khách để bạn xem Thời khoá biểu, Bảng tin & Tuyển sinh.');
    }
    await App.renderRoute();
  } catch (err) {
    document.getElementById('app-main').innerHTML = `
      <div class="container page-body">
        <div class="alert alert-rose">Không kết nối được tới máy chủ: ${App.esc(err.message)}</div>
      </div>
    `;
  }
})();
