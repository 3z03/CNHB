'use strict';

// =========================================================================
// COMPETITION VIEWS: Vi phạm & Lịch sử, Bảng xếp hạng, Phân công trực tuần
// =========================================================================

// -------------------- 8. VI PHẠM (/vi-pham) --------------------
App.views.violations = async function renderViolations(container) {
  const caps = App.state.caps;
  const user = App.state.user;

  let currentStatus = 'all';
  let currentPage = 1;
  let rulesList = [];

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Thi đua nề nếp</div>
          <h1 class="hero-title">Khai báo & Xét duyệt vi phạm</h1>
          <p class="hero-desc">Quy trình minh bạch: Sao đỏ chụp ảnh ghi nhận &rarr; Bí thư lớp xác nhận học sinh (UUID) &rarr; QTV Đoàn trường xét duyệt &amp; lưu lịch sử thay đổi.</p>
        </div>
        <div class="hero-actions">
          ${caps.canReportViolation ? '<button class="btn btn-amber" id="btn-report-v">+ Báo cáo vi phạm (Sao đỏ)</button>' : ''}
          <a href="/noi-quy" data-link class="btn btn-hero-outline">Xem biểu điểm nội quy</a>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        ${
          !caps.canViewViolationReporter
            ? '<div class="alert alert-emerald"><strong>Bảo mật người báo cáo:</strong> Danh tính Sao đỏ khai báo vi phạm được ẩn danh tự động — chỉ tài khoản có vai trò <strong>QTV Đoàn trường</strong> mới xem được.</div>'
            : ''
        }
        <div class="tabs-bar" id="v-status-tabs"></div>

        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Lọc theo lớp</label>
            <select id="v-class" class="select">${App.renderClassOptions('', true, 'Tất cả các lớp')}</select>
          </div>
          <div class="filter-field">
            <label class="filter-label">Tìm kiếm</label>
            <input id="v-search" class="input" type="search" placeholder="Tên học sinh, mã UUID, loại lỗi, mô tả..." />
          </div>
        </div>

        <div id="v-list"><div class="empty-state">Đang tải danh sách vi phạm...</div></div>
        <div id="v-pager" style="display:flex;justify-content:center;gap:8px;margin-top:20px"></div>
      </div>
    </section>
  `;

  try {
    const rData = await App.api('/api/rules');
    rulesList = rData.rules || [];
  } catch {
    rulesList = [];
  }

  async function load() {
    const qs = new URLSearchParams({
      status: currentStatus,
      class_name: document.getElementById('v-class').value || 'all',
      search: document.getElementById('v-search').value.trim(),
      page: String(currentPage),
      limit: '18',
    });
    const data = await App.api(`/api/violations?${qs}`);
    renderTabs(data.countsByStatus || {});
    renderItems(data.items || []);
    renderPager(data.page || 1, data.totalPages || 1, data.total || 0);
  }

  function renderTabs(counts) {
    const defs = [
      { key: 'all', label: 'Tất cả' },
      { key: 'cho_nhan', label: 'Chờ bí thư nhận' },
      { key: 'cho_duyet', label: 'Chờ Đoàn duyệt' },
      { key: 'da_duyet', label: 'Đã duyệt' },
      { key: 'tu_choi', label: 'Từ chối' },
    ];
    const el = document.getElementById('v-status-tabs');
    el.innerHTML = defs
      .map(
        (d) => `
        <button class="tab-btn ${currentStatus === d.key ? 'active' : ''}" data-st="${d.key}">
          ${d.label} <span class="tab-count tabular">${counts[d.key] || 0}</span>
        </button>
      `
      )
      .join('');
    el.querySelectorAll('[data-st]').forEach((b) => {
      b.addEventListener('click', () => {
        currentStatus = b.dataset.st;
        currentPage = 1;
        load();
      });
    });
  }

  function renderItems(items) {
    const el = document.getElementById('v-list');
    if (items.length === 0) {
      el.innerHTML = `<div class="empty-state"><h3>Không có bản ghi vi phạm nào</h3><p>Chưa có báo cáo vi phạm phù hợp với bộ lọc hiện tại.</p></div>`;
      return;
    }

    el.innerHTML = `<div class="violation-list">${items
      .map((v) => {
        const st = App.statusMeta(v.status);
        return `
          <article class="violation-card">
            <div class="violation-img-wrap" data-v-lb="${App.esc(v.image_url)}" data-v-cap="${App.esc(v.violation_type_name)}">
              <img src="${App.esc(v.image_url)}" alt="Ảnh minh chứng vi phạm #${v.id}" loading="lazy" />
              <div class="violation-status-pin"><span class="badge ${st.cls}">${App.esc(st.label)}</span></div>
              <div class="violation-points-pin tabular">-${v.points_deducted} điểm</div>
            </div>
            <div class="violation-body">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <strong style="color:var(--emerald-950);font-size:1rem">${App.esc(v.violation_type_name)}</strong>
                <span class="badge badge-slate tabular">${App.esc(App.formatDate(v.violation_date))}</span>
              </div>
              <p style="margin:0;font-size:0.88rem;color:var(--slate-700)">${App.esc(v.description)}</p>
              <div style="font-size:0.82rem;color:var(--slate-600);display:flex;flex-direction:column;gap:3px;background:var(--slate-50);padding:9px 11px;border-radius:9px">
                <div><strong>Lớp:</strong> ${v.class_name ? `<span class="badge badge-emerald">${App.esc(v.class_name)}</span>` : '<em>Chưa xác định</em>'}</div>
                <div><strong>Học sinh:</strong> ${
                  v.student_name
                    ? `<strong>${App.esc(v.student_name)}</strong> <span class="uuid-pill" style="font-size:0.7rem">${App.esc(v.student_uuid.slice(0, 8))}…</span>`
                    : '<em>Chờ bí thư lớp nhận</em>'
                }</div>
                <div><strong>Sao đỏ báo cáo:</strong> ${App.esc(v.reported_by_name)}</div>
                ${v.claimed_by_name ? `<div><strong>Bí thư nhận:</strong> ${App.esc(v.claimed_by_name)}</div>` : ''}
                ${v.reviewed_by_name ? `<div><strong>Đoàn duyệt:</strong> ${App.esc(v.reviewed_by_name)}${v.review_note ? ` — "${App.esc(v.review_note)}"` : ''}</div>` : ''}
              </div>
              <div class="violation-actions">
                <button class="btn btn-outline btn-xs btn-v-detail" data-id="${v.id}">Chi tiết &amp; Lịch sử</button>
                ${
                  v.can_claim
                    ? `<button class="btn btn-primary btn-xs btn-v-claim" data-id="${v.id}">Nhận vi phạm</button>`
                    : ''
                }
                ${
                  v.can_review
                    ? `<button class="btn btn-amber btn-xs btn-v-review" data-id="${v.id}">${v.status === 'da_duyet' || v.status === 'tu_choi' ? 'Đổi quyết định' : 'Xét duyệt'}</button>`
                    : ''
                }
                ${
                  v.can_delete
                    ? `<button class="btn btn-soft-danger btn-xs btn-v-del" data-id="${v.id}">Xoá</button>`
                    : ''
                }
              </div>
            </div>
          </article>
        `;
      })
      .join('')}</div>`;

    el.querySelectorAll('[data-v-lb]').forEach((wrap) => {
      wrap.addEventListener('click', () => App.openLightbox(wrap.dataset.vLb, wrap.dataset.vCap));
    });
    el.querySelectorAll('.btn-v-detail').forEach((b) => b.addEventListener('click', () => openDetailModal(Number(b.dataset.id))));
    el.querySelectorAll('.btn-v-claim').forEach((b) => {
      const item = items.find((x) => x.id === Number(b.dataset.id));
      if (item) b.addEventListener('click', () => openClaimModal(item));
    });
    el.querySelectorAll('.btn-v-review').forEach((b) => {
      const item = items.find((x) => x.id === Number(b.dataset.id));
      if (item) b.addEventListener('click', () => openReviewModal(item));
    });
    el.querySelectorAll('.btn-v-del').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('Xoá vĩnh viễn bản ghi vi phạm này?')) return;
        try {
          await App.api(`/api/violations/${b.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá vi phạm.');
          await load();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  function renderPager(page, totalPages, total) {
    const el = document.getElementById('v-pager');
    if (totalPages <= 1) {
      el.innerHTML = total > 0 ? `<span style="font-size:0.83rem;color:var(--slate-500)">Tổng ${total} bản ghi</span>` : '';
      return;
    }
    el.innerHTML = `
      <button class="btn btn-outline btn-sm" id="vp-prev" ${page <= 1 ? 'disabled' : ''}>&larr; Trước</button>
      <span style="align-self:center;font-size:0.86rem;font-weight:600" class="tabular">Trang ${page} / ${totalPages} (${total} mục)</span>
      <button class="btn btn-outline btn-sm" id="vp-next" ${page >= totalPages ? 'disabled' : ''}>Sau &rarr;</button>
    `;
    document.getElementById('vp-prev').addEventListener('click', () => {
      currentPage = Math.max(1, page - 1);
      load();
    });
    document.getElementById('vp-next').addEventListener('click', () => {
      currentPage = Math.min(totalPages, page + 1);
      load();
    });
  }

  function openReportModal() {
    let photoData = '';
    const today = (App.state.bootstrap && App.state.bootstrap.today) || '';
    App.openModal({
      title: 'Báo cáo vi phạm mới (Sao đỏ)',
      wide: true,
      bodyHtml: `
        <div class="alert alert-amber">
          Bắt buộc điền loại lỗi, mô tả và <strong>chụp hoặc tải lên ảnh minh chứng</strong> để Bí thư lớp và Đoàn trường xác minh.
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Loại lỗi vi phạm *</label>
            <select id="vr-type" class="select">
              ${rulesList.map((r) => `<option value="${r.id}">${App.esc(r.name)} (-${r.points} điểm)</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Ngày xảy ra vi phạm</label>
            <input id="vr-date" type="date" class="input" value="${App.esc(today)}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Lớp nghi vấn vi phạm (để trống nếu chưa rõ lớp)</label>
            <select id="vr-class" class="select">${App.renderClassOptions('', true, '-- Chưa rõ lớp (để bí thư nhận diện) --')}</select>
          </div>
          <div class="form-group full">
            <label class="form-label">Mô tả chi tiết vi phạm *</label>
            <textarea id="vr-desc" class="textarea" rows="3" placeholder="VD: Đi muộn lúc 7h20 tại cổng chính, không đeo thẻ học sinh..."></textarea>
          </div>
          <div class="form-group full">
            <label class="form-label">Ảnh minh chứng (Bắt buộc) *</label>
            <input id="vr-img" type="file" accept="image/*" capture="environment" class="input" />
            <div id="vr-preview" style="margin-top:10px"></div>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="vr-cancel">Huỷ</button>
        <button class="btn btn-primary" id="vr-submit">Gửi báo cáo vi phạm</button>
      `,
      onMount({ close }) {
        document.getElementById('vr-img').addEventListener('change', async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          try {
            photoData = await App.compressImageFile(f, 1280, 0.85);
            document.getElementById('vr-preview').innerHTML = `<img src="${photoData}" style="max-height:200px;border-radius:10px;border:1px solid var(--border)" />`;
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
        document.getElementById('vr-cancel').addEventListener('click', close);
        document.getElementById('vr-submit').addEventListener('click', async () => {
          const payload = {
            violation_type_id: Number(document.getElementById('vr-type').value),
            violation_date: document.getElementById('vr-date').value,
            class_name: document.getElementById('vr-class').value,
            description: document.getElementById('vr-desc').value.trim(),
            image_data: photoData,
          };
          try {
            await App.api('/api/violations', { method: 'POST', body: payload });
            App.toast('Đã gửi báo cáo vi phạm thành công!');
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function openClaimModal(v) {
    const isHigher = caps.isQtvDoanOrAbove;
    const targetClass = isHigher ? v.class_name || '' : user.class_name || '';
    const qs = new URLSearchParams({ mode: 'claim' });
    if (targetClass) qs.set('class_name', targetClass);

    let students = [];
    try {
      const data = await App.api(`/api/accounts?${qs}`);
      students = (data.users || []).filter((u) => u.class_name);
    } catch (err) {
      App.toast(err.message, 'error');
      return;
    }

    App.openModal({
      title: `Nhận vi phạm #${v.id} — Xác định học sinh`,
      wide: true,
      bodyHtml: `
        <div class="alert alert-emerald">
          ${
            isHigher
              ? 'Bạn có quyền QTV Đoàn/Mod/Admin nên có thể gán học sinh thuộc bất kỳ lớp nào.'
              : `Bạn đang nhận vi phạm với tư cách <strong>Bí thư lớp ${App.esc(user.class_name)}</strong>. Chỉ hiển thị học sinh thuộc lớp ${App.esc(user.class_name)}.`
          }
        </div>
        <div style="display:flex;gap:14px;margin-bottom:16px;align-items:flex-start;flex-wrap:wrap">
          <img src="${App.esc(v.image_url)}" style="width:150px;height:110px;object-fit:cover;border-radius:10px;border:1px solid var(--border)" />
          <div style="flex:1;min-width:200px;font-size:0.88rem">
            <div><strong>Lỗi:</strong> ${App.esc(v.violation_type_name)} (-${v.points_deducted}đ)</div>
            <div><strong>Mô tả:</strong> ${App.esc(v.description)}</div>
            <div><strong>Lớp nghi vấn:</strong> ${App.esc(v.class_name || 'Chưa xác định')}</div>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Tìm nhanh theo tên hoặc UUID</label>
          <input id="vc-filter" class="input" placeholder="Gõ tên học sinh hoặc mã UUID..." />
        </div>
        <div class="form-group">
          <label class="form-label">Chọn học sinh vi phạm *</label>
          <select id="vc-student" class="select" size="6" style="height:auto">
            ${students
              .map(
                (s) =>
                  `<option value="${App.esc(s.uuid)}">${App.esc(s.full_name)} — Lớp ${App.esc(s.class_name)} — UUID: ${App.esc(s.uuid)}</option>`
              )
              .join('')}
          </select>
          ${students.length === 0 ? '<div class="form-hint" style="color:var(--rose-700)">Chưa có tài khoản học sinh nào trong lớp này. Hãy nhờ Admin tạo tài khoản học sinh và gán lớp trước.</div>' : ''}
        </div>
        <div class="form-group">
          <label class="form-label">Ghi chú của Bí thư (tuỳ chọn)</label>
          <input id="vc-note" class="input" placeholder="VD: Đã nhắc nhở học sinh..." />
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="vc-cancel">Huỷ</button>
        <button class="btn btn-primary" id="vc-submit" ${students.length === 0 ? 'disabled' : ''}>Xác nhận nhận vi phạm</button>
      `,
      onMount({ close }) {
        const sel = document.getElementById('vc-student');
        document.getElementById('vc-filter').addEventListener('input', (e) => {
          const q = e.target.value.trim().toLowerCase();
          const filtered = students.filter(
            (s) =>
              s.full_name.toLowerCase().includes(q) ||
              s.uuid.toLowerCase().includes(q) ||
              s.username.toLowerCase().includes(q) ||
              s.class_name.toLowerCase().includes(q)
          );
          sel.innerHTML = filtered
            .map(
              (s) =>
                `<option value="${App.esc(s.uuid)}">${App.esc(s.full_name)} — Lớp ${App.esc(s.class_name)} — UUID: ${App.esc(s.uuid)}</option>`
            )
            .join('');
        });
        document.getElementById('vc-cancel').addEventListener('click', close);
        document.getElementById('vc-submit').addEventListener('click', async () => {
          const uuid = sel.value;
          if (!uuid) {
            App.toast('Vui lòng chọn một học sinh.', 'error');
            return;
          }
          try {
            await App.api(`/api/violations/${v.id}/claim`, {
              method: 'POST',
              body: { student_uuid: uuid, note: document.getElementById('vc-note').value.trim() },
            });
            App.toast('Đã nhận vi phạm và chuyển Đoàn trường xét duyệt.');
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openReviewModal(v) {
    App.openModal({
      title: `Xét duyệt vi phạm #${v.id}`,
      wide: true,
      bodyHtml: `
        <div class="alert alert-amber">
          Mọi quyết định xét duyệt hoặc thay đổi sau khi duyệt đều được <strong>lưu lại đầy đủ trong lịch sử thay đổi</strong>.
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Quyết định xét duyệt *</label>
            <select id="vrev-status" class="select">
              <option value="da_duyet" ${v.status === 'da_duyet' ? 'selected' : ''}>Duyệt vi phạm (Trừ điểm lớp)</option>
              <option value="tu_choi" ${v.status === 'tu_choi' ? 'selected' : ''}>Từ chối (Không trừ điểm)</option>
              <option value="cho_duyet" ${v.status === 'cho_duyet' ? 'selected' : ''}>Trả về Chờ duyệt</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Lớp chịu điểm trừ</label>
            <select id="vrev-class" class="select">${App.renderClassOptions(v.class_name, true, '-- Chọn lớp --')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Loại lỗi áp dụng</label>
            <select id="vrev-type" class="select">
              ${rulesList
                .map((r) => `<option value="${r.id}" data-pts="${r.points}" ${r.id === v.violation_type_id ? 'selected' : ''}>${App.esc(r.name)} (-${r.points}đ)</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Điểm trừ cụ thể</label>
            <input id="vrev-pts" type="number" min="0" max="100" class="input" value="${v.points_deducted}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Lý do xét duyệt / thay đổi *</label>
            <textarea id="vrev-note" class="textarea" rows="3" placeholder="Ghi rõ lý do duyệt, từ chối hoặc điều chỉnh điểm để lưu lịch sử...">${App.esc(v.review_note || '')}</textarea>
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="vrev-cancel">Huỷ</button>
        <button class="btn btn-primary" id="vrev-save">Lưu quyết định</button>
      `,
      onMount({ close }) {
        document.getElementById('vrev-type').addEventListener('change', (e) => {
          const opt = e.target.selectedOptions[0];
          if (opt && opt.dataset.pts) {
            document.getElementById('vrev-pts').value = opt.dataset.pts;
          }
        });
        document.getElementById('vrev-cancel').addEventListener('click', close);
        document.getElementById('vrev-save').addEventListener('click', async () => {
          try {
            await App.api(`/api/violations/${v.id}/review`, {
              method: 'POST',
              body: {
                status: document.getElementById('vrev-status').value,
                class_name: document.getElementById('vrev-class').value,
                violation_type_id: Number(document.getElementById('vrev-type').value),
                points_deducted: Number(document.getElementById('vrev-pts').value),
                note: document.getElementById('vrev-note').value.trim(),
              },
            });
            App.toast('Đã lưu quyết định xét duyệt và ghi nhận lịch sử.');
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function openDetailModal(id) {
    try {
      const data = await App.api(`/api/violations/${id}`);
      const v = data.violation;
      const history = data.history || [];
      const st = App.statusMeta(v.status);

      App.openModal({
        title: `Chi tiết vi phạm #${v.id}`,
        wide: true,
        bodyHtml: `
          <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:18px">
            <img src="${App.esc(v.image_url)}" id="vd-img" style="width:240px;max-height:200px;object-fit:cover;border-radius:12px;border:1px solid var(--border);cursor:zoom-in" />
            <div style="flex:1;min-width:240px;display:flex;flex-direction:column;gap:6px;font-size:0.89rem">
              <div style="display:flex;gap:8px;align-items:center">
                <span class="badge ${st.cls}">${App.esc(st.label)}</span>
                <span class="badge badge-rose tabular">-${v.points_deducted} điểm</span>
              </div>
              <h3 style="margin:4px 0 0">${App.esc(v.violation_type_name)}</h3>
              <div>${App.esc(v.description)}</div>
              <div><strong>Ngày vi phạm:</strong> ${App.esc(App.formatDate(v.violation_date))}</div>
              <div><strong>Lớp:</strong> ${App.esc(v.class_name || 'Chưa xác định')}</div>
              <div><strong>Học sinh:</strong> ${App.esc(v.student_name || 'Chưa nhận')} ${v.student_uuid ? `<span class="uuid-pill">${App.esc(v.student_uuid)}</span>` : ''}</div>
              <div><strong>Người báo cáo:</strong> ${App.esc(v.reported_by_name)}</div>
              ${v.claimed_by_name ? `<div><strong>Bí thư nhận:</strong> ${App.esc(v.claimed_by_name)} (${App.esc(App.formatDate(v.claimed_at))})</div>` : ''}
              ${v.reviewed_by_name ? `<div><strong>Người duyệt cuối:</strong> ${App.esc(v.reviewed_by_name)} (${App.esc(App.formatDate(v.reviewed_at))})</div>` : ''}
            </div>
          </div>

          <h4 style="margin:0 0 8px;color:var(--emerald-900)">Lịch sử thay đổi &amp; xét duyệt (${history.length})</h4>
          <div class="timeline">
            ${history
              .map((h) => {
                const oldSt = h.old_status ? App.statusMeta(h.old_status).label : '';
                const newSt = h.new_status ? App.statusMeta(h.new_status).label : '';
                return `
                  <div class="timeline-item">
                    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                      <strong>${App.esc(h.action)} — ${App.esc(h.actor_name)}</strong>
                      <span class="tabular" style="font-size:0.78rem;color:var(--slate-500)">${App.esc(App.formatDate(h.created_at))}</span>
                    </div>
                    <div style="margin-top:4px;color:var(--slate-700)">
                      ${oldSt ? `Trạng thái: <em>${App.esc(oldSt)}</em> &rarr; <strong>${App.esc(newSt)}</strong>` : `Trạng thái: <strong>${App.esc(newSt)}</strong>`}
                      ${h.old_points !== null && h.old_points !== h.new_points ? ` • Điểm trừ: -${h.old_points} &rarr; <strong>-${h.new_points}</strong>` : ''}
                      ${h.old_type_name && h.old_type_name !== h.new_type_name ? ` • Lỗi: ${App.esc(h.old_type_name)} &rarr; <strong>${App.esc(h.new_type_name)}</strong>` : ''}
                    </div>
                    ${h.note ? `<div style="margin-top:4px;color:var(--slate-600)">Ghi chú: ${App.esc(h.note)}</div>` : ''}
                  </div>
                `;
              })
              .join('')}
          </div>
        `,
        onMount() {
          document.getElementById('vd-img').addEventListener('click', () => App.openLightbox(v.image_url, v.violation_type_name));
        },
      });
    } catch (err) {
      App.toast(err.message, 'error');
    }
  }

  document.getElementById('v-class').addEventListener('change', () => {
    currentPage = 1;
    load();
  });
  let timer;
  document.getElementById('v-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      currentPage = 1;
      load();
    }, 240);
  });
  const btnReport = document.getElementById('btn-report-v');
  if (btnReport) btnReport.addEventListener('click', openReportModal);

  await load();
};

// -------------------- 9. BẢNG XẾP HẠNG (/xep-hang) --------------------
App.views.rankings = async function renderRankings(container) {
  let period = 'all';
  let weekStart = '';
  let grade = 'all';
  let latestData = null;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Thi đua toàn trường</div>
          <h1 class="hero-title">Bảng xếp hạng &amp; Điểm thi đua các lớp</h1>
          <p class="hero-desc">Điểm thi đua tự động cập nhật từ 100 điểm gốc trừ đi tổng điểm các vi phạm đã được Đoàn trường xét duyệt.</p>
        </div>
        <div class="hero-actions">
          <button class="btn btn-amber" id="btn-export-rank">Tải bảng điểm (.csv)</button>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Kỳ tính điểm</label>
            <select id="rk-period" class="select">
              <option value="all">Tất cả (Toàn kỳ)</option>
              <option value="week">Theo tuần học</option>
            </select>
          </div>
          <div class="filter-field compact" id="rk-week-wrap" style="display:none">
            <label class="filter-label">Chọn tuần</label>
            <select id="rk-week" class="select"></select>
          </div>
          <div class="filter-field compact">
            <label class="filter-label">Khối lớp</label>
            <select id="rk-grade" class="select">
              <option value="all">Toàn trường (Tất cả các lớp)</option>
              <option value="10">Khối 10</option>
              <option value="11">Khối 11</option>
              <option value="12">Khối 12</option>
            </select>
          </div>
        </div>

        <div id="rk-podium"></div>
        <div id="rk-table"><div class="empty-state">Đang tổng hợp bảng xếp hạng...</div></div>
      </div>
    </section>
  `;

  async function load() {
    const qs = new URLSearchParams({ period, grade });
    if (period === 'week' && weekStart) qs.set('week_start', weekStart);
    const data = await App.api(`/api/rankings?${qs}`);
    latestData = data;

    const weekSel = document.getElementById('rk-week');
    const weeks = data.availableWeeks || [];
    if (!weekStart && weeks[0]) weekStart = weeks[0].week_start;
    weekSel.innerHTML = weeks
      .map(
        (w) =>
          `<option value="${App.esc(w.week_start)}" ${w.week_start === (data.week_start || weekStart) ? 'selected' : ''}>Tuần ${App.esc(App.formatDate(w.week_start))} – ${App.esc(App.formatDate(w.week_end))}</option>`
      )
      .join('');
    document.getElementById('rk-week-wrap').style.display = period === 'week' ? '' : 'none';

    const list = data.rankings || [];
    const top3 = list.slice(0, 3);
    document.getElementById('rk-podium').innerHTML =
      top3.length > 0
        ? `<div class="podium-grid">${top3
            .map(
              (item, idx) => `
              <div class="podium-card ${idx === 0 ? 'rank-1' : ''}">
                <div class="podium-rank">Hạng #${item.rank}</div>
                <div class="podium-class">${App.esc(item.class_name)}</div>
                <div class="podium-score tabular">${item.score} <span style="font-size:0.9rem;color:var(--slate-500)">điểm</span></div>
                <div style="font-size:0.82rem;color:var(--slate-600);margin-top:4px">
                  ${item.violation_count} lỗi đã duyệt • Trừ ${item.total_deducted}đ
                </div>
              </div>
            `
            )
            .join('')}</div>`
        : '';

    const tableEl = document.getElementById('rk-table');
    tableEl.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:76px">Hạng</th>
              <th>Lớp</th>
              <th>Khối</th>
              <th style="text-align:right">Số lỗi duyệt</th>
              <th style="text-align:right">Điểm trừ</th>
              <th style="text-align:right">Điểm thi đua</th>
              <th>Xếp loại</th>
              <th style="text-align:right">Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((row) => {
                const ratingCls =
                  row.score >= 95 ? 'badge-emerald' : row.score >= 85 ? 'badge-indigo' : row.score >= 70 ? 'badge-amber' : 'badge-rose';
                return `
                  <tr>
                    <td class="tabular"><strong>#${row.rank}</strong></td>
                    <td><strong>${App.esc(row.class_name)}</strong></td>
                    <td>Khối ${row.grade}</td>
                    <td style="text-align:right" class="tabular">${row.violation_count}</td>
                    <td style="text-align:right;color:var(--rose-700);font-weight:700" class="tabular">${row.total_deducted > 0 ? `-${row.total_deducted}` : '0'}</td>
                    <td style="text-align:right;font-size:1.05rem;font-weight:800;color:var(--emerald-900)" class="tabular">${row.score}</td>
                    <td><span class="badge ${ratingCls}">${App.esc(row.rating)}</span></td>
                    <td style="text-align:right">
                      <button class="btn btn-outline btn-xs btn-rk-detail" data-cls="${App.esc(row.class_name)}">
                        ${row.violation_count > 0 ? `Xem ${row.violation_count} lỗi` : 'Không có lỗi'}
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

    tableEl.querySelectorAll('.btn-rk-detail').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = list.find((x) => x.class_name === btn.dataset.cls);
        if (!found) return;
        App.openModal({
          title: `Bảng điểm chi tiết — Lớp ${found.class_name}`,
          wide: true,
          bodyHtml: `
            <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:14px">
              <span class="badge badge-emerald">Hạng #${found.rank}</span>
              <span class="badge badge-indigo">Điểm gốc: ${found.base_score}</span>
              <span class="badge badge-rose">Tổng trừ: -${found.total_deducted}</span>
              <span class="badge badge-amber">Điểm còn lại: ${found.score}</span>
            </div>
            ${
              found.violations.length === 0
                ? '<div class="empty-state"><h3>Chưa có lỗi vi phạm nào bị trừ điểm!</h3><p>Lớp giữ trọn 100 điểm thi đua trong kỳ này.</p></div>'
                : `<div class="table-wrap"><table class="data-table">
                    <thead><tr><th>Ngày</th><th>Học sinh</th><th>Loại lỗi</th><th>Mô tả</th><th style="text-align:right">Trừ</th></tr></thead>
                    <tbody>
                      ${found.violations
                        .map(
                          (v) => `
                        <tr>
                          <td class="tabular">${App.esc(App.formatDate(v.violation_date))}</td>
                          <td>${App.esc(v.student_name || '—')}</td>
                          <td><strong>${App.esc(v.violation_type_name)}</strong></td>
                          <td>${App.esc(v.description)}</td>
                          <td style="text-align:right;color:var(--rose-700);font-weight:700" class="tabular">-${v.points_deducted}</td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table></div>`
            }
          `,
        });
      });
    });
  }

  document.getElementById('rk-period').addEventListener('change', (e) => {
    period = e.target.value;
    load();
  });
  document.getElementById('rk-week').addEventListener('change', (e) => {
    weekStart = e.target.value;
    load();
  });
  document.getElementById('rk-grade').addEventListener('change', (e) => {
    grade = e.target.value;
    load();
  });
  document.getElementById('btn-export-rank').addEventListener('click', () => {
    if (!latestData) return;
    const rows = [
      ['Hạng', 'Lớp', 'Khối', 'Điểm gốc', 'Số lỗi duyệt', 'Tổng điểm trừ', 'Điểm thi đua', 'Xếp loại'],
      ...(latestData.rankings || []).map((r) => [
        r.rank,
        r.class_name,
        `Khối ${r.grade}`,
        r.base_score,
        r.violation_count,
        r.total_deducted,
        r.score,
        r.rating,
      ]),
    ];
    const csv = '\uFEFF' + rows.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bang-xep-hang-${period === 'week' ? weekStart : 'toan-ky'}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  await load();
};

// -------------------- 10. PHÂN CÔNG TRỰC TUẦN (/phan-cong-truc-tuan) --------------------
App.views.duty = async function renderDuty(container) {
  const canManage = Boolean(App.state.caps.canManageDuty);

  let selectedWeekId = '';
  let filterClass = '';
  let searchSaoDo = '';
  let scheduleData = null;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Đội cờ đỏ — Thi đua</div>
          <h1 class="hero-title">Phân công trực tuần</h1>
          <p class="hero-desc">Lịch phân công sao đỏ phụ trách chấm nề nếp từng lớp theo Khối 10, 11, 12. Dành cho học sinh và giáo viên đã đăng nhập.</p>
        </div>
        <div class="hero-actions">
          ${canManage ? '<button class="btn btn-amber" id="btn-new-week">+ Tạo tuần mới</button>' : ''}
          <button class="btn btn-hero-outline" id="btn-duty-excel">Tải Excel (.csv)</button>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Áp dụng từ ngày</label>
            <select id="duty-week-sel" class="select"></select>
          </div>
          <div class="filter-field compact">
            <label class="filter-label">Lớp được chấm</label>
            <select id="duty-class-sel" class="select">
              <option value="">Tất cả các lớp</option>
              <option value="GRADE:10">Toàn Khối 10</option>
              <option value="GRADE:11">Toàn Khối 11</option>
              <option value="GRADE:12">Toàn Khối 12</option>
              ${App.renderClassOptions('', false)}
            </select>
          </div>
          <div class="filter-field">
            <label class="filter-label">Tìm sao đỏ (tên đăng nhập hoặc họ tên)</label>
            <input id="duty-search" class="input" type="search" placeholder="Nhập họ tên, tên đăng nhập hoặc lớp của sao đỏ..." />
          </div>
          ${
            canManage
              ? `<div style="display:flex;gap:8px">
                   <button class="btn btn-soft-danger btn-sm" id="btn-del-week" style="display:none">Xoá tuần này</button>
                 </div>`
              : ''
          }
        </div>

        ${
          canManage
            ? '<div id="duty-sao-do-tip"></div>'
            : ''
        }

        <div id="duty-board"><div class="empty-state">Đang tải lịch phân công trực tuần...</div></div>
      </div>
    </section>
  `;

  async function load() {
    const qs = selectedWeekId ? `?week_id=${encodeURIComponent(selectedWeekId)}` : '';
    scheduleData = await App.api(`/api/duty/schedule${qs}`);

    const weeks = scheduleData.weeks || [];
    const activeWeek = scheduleData.activeWeek;
    selectedWeekId = activeWeek ? String(activeWeek.id) : '';

    const weekSel = document.getElementById('duty-week-sel');
    if (weeks.length === 0) {
      weekSel.innerHTML = '<option value="">Chưa có tuần trực</option>';
    } else {
      weekSel.innerHTML = weeks
        .map(
          (w) =>
            `<option value="${w.id}" ${activeWeek && w.id === activeWeek.id ? 'selected' : ''}>Từ ${App.esc(App.formatDate(w.effective_date))}${w.label ? ` (${App.esc(w.label)})` : ''}</option>`
        )
        .join('');
    }

    const delBtn = document.getElementById('btn-del-week');
    if (delBtn) delBtn.style.display = activeWeek ? '' : 'none';

    const tipEl = document.getElementById('duty-sao-do-tip');
    if (tipEl && canManage) {
      const count = (scheduleData.saoDoCandidates || []).length;
      tipEl.innerHTML =
        count === 0
          ? '<div class="alert alert-amber">Chưa có tài khoản nào được gắn chức vụ <strong>Sao đỏ</strong>. Vào trang <a href="/tai-khoan" data-link style="text-decoration:underline;font-weight:700">Tài khoản</a> để tạo tài khoản học sinh, chọn lớp và tick quyền <strong>Sao đỏ</strong> trước khi phân công.</div>'
          : `<div class="alert alert-emerald">Hiện có <strong>${count} tài khoản Sao đỏ</strong> sẵn sàng phân công. Bạn có thể thêm hoặc gỡ sao đỏ trực tiếp trên thẻ của từng lớp bên dưới.</div>`;
    }

    renderBoard();
  }

  function renderBoard() {
    const board = document.getElementById('duty-board');
    if (!scheduleData || !scheduleData.activeWeek) {
      board.innerHTML = `
        <div class="empty-state">
          <h3>Chưa có lịch phân công trực tuần</h3>
          <p>${canManage ? 'Bấm nút "Tạo tuần mới" ở góc trên bên phải để bắt đầu phân công sao đỏ cho các lớp.' : 'Đoàn trường chưa công bố lịch phân công trực tuần.'}</p>
        </div>
      `;
      return;
    }

    const byGrade = App.state.bootstrap.classesByGrade;
    const assignments = scheduleData.assignments || {};
    const candidates = scheduleData.saoDoCandidates || [];
    const q = searchSaoDo.trim().toLowerCase();

    let sectionsHtml = '';
    for (const gradeKey of ['10', '11', '12']) {
      if (filterClass.startsWith('GRADE:') && filterClass !== `GRADE:${gradeKey}`) continue;

      let classes = byGrade[gradeKey] || [];
      if (filterClass && !filterClass.startsWith('GRADE:')) {
        classes = classes.filter((c) => c === filterClass);
      }

      if (q) {
        classes = classes.filter((cls) => {
          const members = assignments[cls] || [];
          return (
            cls.toLowerCase().includes(q) ||
            members.some(
              (m) =>
                m.full_name.toLowerCase().includes(q) ||
                m.username.toLowerCase().includes(q) ||
                (m.sao_do_class && m.sao_do_class.toLowerCase().includes(q))
            )
          );
        });
      }

      if (classes.length === 0) continue;

      sectionsHtml += `
        <section class="grade-section">
          <div class="grade-heading">
            <h2>Khối ${gradeKey}</h2>
            <span class="badge badge-amber">${classes.length} lớp</span>
          </div>
          <div class="duty-grid">
            ${classes
              .map((cls) => {
                const members = assignments[cls] || [];
                const assignedIds = new Set(members.map((m) => m.user_id));
                const avail = candidates.filter((c) => !assignedIds.has(c.id));

                return `
                  <div class="duty-card" data-duty-class="${App.esc(cls)}">
                    <div class="duty-card-head">
                      <span class="duty-class-name">${App.esc(cls)}</span>
                      <span class="badge ${members.length > 0 ? 'badge-emerald' : 'badge-slate'} tabular">${members.length} sao đỏ</span>
                    </div>
                    <div class="duty-member-list">
                      ${
                        members.length === 0
                          ? '<div style="font-size:0.8rem;color:var(--slate-400);font-style:italic;padding:8px 0">Chưa phân công sao đỏ</div>'
                          : members
                              .map(
                                (m) => `
                              <div class="duty-member-item">
                                <div>
                                  <div class="duty-member-name">${App.esc(m.full_name)}</div>
                                  <div class="duty-member-sub">@${App.esc(m.username)}${m.sao_do_class ? ` • Lớp ${App.esc(m.sao_do_class)}` : ''}</div>
                                </div>
                                ${
                                  canManage
                                    ? `<button class="duty-remove-btn" data-rm-assign="${m.id}" title="Gỡ sao đỏ khỏi lớp này">&times;</button>`
                                    : ''
                                }
                              </div>
                            `
                              )
                              .join('')
                      }
                    </div>
                    ${
                      canManage
                        ? `<div class="duty-add-row">
                             <select class="select duty-cand-sel">
                               <option value="">+ Chọn sao đỏ...</option>
                               ${avail
                                 .map(
                                   (c) =>
                                     `<option value="${c.id}">${App.esc(c.full_name)} (@${App.esc(c.username)})${c.class_name ? ` - ${App.esc(c.class_name)}` : ''}</option>`
                                 )
                                 .join('')}
                             </select>
                             <button class="btn btn-primary btn-xs duty-add-btn" data-cls="${App.esc(cls)}">Thêm</button>
                           </div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>
      `;
    }

    board.innerHTML =
      sectionsHtml ||
      '<div class="empty-state"><h3>Không tìm thấy lớp hoặc sao đỏ phù hợp</h3><p>Thử xoá từ khoá tìm kiếm hoặc chọn "Tất cả các lớp".</p></div>';

    if (canManage) {
      board.querySelectorAll('.duty-add-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const card = btn.closest('.duty-card');
          const sel = card.querySelector('.duty-cand-sel');
          const userId = Number(sel.value);
          if (!userId) {
            App.toast('Vui lòng chọn sao đỏ từ danh sách.', 'error');
            return;
          }
          try {
            await App.api('/api/duty/assignments', {
              method: 'POST',
              body: {
                week_id: scheduleData.activeWeek.id,
                target_class: btn.dataset.cls,
                sao_do_user_id: userId,
              },
            });
            App.toast(`Đã thêm sao đỏ trực lớp ${btn.dataset.cls}.`);
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });

      board.querySelectorAll('[data-rm-assign]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await App.api(`/api/duty/assignments/${btn.dataset.rmAssign}`, { method: 'DELETE' });
            App.toast('Đã gỡ sao đỏ khỏi lớp.');
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });
    }
  }

  function openNewWeekModal() {
    const today = (App.state.bootstrap && App.state.bootstrap.today) || '';
    const hasPrev = Boolean(scheduleData && scheduleData.weeks && scheduleData.weeks.length > 0);
    App.openModal({
      title: 'Tạo tuần phân công trực tuần mới',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">Áp dụng từ ngày *</label>
          <input id="nw-date" type="date" class="input" value="${App.esc(today)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Ghi chú tuần (tuỳ chọn)</label>
          <input id="nw-label" class="input" placeholder="VD: Tuần 14 — Học kỳ I" />
        </div>
        ${
          hasPrev
            ? `<label class="role-check-item">
                 <input type="checkbox" id="nw-copy" checked />
                 <span>Sao chép toàn bộ phân công từ tuần gần nhất để chỉnh sửa nhanh</span>
               </label>`
            : ''
        }
      `,
      footerHtml: `
        <button class="btn btn-outline" id="nw-cancel">Huỷ</button>
        <button class="btn btn-primary" id="nw-save">Tạo tuần trực</button>
      `,
      onMount({ close }) {
        document.getElementById('nw-cancel').addEventListener('click', close);
        document.getElementById('nw-save').addEventListener('click', async () => {
          const copyBox = document.getElementById('nw-copy');
          try {
            const res = await App.api('/api/duty/weeks', {
              method: 'POST',
              body: {
                effective_date: document.getElementById('nw-date').value,
                label: document.getElementById('nw-label').value.trim(),
                copy_from_latest: copyBox ? copyBox.checked : false,
              },
            });
            selectedWeekId = String(res.week.id);
            App.toast(
              res.copiedCount > 0
                ? `Đã tạo tuần mới và sao chép ${res.copiedCount} lượt phân công!`
                : 'Đã tạo tuần phân công mới!'
            );
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  document.getElementById('duty-week-sel').addEventListener('change', (e) => {
    selectedWeekId = e.target.value;
    load();
  });
  document.getElementById('duty-class-sel').addEventListener('change', (e) => {
    filterClass = e.target.value;
    renderBoard();
  });
  document.getElementById('duty-search').addEventListener('input', (e) => {
    searchSaoDo = e.target.value;
    renderBoard();
  });
  document.getElementById('btn-duty-excel').addEventListener('click', () => {
    if (!scheduleData || !scheduleData.activeWeek) {
      App.toast('Chưa có tuần phân công để xuất Excel.', 'error');
      return;
    }
    window.location.href = `/api/duty/export?week_id=${encodeURIComponent(scheduleData.activeWeek.id)}`;
  });

  const btnNewWeek = document.getElementById('btn-new-week');
  if (btnNewWeek) btnNewWeek.addEventListener('click', openNewWeekModal);

  const btnDelWeek = document.getElementById('btn-del-week');
  if (btnDelWeek) {
    btnDelWeek.addEventListener('click', async () => {
      if (!scheduleData || !scheduleData.activeWeek) return;
      if (!confirm(`Xoá toàn bộ lịch phân công tuần áp dụng từ ${App.formatDate(scheduleData.activeWeek.effective_date)}?`)) return;
      try {
        await App.api(`/api/duty/weeks/${scheduleData.activeWeek.id}`, { method: 'DELETE' });
        selectedWeekId = '';
        App.toast('Đã xoá tuần phân công.');
        await load();
      } catch (err) {
        App.toast(err.message, 'error');
      }
    });
  }

  await load();
};
