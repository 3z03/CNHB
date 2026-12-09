'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { PORT, HOST, SECURITY, UPLOADS_DIR } = require('./src/config');
const { getDb, closeDb } = require('./src/db');
const auth = require('./src/auth');
const httpUtils = require('./src/http-utils');
const { handleApi } = require('./src/routes');

const PUBLIC_DIR = path.resolve(__dirname, 'public');

const SPA_ROUTES = new Set([
  '/',
  '/thong-tin',
  '/tuyen-sinh',
  '/giao-vien',
  '/noi-quy',
  '/dang-nhap',
  '/thoi-khoa-bieu',
  '/tai-lieu',
  '/vi-pham',
  '/xep-hang',
  '/phan-cong-truc-tuan',
  '/tai-khoan',
]);

function isSpaRoute(cleanRoute) {
  return SPA_ROUTES.has(cleanRoute) || /^\/post\/\d+$/.test(cleanRoute);
}

function createServer() {
  const db = getDb();

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    let urlObj;
    try {
      urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      return httpUtils.sendError(res, 400, 'URL không hợp lệ.');
    }

    const pathname = decodeURIComponent(urlObj.pathname);
    const cookies = httpUtils.parseCookies(req);
    const sessionToken = cookies[SECURITY.sessionCookieName] || '';
    const currentUser = auth.getUserBySessionToken(db, sessionToken);

    try {
      if (pathname === '/healthz' && req.method === 'GET') {
        return httpUtils.sendJson(res, 200, { status: 'ok' });
      }

      if (pathname.startsWith('/api/')) {
        return await handleApi(req, res, urlObj, db, currentUser, sessionToken);
      }

      // Uploaded files: violations & private student avatars require non-guest member authentication
      if (pathname.startsWith('/uploads/') && req.method === 'GET') {
        const rel = pathname.slice('/uploads/'.length);
        const segments = rel.split('/').filter(Boolean);
        if (segments.length !== 2) {
          return httpUtils.sendError(res, 404, 'Không tìm thấy tệp.');
        }
        const [folder, filename] = segments;
        if (!['news', 'teachers', 'admissions', 'violations', 'avatars'].includes(folder)) {
          return httpUtils.sendError(res, 403, 'Không được phép truy cập thư mục này.');
        }
        if (folder === 'violations' || folder === 'avatars') {
          if (!currentUser) return httpUtils.sendError(res, 401, 'Cần đăng nhập để xem hình ảnh nội bộ.');
          if (auth.isGuest(currentUser)) return httpUtils.sendError(res, 403, 'Tài khoản khách không được xem ảnh nội bộ.');
        }
        if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
          return httpUtils.sendError(res, 400, 'Tên tệp không hợp lệ.');
        }
        const fullPath = path.resolve(UPLOADS_DIR, folder, filename);
        if (!fullPath.startsWith(path.resolve(UPLOADS_DIR, folder))) {
          return httpUtils.sendError(res, 403, 'Đường dẫn không hợp lệ.');
        }
        return httpUtils.serveFile(res, fullPath, {
          cacheControl: folder === 'violations' || folder === 'avatars' ? 'private, max-age=86400' : 'public, max-age=604800',
        });
      }

      if (req.method === 'GET') {
        const normalizedPath = pathname === '/' ? '/index.html' : pathname;
        const candidate = path.resolve(PUBLIC_DIR, `.${normalizedPath}`);
        if (
          candidate.startsWith(PUBLIC_DIR) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          const isHtml = candidate.endsWith('.html');
          return httpUtils.serveFile(res, candidate, {
            cacheControl: isHtml ? 'no-cache' : 'public, max-age=3600',
          });
        }

        const cleanRoute = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
        if (isSpaRoute(cleanRoute)) {
          return httpUtils.serveFile(res, path.join(PUBLIC_DIR, 'index.html'), {
            cacheControl: 'no-cache',
          });
        }

        const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'));
        res.writeHead(404, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(html);
        return;
      }

      return httpUtils.sendError(res, 405, 'Phương thức không được hỗ trợ.');
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) {
        console.error('[Server Error]', err);
      }
      if (!res.headersSent) {
        httpUtils.sendError(res, status, status >= 500 ? 'Lỗi máy chủ nội bộ.' : err.message);
      }
    }
  });

  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`CNHB School Portal running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer };
