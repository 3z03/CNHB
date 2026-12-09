'use strict';

// Dễ dàng đổi tên trường tại đây (cũng có thể đặt biến môi trường SCHOOL_CODE / SCHOOL_NAME trên máy chủ)
const SCHOOL = 'CNHB';

window.App = {
  SCHOOL,
  state: {
    bootstrap: null,
    user: null,
    caps: {},
    currentPath: window.location.pathname,
  },
  views: {},

  esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  async api(path, options = {}) {
    const headers = {
      'X-Requested-With': 'fetch',
      ...(options.headers || {}),
    };
    let body = options.body;
    if (body !== undefined && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const res = await fetch(path, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      headers,
      body,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text || 'Phản hồi máy chủ không hợp lệ.' };
    }
    if (!res.ok) {
      const err = new Error(data.error || `Lỗi máy chủ (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },

  toast(message, type = 'success') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : ''}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  },

  copyText(text, label = 'Đã sao chép') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => App.toast(label),
        () => App.fallbackCopy(text, label)
      );
    } else {
      App.fallbackCopy(text, label);
    }
  },

  fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      App.toast(label);
    } catch {
      App.toast('Không thể sao chép tự động.', 'error');
    }
    ta.remove();
  },

  openModal({ title, bodyHtml, footerHtml = '', wide = false, onMount }) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-box ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h3>${App.esc(title)}</h3>
            <button type="button" class="modal-close" id="modal-close-btn" aria-label="Đóng">&times;</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
          ${footerHtml ? `<div class="modal-foot">${footerHtml}</div>` : ''}
        </div>
      </div>
    `;
    const close = () => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onEsc);
    document.getElementById('modal-close-btn').addEventListener('click', close);
    document.getElementById('active-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'active-modal-backdrop') close();
    });
    if (typeof onMount === 'function') {
      onMount({ close, root });
    }
    return { close };
  },

  closeModal() {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  },

  openLightbox(src, caption = '') {
    const root = document.getElementById('lightbox-root');
    root.innerHTML = `
      <div class="lightbox-backdrop" id="active-lightbox">
        <img src="${App.esc(src)}" alt="${App.esc(caption)}" />
        ${caption ? `<div class="lightbox-caption">${App.esc(caption)}</div>` : ''}
        <button type="button" class="btn btn-hero-outline btn-sm" style="margin-top:14px" id="lightbox-close">Đóng ảnh (ESC)</button>
      </div>
    `;
    const close = () => {
      root.innerHTML = '';
      document.removeEventListener('keydown', onEsc);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onEsc);
    document.getElementById('lightbox-close').addEventListener('click', close);
    document.getElementById('active-lightbox').addEventListener('click', (e) => {
      if (e.target.id === 'active-lightbox') close();
    });
  },

  // Crisp client-side image compression keeping high visual clarity (up to 1280px)
  compressImageFile(file, maxDim = 1280, quality = 0.84) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('Vui lòng chọn tệp hình ảnh hợp lệ.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Tệp hình ảnh bị lỗi.'));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  },

  readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được tệp.'));
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
  },

  formatDate(isoOrDate) {
    if (!isoOrDate) return '';
    const s = String(isoOrDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-');
      return `${d}/${m}/${y}`;
    }
    const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleString('vi-VN', {
      hour12: false,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  },

  formatBytes(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  },

  roleMeta(roleKey) {
    const map = {
      admin: { label: 'Admin', cls: 'badge-rose' },
      mod: { label: 'Mod', cls: 'badge-amber' },
      qtv_doan: { label: 'QTV Đoàn trường', cls: 'badge-purple' },
      bi_thu: { label: 'Bí thư lớp', cls: 'badge-indigo' },
      sao_do: { label: 'Sao đỏ', cls: 'badge-amber' },
      giao_vien: { label: 'Giáo viên', cls: 'badge-emerald' },
      hoc_sinh: { label: 'Học sinh', cls: 'badge-slate' },
      khach: { label: 'Khách', cls: 'badge-amber' },
    };
    return map[roleKey] || { label: roleKey, cls: 'badge-slate' };
  },

  renderRoleBadges(roles = []) {
    return `<span class="role-chip-row">${roles
      .map((r) => {
        const m = App.roleMeta(r);
        return `<span class="badge ${m.cls}">${App.esc(m.label)}</span>`;
      })
      .join('')}</span>`;
  },

  statusMeta(status) {
    const map = {
      cho_nhan: { label: 'Chờ bí thư nhận', cls: 'badge-amber' },
      cho_duyet: { label: 'Chờ Đoàn duyệt', cls: 'badge-indigo' },
      da_duyet: { label: 'Đã duyệt', cls: 'badge-rose' },
      tu_choi: { label: 'Từ chối', cls: 'badge-slate' },
    };
    return map[status] || { label: status, cls: 'badge-slate' };
  },

  renderClassOptions(selected = '', includeEmpty = false, emptyLabel = '-- Chọn lớp --') {
    const byGrade = (App.state.bootstrap && App.state.bootstrap.classesByGrade) || {};
    let html = includeEmpty ? `<option value="">${App.esc(emptyLabel)}</option>` : '';
    for (const grade of ['10', '11', '12']) {
      const list = byGrade[grade] || [];
      html += `<optgroup label="Khối ${grade}">`;
      for (const cls of list) {
        html += `<option value="${App.esc(cls)}" ${cls === selected ? 'selected' : ''}>${App.esc(cls)}</option>`;
      }
      html += '</optgroup>';
    }
    return html;
  },

  renderSubjectOptions(selected = '', includeEmpty = false, emptyLabel = 'Tất cả bộ môn') {
    const subjects = (App.state.bootstrap && App.state.bootstrap.subjects) || [];
    let html = includeEmpty ? `<option value="">${App.esc(emptyLabel)}</option>` : '';
    for (const s of subjects) {
      html += `<option value="${App.esc(s)}" ${s === selected ? 'selected' : ''}>${App.esc(s)}</option>`;
    }
    return html;
  },

  initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  },
};
