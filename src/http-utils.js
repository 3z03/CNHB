'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { SECURITY, UPLOADS_DIR } = require('./config');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.zip': 'application/zip',
};

const ALLOWED_IMAGE_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const ALLOWED_DOC_EXTS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.zip', '.png', '.jpg', '.jpeg', '.webp',
]);

function parseCookies(req) {
  const header = req.headers.cookie;
  const result = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isSecureRequest(req) {
  if (process.env.HTTPS === '1' || process.env.HTTPS === 'true') return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') return true;
  return Boolean(req.socket && req.socket.encrypted);
}

function buildSessionCookie(req, token) {
  const parts = [
    `${SECURITY.sessionCookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SECURITY.sessionTtlMs / 1000)}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function buildClearSessionCookie(req) {
  const parts = [
    `${SECURITY.sessionCookieName}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: message, ...extra });
}

function readJsonBody(req, maxBytes = SECURITY.maxJsonBodyBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        const err = new Error('Dữ liệu gửi lên vượt quá dung lượng cho phép.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Định dạng JSON không hợp lệ.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function hasValidImageSignature(buf, ext) {
  if (buf.length < 12) return false;
  if (ext === '.jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.gif') return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46;
  if (ext === '.webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function saveBase64Image(dataUrl, folder) {
  if (typeof dataUrl !== 'string') {
    throw Object.assign(new Error('Dữ liệu hình ảnh không hợp lệ.'), { statusCode: 400 });
  }
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw Object.assign(new Error('Hình ảnh phải ở định dạng ảnh hợp lệ (JPG, PNG, WEBP, GIF).'), { statusCode: 400 });
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIMES.get(mime);
  if (!ext) {
    throw Object.assign(new Error('Định dạng ảnh không được hỗ trợ. Chỉ chấp nhận JPG, PNG, WEBP hoặc GIF.'), { statusCode: 400 });
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > SECURITY.maxImageBytes) {
    throw Object.assign(new Error('Kích thước ảnh vượt quá giới hạn 5MB.'), { statusCode: 400 });
  }
  if (!hasValidImageSignature(buffer, ext)) {
    throw Object.assign(new Error('Nội dung tệp không khớp định dạng ảnh hợp lệ.'), { statusCode: 400 });
  }

  const fileName = `${crypto.randomUUID()}${ext}`;
  const targetDir = path.join(UPLOADS_DIR, folder);
  fs.mkdirSync(targetDir, { recursive: true });
  const fullPath = path.join(targetDir, fileName);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${folder}/${fileName}`;
}

function saveBase64Document(base64Data, originalName) {
  if (typeof base64Data !== 'string' || !originalName) {
    throw Object.assign(new Error('Tệp tài liệu không hợp lệ.'), { statusCode: 400 });
  }
  const cleanOriginal = path.basename(String(originalName)).replace(/[\r\n"<>|?*:\\/]/g, '_');
  const ext = path.extname(cleanOriginal).toLowerCase();
  if (!ALLOWED_DOC_EXTS.has(ext)) {
    throw Object.assign(
      new Error('Định dạng tệp không được hỗ trợ. Hỗ trợ: PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, TXT, ZIP, ảnh.'),
      { statusCode: 400 }
    );
  }
  const rawBase64 = base64Data.includes(',') ? base64Data.slice(base64Data.indexOf(',') + 1) : base64Data;
  const buffer = Buffer.from(rawBase64.replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > SECURITY.maxDocBytes) {
    throw Object.assign(new Error('Tệp tài liệu vượt quá giới hạn 10MB.'), { statusCode: 400 });
  }

  const storedName = `${crypto.randomUUID()}${ext}`;
  const targetDir = path.join(UPLOADS_DIR, 'docs');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, storedName), buffer);
  return {
    filePath: `docs/${storedName}`,
    fileName: cleanOriginal,
    fileSize: buffer.length,
  };
}

function deleteUploadByUrl(urlPath) {
  if (!urlPath || typeof urlPath !== 'string' || !urlPath.startsWith('/uploads/')) return;
  const rel = urlPath.slice('/uploads/'.length);
  const full = path.resolve(UPLOADS_DIR, rel);
  if (!full.startsWith(path.resolve(UPLOADS_DIR))) return;
  try {
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch {
    // ignore cleanup failure
  }
}

function deleteUploadByRel(relPath) {
  if (!relPath || typeof relPath !== 'string') return;
  const full = path.resolve(UPLOADS_DIR, relPath);
  if (!full.startsWith(path.resolve(UPLOADS_DIR))) return;
  try {
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch {
    // ignore cleanup failure
  }
}

function serveFile(res, filePath, options = {}) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendError(res, 404, 'Không tìm thấy tệp.');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = options.contentType || MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const headers = {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': options.cacheControl || 'public, max-age=3600',
  };
  if (options.downloadName) {
    const fallback = options.downloadName.replace(/[^\x20-\x7E]/g, '_');
    headers['Content-Disposition'] = `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(options.downloadName)}`;
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

function getTodayVnDate() {
  // Format YYYY-MM-DD in Asia/Ho_Chi_Minh (+07:00)
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function getMondayOfDate(dateStr) {
  const parts = String(dateStr || getTodayVnDate()).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return getMondayOfDate(getTodayVnDate());
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const day = d.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const parts = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function csvEscape(val) {
  const s = String(val == null ? '' : val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

module.exports = {
  parseCookies,
  buildSessionCookie,
  buildClearSessionCookie,
  getClientIp,
  sendJson,
  sendError,
  readJsonBody,
  saveBase64Image,
  saveBase64Document,
  deleteUploadByUrl,
  deleteUploadByRel,
  serveFile,
  getTodayVnDate,
  getMondayOfDate,
  addDays,
  csvEscape,
};
