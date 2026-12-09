'use strict';

// =========================================================================
// PUBLIC VIEWS: Bảng tin, Tuyển sinh, Giáo viên, Nội quy, Đăng nhập / Setup
// =========================================================================

function openNewsFormModal(existing = null, onSaved = null) {
  let imagesState = existing ? [...(existing.images || [])] : [];

  App.openModal({
    title: existing ? 'Chỉnh sửa bài viết bảng tin' : 'Đăng bài viết bảng tin mới',
    wide: true,
    bodyHtml: `
      <form id="news-form">
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Tiêu đề *</label>
            <input id="nf-title" class="input" required maxlength="200" value="${App.esc(existing ? existing.title : '')}" placeholder="Ví dụ: Lịch khai giảng năm học mới..." />
          </div>
          <div class="form-group">
            <label class="form-label">Chuyên mục</label>
            <select id="nf-category" class="select">
              ${['Thông báo', 'Hoạt động', 'Thi đua', 'Học tập']
                .map((c) => `<option value="${c}" ${existing && existing.category === c ? 'selected' : ''}>${c}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group" style="justify-content:flex-end">
            <label class="role-check-item">
              <input type="checkbox" id="nf-pinned" ${existing && existing.pinned ? 'checked' : ''} />
              <span>Ghim bài viết lên đầu bảng tin</span>
            </label>
          </div>
          <div class="form-group full">
            <label class="form-label">Nội dung *</label>
            <textarea id="nf-content" class="textarea" rows="6" required placeholder="Nhập nội dung chi tiết...">${App.esc(existing ? existing.content : '')}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label">Hình ảnh đính kèm (tối đa 3 ảnh — tự động nén rõ nét)</label>
            <input id="nf-images" type="file" accept="image/*" multiple class="input" />
            <div id="nf-preview" class="image-preview-strip"></div>
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-outline" id="nf-cancel">Huỷ</button>
      <button type="button" class="btn btn-primary" id="nf-save">${existing ? 'Lưu thay đổi' : 'Đăng bài viết'}</button>
    `,
    onMount({ close }) {
      const previewEl = document.getElementById('nf-preview');
      const fileInput = document.getElementById('nf-images');

      function renderPreviews() {
        previewEl.innerHTML = imagesState
          .map(
            (src, idx) => `
              <div class="image-preview-item">
                <img src="${App.esc(src)}" alt="Preview ${idx + 1}" />
                <button type="button" data-rm-img="${idx}" title="Bỏ ảnh">&times;</button>
              </div>
            `
          )
          .join('');
        previewEl.querySelectorAll('[data-rm-img]').forEach((b) => {
          b.addEventListener('click', () => {
            imagesState.splice(Number(b.dataset.rmImg), 1);
            renderPreviews();
          });
        });
      }
      renderPreviews();

      fileInput.addEventListener('change', async () => {
        const files = Array.from(fileInput.files || []);
        for (const f of files) {
          if (imagesState.length >= 3) {
            App.toast('Tối đa 3 hình ảnh cho mỗi bài viết.', 'error');
            break;
          }
          try {
            const dataUrl = await App.compressImageFile(f, 1280, 0.84);
            imagesState.push(dataUrl);
          } catch (err) {
            App.toast(err.message, 'error');
          }
        }
        fileInput.value = '';
        renderPreviews();
      });

      document.getElementById('nf-cancel').addEventListener('click', close);
      document.getElementById('nf-save').addEventListener('click', async () => {
        const payload = {
          title: document.getElementById('nf-title').value.trim(),
          category: document.getElementById('nf-category').value,
          pinned: document.getElementById('nf-pinned').checked,
          content: document.getElementById('nf-content').value.trim(),
          images: imagesState,
        };
        try {
          if (existing) {
            await App.api(`/api/news/${existing.id}`, { method: 'PUT', body: payload });
            App.toast('Đã cập nhật bài viết.');
          } else {
            await App.api('/api/news', { method: 'POST', body: payload });
            App.toast('Đã đăng bài viết mới.');
          }
          close();
          if (typeof onSaved === 'function') await onSaved();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    },
  });
}

// -------------------- 1. BẢNG TIN (/ & /thong-tin) --------------------
App.views.news = async function renderNews(container) {
  const canManage = App.state.caps.canManagePublicContent;
  const schoolName = (App.state.bootstrap && App.state.bootstrap.school.name) || App.SCHOOL;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Thông tin nhà trường</div>
          <h1 class="hero-title">Bảng tin ${App.esc(schoolName)}</h1>
          <p class="hero-desc">Cập nhật thông báo chính thức, lịch hoạt động ngoại khoá, tin thi đua và học tập của toàn trường.</p>
        </div>
        <div class="hero-actions">
          ${canManage ? '<button class="btn btn-amber" id="btn-new-news">+ Đăng tin mới</button>' : ''}
          <a href="/tuyen-sinh" data-link class="btn btn-hero-outline">Thông tin tuyển sinh</a>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Chuyên mục</label>
            <select id="news-cat" class="select">
              <option value="Tất cả">Tất cả chuyên mục</option>
              <option value="Thông báo">Thông báo</option>
              <option value="Hoạt động">Hoạt động</option>
              <option value="Thi đua">Thi đua</option>
              <option value="Học tập">Học tập</option>
            </select>
          </div>
          <div class="filter-field">
            <label class="filter-label">Tìm kiếm bài viết</label>
            <input id="news-search" class="input" type="search" placeholder="Nhập tiêu đề, nội dung hoặc tác giả..." />
          </div>
        </div>

        <div id="news-list-container"><div class="empty-state">Đang tải bảng tin...</div></div>
      </div>
    </section>
  `;

  let cachedPosts = [];

  async function loadNews() {
    const cat = document.getElementById('news-cat').value;
    const search = document.getElementById('news-search').value.trim();
    const qs = new URLSearchParams({ category: cat, search });
    const data = await App.api(`/api/news?${qs}`);
    cachedPosts = data.posts || [];
    renderList();
  }

  function renderList() {
    const listEl = document.getElementById('news-list-container');
    if (cachedPosts.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <h3>Chưa có bài viết nào</h3>
          <p>${canManage ? 'Bấm "Đăng tin mới" để chia sẻ thông báo đầu tiên cùng ảnh minh hoạ.' : 'Hiện chưa có thông báo mới từ nhà trường.'}</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = `<div class="news-grid">${cachedPosts
      .map((p) => {
        const imgs = Array.isArray(p.images) ? p.images : [];
        return `
          <article class="news-card news-card-clickable ${p.pinned ? 'pinned' : ''}" data-post-id="${p.id}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div style="display:flex;gap:6px;align-items:center">
                ${p.pinned ? '<span class="badge badge-amber">Ghim</span>' : ''}
                <span class="badge badge-emerald">${App.esc(p.category)}</span>
              </div>
              ${
                canManage
                  ? `<div style="display:flex;gap:6px">
                       <button class="btn btn-outline btn-xs btn-edit-news" data-id="${p.id}">Sửa</button>
                       <button class="btn btn-soft-danger btn-xs btn-del-news" data-id="${p.id}">Xoá</button>
                     </div>`
                  : ''
              }
            </div>
            <h2 class="news-title">
              <a href="/post/${p.id}" data-link class="news-title-link">${App.esc(p.title)}</a>
            </h2>
            <p class="news-content news-excerpt">${App.esc(p.content)}</p>
            ${
              imgs.length > 0
                ? `<div class="news-images count-${imgs.length}">
                     ${imgs
                       .map(
                         (src) =>
                           `<img src="${App.esc(src)}" alt="${App.esc(p.title)}" class="news-img-thumb" loading="lazy" />`
                       )
                       .join('')}
                   </div>`
                : ''
            }
            <div class="news-meta">
              <span>Đăng bởi <strong>${App.esc(p.author_name)}</strong> • <span class="tabular">${App.esc(App.formatDate(p.created_at))}</span></span>
              <a href="/post/${p.id}" data-link class="news-read-more">Đọc bài viết &rarr;</a>
            </div>
          </article>
        `;
      })
      .join('')}</div>`;

    listEl.querySelectorAll('.news-card-clickable').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button, a')) return;
        App.navigate(`/post/${card.dataset.postId}`);
      });
    });
    listEl.querySelectorAll('.btn-edit-news').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const post = cachedPosts.find((x) => x.id === Number(btn.dataset.id));
        if (post) openNewsFormModal(post, loadNews);
      });
    });
    listEl.querySelectorAll('.btn-del-news').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm('Bạn có chắc muốn xoá bài viết này?')) return;
        try {
          await App.api(`/api/news/${btn.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá bài viết.');
          await loadNews();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  document.getElementById('news-cat').addEventListener('change', loadNews);
  let timer;
  document.getElementById('news-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(loadNews, 220);
  });
  const btnNew = document.getElementById('btn-new-news');
  if (btnNew) btnNew.addEventListener('click', () => openNewsFormModal(null, loadNews));

  await loadNews();
};

// -------------------- 1B. CHI TIẾT BÀI VIẾT (/post/{id}) --------------------
App.views.postDetail = async function renderPostDetail(container, params = {}) {
  const canManage = App.state.caps.canManagePublicContent;
  const schoolName = (App.state.bootstrap && App.state.bootstrap.school.name) || App.SCHOOL;
  const postId = Number(params.id);

  container.innerHTML = `
    <section class="page-body">
      <div class="container">
        <div class="empty-state">Đang tải bài viết...</div>
      </div>
    </section>
  `;

  async function loadPost() {
    let data;
    try {
      data = await App.api(`/api/news/${postId}`);
    } catch (err) {
      document.title = `Không tìm thấy bài viết — ${App.SCHOOL}`;
      container.innerHTML = `
        <section class="page-body">
          <div class="container article-shell">
            <div class="empty-state">
              <h3>Không tìm thấy bài viết</h3>
              <p>${App.esc(err.message)}</p>
              <a href="/thong-tin" data-link class="btn btn-primary" style="margin-top:12px">&larr; Quay lại Bảng tin</a>
            </div>
          </div>
        </section>
      `;
      return;
    }

    const p = data.post;
    const imgs = Array.isArray(p.images) ? p.images : [];
    const hasUpdated = p.updated_at && p.updated_at !== p.created_at;
    document.title = `${p.title} — ${App.SCHOOL}`;

    container.innerHTML = `
      <section class="page-body">
        <div class="container article-shell">
          <div class="article-topbar">
            <a href="/thong-tin" data-link class="btn btn-outline btn-sm">&larr; Quay lại Bảng tin</a>
            ${
              canManage
                ? `<div style="display:flex;gap:8px">
                     <button type="button" class="btn btn-outline btn-sm" id="btn-post-edit">Sửa bài viết</button>
                     <button type="button" class="btn btn-soft-danger btn-sm" id="btn-post-del">Xoá bài viết</button>
                   </div>`
                : ''
            }
          </div>

          <article class="article-card">
            <header class="article-header">
              <div class="article-badges">
                <span class="badge badge-emerald">${App.esc(p.category)}</span>
                ${p.pinned ? '<span class="badge badge-amber">Tin ghim</span>' : ''}
                <span class="article-source">${App.esc(schoolName)}</span>
              </div>
              <h1 class="article-headline">${App.esc(p.title)}</h1>
              <div class="article-meta">
                <span>Tác giả: <strong>${App.esc(p.author_name)}</strong></span>
                <span class="tabular">Đăng lúc: ${App.esc(App.formatDate(p.created_at))}</span>
                ${hasUpdated ? `<span class="tabular">Cập nhật: ${App.esc(App.formatDate(p.updated_at))}</span>` : ''}
              </div>
            </header>

            ${
              imgs.length > 0
                ? `<div class="article-gallery count-${imgs.length}">
                     ${imgs
                       .map(
                         (src, idx) => `
                       <figure class="article-figure">
                         <img src="${App.esc(src)}" alt="${App.esc(p.title)} (${idx + 1})" class="article-img" data-lightbox-src="${App.esc(src)}" data-lightbox-cap="${App.esc(p.title)}" />
                       </figure>
                     `
                       )
                       .join('')}
                   </div>`
                : ''
            }

            <div class="article-body">${App.esc(p.content)}</div>

            <footer class="article-footer">
              <a href="/thong-tin" data-link class="btn btn-soft-emerald btn-sm">&larr; Xem các bài viết khác</a>
            </footer>
          </article>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-lightbox-src]').forEach((img) => {
      img.addEventListener('click', () => App.openLightbox(img.dataset.lightboxSrc, img.dataset.lightboxCap));
    });

    const editBtn = document.getElementById('btn-post-edit');
    if (editBtn) {
      editBtn.addEventListener('click', () => openNewsFormModal(p, loadPost));
    }

    const delBtn = document.getElementById('btn-post-del');
    if (delBtn) {
      delBtn.addEventListener('click', async () => {
        if (!confirm('Bạn có chắc muốn xoá bài viết này?')) return;
        try {
          await App.api(`/api/news/${p.id}`, { method: 'DELETE' });
          App.toast('Đã xoá bài viết.');
          App.navigate('/thong-tin', true);
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    }
  }

  await loadPost();
};

// -------------------- 2. TUYỂN SINH (/tuyen-sinh) --------------------
App.views.admissions = async function renderAdmissions(container) {
  const canManage = App.state.caps.canManagePublicContent;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Tuyển sinh chính quy</div>
          <h1 class="hero-title">Thông tin tuyển sinh</h1>
          <p class="hero-desc">Chỉ tiêu, kế hoạch và thông báo tuyển sinh chính quy của nhà trường.</p>
        </div>
        <div class="hero-actions" id="adm-hero-actions">
          ${canManage ? '<button class="btn btn-amber" id="btn-new-adm">+ Thêm mục tuyển sinh</button>' : ''}
          <a href="/giao-vien" data-link class="btn btn-hero-outline">Đội ngũ giáo viên</a>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div id="adm-tab-body"><div class="empty-state">Đang tải thông tin tuyển sinh...</div></div>
      </div>
    </section>
  `;

  let items = [];

  async function loadInfo() {
    const data = await App.api('/api/admissions');
    items = data.items || [];
    const el = document.getElementById('adm-tab-body');
    if (items.length === 0) {
      el.innerHTML = `<div class="empty-state"><h3>Chưa có thông tin tuyển sinh</h3><p>Quản trị viên có thể cập nhật chỉ tiêu và kế hoạch tuyển sinh tại đây.</p></div>`;
      return;
    }
    el.innerHTML = `<div class="admission-grid">${items
      .map(
        (it) => `
        <article class="card" style="display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="badge badge-emerald">${App.esc(it.section)}</span>
            ${
              canManage
                ? `<div style="display:flex;gap:6px">
                     <button class="btn btn-outline btn-xs btn-edit-adm" data-id="${it.id}">Sửa</button>
                     <button class="btn btn-soft-danger btn-xs btn-del-adm" data-id="${it.id}">Xoá</button>
                   </div>`
                : ''
            }
          </div>
          ${it.highlight_value ? `<div><span class="admission-highlight">${App.esc(it.highlight_value)}</span></div>` : ''}
          <h2 class="news-title">${App.esc(it.title)}</h2>
          ${it.summary ? `<p style="margin:0;font-weight:600;color:var(--slate-700)">${App.esc(it.summary)}</p>` : ''}
          <p class="news-content">${App.esc(it.content)}</p>
          ${
            it.image_url
              ? `<img src="${App.esc(it.image_url)}" alt="${App.esc(it.title)}" class="news-img-thumb" data-lb="${App.esc(it.image_url)}" />`
              : ''
          }
          ${
            it.external_link
              ? `<div style="margin-top:auto"><a class="btn btn-soft-emerald btn-sm" href="${App.esc(it.external_link)}" target="_blank" rel="noopener noreferrer">Xem văn bản / Đăng ký &rarr;</a></div>`
              : ''
          }
        </article>
      `
      )
      .join('')}</div>`;

    el.querySelectorAll('[data-lb]').forEach((img) => {
      img.addEventListener('click', () => App.openLightbox(img.dataset.lb));
    });
    el.querySelectorAll('.btn-edit-adm').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = items.find((x) => x.id === Number(btn.dataset.id));
        if (found) openAdmModal(found);
      });
    });
    el.querySelectorAll('.btn-del-adm').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xoá mục tuyển sinh này?')) return;
        try {
          await App.api(`/api/admissions/${btn.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá mục tuyển sinh.');
          await loadInfo();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  function openAdmModal(existing = null) {
    let imageData = '';
    let removeImage = false;
    App.openModal({
      title: existing ? 'Sửa thông tin tuyển sinh' : 'Thêm mục tuyển sinh',
      wide: true,
      bodyHtml: `
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label">Tiêu đề *</label>
            <input id="af-title" class="input" value="${App.esc(existing ? existing.title : '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Nhóm thông tin</label>
            <input id="af-section" class="input" value="${App.esc(existing ? existing.section : 'Thông tin chung')}" placeholder="VD: Chỉ tiêu, Lịch thi, Hồ sơ..." />
          </div>
          <div class="form-group">
            <label class="form-label">Con số / Mốc nổi bật (tuỳ chọn)</label>
            <input id="af-hl" class="input" value="${App.esc(existing ? existing.highlight_value : '')}" placeholder="VD: 10 lớp khối 10, 450 chỉ tiêu..." />
          </div>
          <div class="form-group full">
            <label class="form-label">Tóm tắt ngắn</label>
            <input id="af-summary" class="input" value="${App.esc(existing ? existing.summary : '')}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Nội dung chi tiết *</label>
            <textarea id="af-content" class="textarea" rows="5">${App.esc(existing ? existing.content : '')}</textarea>
          </div>
          <div class="form-group">
            <label class="form-label">Đường dẫn đính kèm (tuỳ chọn)</label>
            <input id="af-link" class="input" value="${App.esc(existing ? existing.external_link : '')}" placeholder="https://..." />
          </div>
          <div class="form-group">
            <label class="form-label">Thứ tự hiển thị</label>
            <input id="af-order" type="number" class="input" value="${existing ? existing.sort_order : 0}" />
          </div>
          <div class="form-group full">
            <label class="form-label">Hình ảnh minh hoạ (tuỳ chọn)</label>
            <input id="af-img" type="file" accept="image/*" class="input" />
            ${existing && existing.image_url ? '<label style="margin-top:6px;font-size:0.82rem"><input type="checkbox" id="af-rm-img" /> Gỡ ảnh hiện tại</label>' : ''}
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="af-cancel">Huỷ</button>
        <button class="btn btn-primary" id="af-save">Lưu thông tin</button>
      `,
      onMount({ close }) {
        document.getElementById('af-img').addEventListener('change', async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          try {
            imageData = await App.compressImageFile(f, 1280, 0.84);
            App.toast('Đã chọn ảnh minh hoạ.');
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
        document.getElementById('af-cancel').addEventListener('click', close);
        document.getElementById('af-save').addEventListener('click', async () => {
          const rmBox = document.getElementById('af-rm-img');
          removeImage = Boolean(rmBox && rmBox.checked);
          const payload = {
            title: document.getElementById('af-title').value.trim(),
            section: document.getElementById('af-section').value.trim(),
            highlight_value: document.getElementById('af-hl').value.trim(),
            summary: document.getElementById('af-summary').value.trim(),
            content: document.getElementById('af-content').value.trim(),
            external_link: document.getElementById('af-link').value.trim(),
            sort_order: Number(document.getElementById('af-order').value) || 0,
            image_data: imageData || undefined,
            remove_image: removeImage,
          };
          try {
            if (existing) {
              await App.api(`/api/admissions/${existing.id}`, { method: 'PUT', body: payload });
            } else {
              await App.api('/api/admissions', { method: 'POST', body: payload });
            }
            App.toast('Đã lưu thông tin tuyển sinh.');
            close();
            await loadInfo();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  const btnNew = document.getElementById('btn-new-adm');
  if (btnNew) btnNew.addEventListener('click', () => openAdmModal(null));

  await loadInfo();
};

// -------------------- 3. GIỚI THIỆU GIÁO VIÊN (/giao-vien) --------------------
App.views.teachers = async function renderTeachers(container) {
  const canManage = App.state.caps.canManagePublicContent;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Đội ngũ sư phạm</div>
          <h1 class="hero-title">Giới thiệu giáo viên</h1>
          <p class="hero-desc">Danh sách thầy cô giáo theo các tổ bộ môn, chuyên môn giảng dạy và thành tích nổi bật.</p>
        </div>
        <div class="hero-actions">
          ${canManage ? '<button class="btn btn-amber" id="btn-new-teacher">+ Thêm hồ sơ giáo viên</button>' : ''}
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div class="filter-bar">
          <div class="filter-field compact">
            <label class="filter-label">Tổ bộ môn</label>
            <select id="t-subject" class="select">${App.renderSubjectOptions('', true, 'Tất cả bộ môn')}</select>
          </div>
          <div class="filter-field">
            <label class="filter-label">Tìm kiếm giáo viên</label>
            <input id="t-search" class="input" type="search" placeholder="Nhập họ tên hoặc chức danh..." />
          </div>
        </div>
        <div id="teacher-list"><div class="empty-state">Đang tải danh sách giáo viên...</div></div>
      </div>
    </section>
  `;

  let teachers = [];

  async function load() {
    const qs = new URLSearchParams({
      subject: document.getElementById('t-subject').value || 'Tất cả',
      search: document.getElementById('t-search').value.trim(),
    });
    const data = await App.api(`/api/teachers?${qs}`);
    teachers = data.teachers || [];
    const el = document.getElementById('teacher-list');
    if (teachers.length === 0) {
      el.innerHTML = `<div class="empty-state"><h3>Chưa có hồ sơ giáo viên</h3><p>${canManage ? 'Bấm "Thêm hồ sơ giáo viên" để giới thiệu đội ngũ sư phạm của trường.' : 'Danh sách giáo viên đang được nhà trường cập nhật.'}</p></div>`;
      return;
    }

    el.innerHTML = `<div class="teacher-grid">${teachers
      .map(
        (t) => `
        <article class="teacher-card">
          <div class="teacher-top">
            ${
              t.avatar_url
                ? `<img src="${App.esc(t.avatar_url)}" alt="${App.esc(t.full_name)}" class="teacher-avatar" />`
                : `<div class="teacher-avatar">${App.esc(App.initials(t.full_name))}</div>`
            }
            <div>
              <div style="font-weight:800;font-size:1.02rem;color:var(--emerald-950)">${App.esc(t.full_name)}</div>
              <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:5px">
                <span class="badge badge-emerald">${App.esc(t.subject)}</span>
                ${t.homeroom_class ? `<span class="badge badge-amber">GVCN ${App.esc(t.homeroom_class)}</span>` : ''}
              </div>
            </div>
          </div>
          <div style="font-size:0.84rem;color:var(--slate-600);font-weight:600">
            ${App.esc(t.position)}${t.qualification ? ` • ${App.esc(t.qualification)}` : ''}
          </div>
          ${t.bio ? `<p style="margin:0;font-size:0.88rem;color:var(--slate-700)">${App.esc(t.bio)}</p>` : ''}
          ${
            t.achievements
              ? `<div style="background:var(--amber-50);border:1px solid var(--amber-100);border-radius:8px;padding:8px 10px;font-size:0.82rem;color:var(--amber-700)">
                   <strong>Thành tích:</strong> ${App.esc(t.achievements)}
                 </div>`
              : ''
          }
          ${t.email ? `<div style="font-size:0.8rem;color:var(--slate-500)">Liên hệ: ${App.esc(t.email)}</div>` : ''}
          ${
            canManage
              ? `<div style="margin-top:auto;padding-top:8px;border-top:1px solid var(--slate-100);display:flex;gap:8px">
                   <button class="btn btn-outline btn-xs btn-edit-t" data-id="${t.id}">Sửa</button>
                   <button class="btn btn-soft-danger btn-xs btn-del-t" data-id="${t.id}">Xoá</button>
                 </div>`
              : ''
          }
        </article>
      `
      )
      .join('')}</div>`;

    el.querySelectorAll('.btn-edit-t').forEach((b) => {
      b.addEventListener('click', () => {
        const found = teachers.find((x) => x.id === Number(b.dataset.id));
        if (found) openTeacherModal(found);
      });
    });
    el.querySelectorAll('.btn-del-t').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('Xoá hồ sơ giáo viên này?')) return;
        try {
          await App.api(`/api/teachers/${b.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá hồ sơ giáo viên.');
          await load();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  function openTeacherModal(existing = null) {
    let avatarData = '';
    App.openModal({
      title: existing ? 'Cập nhật hồ sơ giáo viên' : 'Thêm giáo viên mới',
      wide: true,
      bodyHtml: `
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Họ và tên *</label>
            <input id="tf-name" class="input" value="${App.esc(existing ? existing.full_name : '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Bộ môn *</label>
            <select id="tf-subject" class="select">${App.renderSubjectOptions(existing ? existing.subject : 'Toán học')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Chức vụ</label>
            <input id="tf-pos" class="input" value="${App.esc(existing ? existing.position : 'Giáo viên bộ môn')}" placeholder="VD: Tổ trưởng chuyên môn..." />
          </div>
          <div class="form-group">
            <label class="form-label">Trình độ chuyên môn</label>
            <input id="tf-qual" class="input" value="${App.esc(existing ? existing.qualification : '')}" placeholder="VD: Thạc sĩ Toán học..." />
          </div>
          <div class="form-group">
            <label class="form-label">Chủ nhiệm lớp (nếu có)</label>
            <select id="tf-class" class="select">${App.renderClassOptions(existing ? existing.homeroom_class : '', true, '-- Không chủ nhiệm --')}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Email liên hệ</label>
            <input id="tf-email" class="input" value="${App.esc(existing ? existing.email : '')}" placeholder="giaovien@cnhb.edu.vn" />
          </div>
          <div class="form-group full">
            <label class="form-label">Giới thiệu</label>
            <textarea id="tf-bio" class="textarea" rows="3">${App.esc(existing ? existing.bio : '')}</textarea>
          </div>
          <div class="form-group full">
            <label class="form-label">Thành tích nổi bật</label>
            <input id="tf-ach" class="input" value="${App.esc(existing ? existing.achievements : '')}" placeholder="VD: Giáo viên dạy giỏi cấp Tỉnh..." />
          </div>
          <div class="form-group full">
            <label class="form-label">Ảnh chân dung (tuỳ chọn)</label>
            <input id="tf-avatar" type="file" accept="image/*" class="input" />
          </div>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="tf-cancel">Huỷ</button>
        <button class="btn btn-primary" id="tf-save">Lưu hồ sơ</button>
      `,
      onMount({ close }) {
        document.getElementById('tf-avatar').addEventListener('change', async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          try {
            avatarData = await App.compressImageFile(f, 512, 0.85);
            App.toast('Đã tải ảnh chân dung.');
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
        document.getElementById('tf-cancel').addEventListener('click', close);
        document.getElementById('tf-save').addEventListener('click', async () => {
          const payload = {
            full_name: document.getElementById('tf-name').value.trim(),
            subject: document.getElementById('tf-subject').value,
            position: document.getElementById('tf-pos').value.trim(),
            qualification: document.getElementById('tf-qual').value.trim(),
            homeroom_class: document.getElementById('tf-class').value,
            email: document.getElementById('tf-email').value.trim(),
            bio: document.getElementById('tf-bio').value.trim(),
            achievements: document.getElementById('tf-ach').value.trim(),
            avatar_data: avatarData || undefined,
          };
          try {
            if (existing) {
              await App.api(`/api/teachers/${existing.id}`, { method: 'PUT', body: payload });
            } else {
              await App.api('/api/teachers', { method: 'POST', body: payload });
            }
            App.toast('Đã lưu hồ sơ giáo viên.');
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  document.getElementById('t-subject').addEventListener('change', load);
  let timer;
  document.getElementById('t-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, 220);
  });
  const btnNew = document.getElementById('btn-new-teacher');
  if (btnNew) btnNew.addEventListener('click', () => openTeacherModal(null));

  await load();
};

// -------------------- 4. NỘI QUY & BIỂU ĐIỂM (/noi-quy) --------------------
App.views.rules = async function renderRules(container) {
  const canManage = App.state.caps.canManageRules;

  container.innerHTML = `
    <section class="page-hero">
      <div class="container hero-inner">
        <div>
          <div class="hero-eyebrow">Thi đua & Kỷ luật</div>
          <h1 class="hero-title">Nội quy & Biểu điểm trừ</h1>
          <p class="hero-desc">Mỗi lớp bắt đầu với 100 điểm gốc. Mọi vi phạm sau khi được Đoàn trường xét duyệt sẽ tự động trừ vào điểm thi đua của lớp.</p>
        </div>
        <div class="hero-actions">
          ${canManage ? '<button class="btn btn-amber" id="btn-new-rule">+ Thêm quy định lỗi</button>' : ''}
          <a href="/xep-hang" data-link class="btn btn-hero-outline">Xem bảng xếp hạng</a>
        </div>
      </div>
    </section>

    <section class="page-body">
      <div class="container">
        <div id="rules-wrap"><div class="empty-state">Đang tải biểu điểm nội quy...</div></div>
      </div>
    </section>
  `;

  let rules = [];

  async function load() {
    const data = await App.api('/api/rules');
    rules = data.rules || [];
    const wrap = document.getElementById('rules-wrap');
    wrap.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nhóm nội quy</th>
              <th>Loại lỗi vi phạm</th>
              <th>Mô tả chi tiết</th>
              <th style="text-align:right">Điểm trừ</th>
              ${canManage ? '<th style="text-align:right">Thao tác</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${rules
              .map(
                (r) => `
              <tr>
                <td><span class="badge badge-emerald">${App.esc(r.category)}</span></td>
                <td><strong>${App.esc(r.name)}</strong></td>
                <td style="color:var(--slate-600)">${App.esc(r.description)}</td>
                <td style="text-align:right" class="tabular"><span class="badge badge-rose">-${r.points} điểm</span></td>
                ${
                  canManage
                    ? `<td style="text-align:right;white-space:nowrap">
                         <button class="btn btn-outline btn-xs btn-edit-rule" data-id="${r.id}">Sửa</button>
                         <button class="btn btn-soft-danger btn-xs btn-del-rule" data-id="${r.id}">Xoá</button>
                       </td>`
                    : ''
                }
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    wrap.querySelectorAll('.btn-edit-rule').forEach((b) => {
      b.addEventListener('click', () => {
        const found = rules.find((x) => x.id === Number(b.dataset.id));
        if (found) openRuleModal(found);
      });
    });
    wrap.querySelectorAll('.btn-del-rule').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('Ẩn/xoá quy định lỗi này khỏi danh sách?')) return;
        try {
          await App.api(`/api/rules/${b.dataset.id}`, { method: 'DELETE' });
          App.toast('Đã xoá quy định lỗi.');
          await load();
        } catch (err) {
          App.toast(err.message, 'error');
        }
      });
    });
  }

  function openRuleModal(existing = null) {
    App.openModal({
      title: existing ? 'Sửa quy định vi phạm' : 'Thêm loại lỗi mới',
      bodyHtml: `
        <div class="form-group">
          <label class="form-label">Tên lỗi vi phạm *</label>
          <input id="rf-name" class="input" value="${App.esc(existing ? existing.name : '')}" placeholder="VD: Không mặc áo đoàn ngày thứ 2..." />
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label">Nhóm nội quy</label>
            <input id="rf-cat" class="input" value="${App.esc(existing ? existing.category : 'Nề nếp học tập')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Số điểm trừ *</label>
            <input id="rf-pts" type="number" min="1" max="100" class="input" value="${existing ? existing.points : 2}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Mô tả hướng dẫn</label>
          <textarea id="rf-desc" class="textarea" rows="3">${App.esc(existing ? existing.description : '')}</textarea>
        </div>
      `,
      footerHtml: `
        <button class="btn btn-outline" id="rf-cancel">Huỷ</button>
        <button class="btn btn-primary" id="rf-save">Lưu quy định</button>
      `,
      onMount({ close }) {
        document.getElementById('rf-cancel').addEventListener('click', close);
        document.getElementById('rf-save').addEventListener('click', async () => {
          const payload = {
            name: document.getElementById('rf-name').value.trim(),
            category: document.getElementById('rf-cat').value.trim(),
            points: Number(document.getElementById('rf-pts').value),
            description: document.getElementById('rf-desc').value.trim(),
          };
          try {
            if (existing) {
              await App.api(`/api/rules/${existing.id}`, { method: 'PUT', body: payload });
            } else {
              await App.api('/api/rules', { method: 'POST', body: payload });
            }
            App.toast('Đã cập nhật biểu điểm nội quy.');
            close();
            await load();
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      },
    });
  }

  const btnNew = document.getElementById('btn-new-rule');
  if (btnNew) btnNew.addEventListener('click', () => openRuleModal(null));
  await load();
};

// -------------------- 5. ĐĂNG NHẬP & THIẾT LẬP ADMIN (/dang-nhap) --------------------
App.views.login = async function renderLogin(container) {
  const needsSetup = Boolean(App.state.bootstrap && App.state.bootstrap.needsSetup);
  const params = new URLSearchParams(window.location.search);
  const nextUrl = params.get('next') || '/thong-tin';
  const fromGuestBlock = params.get('reason') === 'guest';

  if (App.state.user && !App.state.caps.isGuest && !needsSetup) {
    App.navigate(nextUrl, true);
    return;
  }

  if (needsSetup) {
    container.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-card">
          <div style="margin-bottom:16px">
            <span class="badge badge-amber">Khởi tạo lần đầu</span>
            <h1 style="margin:8px 0 4px;font-size:1.45rem;color:var(--emerald-950)">Tạo tài khoản Quản trị viên</h1>
            <p style="margin:0;color:var(--slate-600);font-size:0.88rem">
              Hệ thống chưa có tài khoản nào. Hãy tạo tài khoản <strong>Admin</strong> đầu tiên để quản lý cổng thông tin nhà trường.
            </p>
          </div>
          <div id="setup-err"></div>
          <form id="setup-form">
            <div class="form-group">
              <label class="form-label">Tên đăng nhập *</label>
              <input id="su-user" class="input" required autocomplete="username" placeholder="VD: admin" />
            </div>
            <div class="form-group">
              <label class="form-label">Họ và tên *</label>
              <input id="su-name" class="input" required placeholder="VD: Quản trị hệ thống" />
            </div>
            <div class="form-group">
              <label class="form-label">Mật khẩu (tối thiểu 6 ký tự) *</label>
              <input id="su-pass" type="password" class="input" required minlength="6" autocomplete="new-password" />
            </div>
            <div class="form-group">
              <label class="form-label">Nhập lại mật khẩu *</label>
              <input id="su-pass2" type="password" class="input" required minlength="6" autocomplete="new-password" />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%">Khởi tạo Admin & Đăng nhập</button>
          </form>
        </div>
      </div>
    `;

    document.getElementById('setup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('setup-err');
      errBox.innerHTML = '';
      const password = document.getElementById('su-pass').value;
      const pass2 = document.getElementById('su-pass2').value;
      if (password !== pass2) {
        errBox.innerHTML = '<div class="alert alert-rose">Mật khẩu nhập lại không khớp.</div>';
        return;
      }
      try {
        await App.api('/api/auth/setup', {
          method: 'POST',
          body: {
            username: document.getElementById('su-user').value.trim(),
            full_name: document.getElementById('su-name').value.trim(),
            password,
          },
        });
        await App.refreshBootstrap();
        App.toast('Đã khởi tạo tài khoản Quản trị viên thành công!');
        App.navigate('/tai-khoan', true);
      } catch (err) {
        errBox.innerHTML = `<div class="alert alert-rose">${App.esc(err.message)}</div>`;
      }
    });
    return;
  }

  container.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card">
        <div style="margin-bottom:18px">
          <span class="badge badge-emerald">Tài khoản nội bộ ${App.esc(App.SCHOOL)}</span>
          <h1 style="margin:8px 0 4px;font-size:1.5rem;color:var(--emerald-950)">Đăng nhập hệ thống</h1>
          <p style="margin:0;color:var(--slate-600);font-size:0.88rem">
            Sử dụng tài khoản do Quản trị viên cấp để xem tài liệu, vi phạm, bảng xếp hạng lớp và lịch trực tuần.
          </p>
        </div>
        ${
          fromGuestBlock
            ? `<div class="alert alert-amber">
                 <strong>Bạn đang truy cập bằng tài khoản Khách</strong> (${App.esc(App.state.user ? App.state.user.username : 'khach')}).
                 Tài khoản khách chỉ được xem <strong>Thời khoá biểu của trường</strong>, <strong>Bảng tin</strong> và <strong>Thông tin tuyển sinh</strong>. Vui lòng đăng nhập tài khoản nội bộ để truy cập mục này.
               </div>`
            : App.state.caps.isGuest && App.state.user
              ? `<div class="alert alert-emerald">
                   Hệ thống đã tự tạo phiên <strong>Tài khoản Khách</strong> (<code>${App.esc(App.state.user.username)}</code>) cho lần truy cập đầu tiên. Bạn có thể xem <a href="/thoi-khoa-bieu" data-link style="text-decoration:underline;font-weight:700">Thời khoá biểu</a>, <a href="/thong-tin" data-link style="text-decoration:underline;font-weight:700">Bảng tin</a>, <a href="/tuyen-sinh" data-link style="text-decoration:underline;font-weight:700">Tuyển sinh</a> hoặc đăng nhập bên dưới để mở toàn bộ tính năng nội bộ.
                 </div>`
              : ''
        }
        <div id="login-err"></div>
        <form id="login-form">
          <div class="form-group">
            <label class="form-label">Tên đăng nhập</label>
            <input id="li-user" class="input" required autocomplete="username" placeholder="Nhập tên đăng nhập..." />
          </div>
          <div class="form-group">
            <label class="form-label">Mật khẩu</label>
            <input id="li-pass" type="password" class="input" required autocomplete="current-password" placeholder="Nhập mật khẩu..." />
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%">Đăng nhập</button>
        </form>
        <div class="alert alert-amber" style="margin-top:18px;margin-bottom:0">
          <strong>Quên mật khẩu?</strong><br />
          Học sinh vui lòng liên hệ <strong>Giáo viên bộ môn</strong>, <strong>QTV Đoàn trường</strong> hoặc <strong>Quản trị viên</strong> để được cấp lại mật khẩu mới.
        </div>
      </div>
    </div>
  `;

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('login-err');
    errBox.innerHTML = '';
    try {
      await App.api('/api/auth/login', {
        method: 'POST',
        body: {
          username: document.getElementById('li-user').value.trim(),
          password: document.getElementById('li-pass').value,
        },
      });
      await App.refreshBootstrap();
      App.toast('Đăng nhập thành công!');
      const safeNext = nextUrl.startsWith('/') && !nextUrl.startsWith('//') && nextUrl !== '/dang-nhap' ? nextUrl : '/thong-tin';
      App.navigate(safeNext, true);
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-rose">${App.esc(err.message)}</div>`;
    }
  });
};
