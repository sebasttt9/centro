const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const distDir = path.join(__dirname, '..', 'dist', 'frontend');
const port = Number(process.env.PORT || 4201);
const backendBaseUrl = process.env.BACKEND_URL || 'http://localhost:8000';
const backendUrl = new URL(backendBaseUrl);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function setCacheHeaders(res, filePath) {
  const fileName = path.basename(filePath);
  const isHtml = filePath.endsWith('.html');
  const isHashedAsset = /\.[a-f0-9]{16,}\./i.test(fileName);

  if (isHtml) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return;
  }

  // Never cache app shell runtime files to avoid serving stale UI after updates.
  if (/^(main|runtime|polyfills|styles)(\..+)?\.(js|css)$/i.test(fileName)) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return;
  }

  if (isHashedAsset) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }

  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
    setCacheHeaders(res, filePath);
    res.statusCode = 200;
    res.end(data);
  });
}

function proxyApi(req, res, reqPath) {
  const backendPath = reqPath.replace(/^\/api/, '') || '/';
  const isHttps = backendUrl.protocol === 'https:';
  const transport = isHttps ? https : http;

  const proxyReq = transport.request({
    protocol: backendUrl.protocol,
    hostname: backendUrl.hostname,
    port: backendUrl.port || (isHttps ? 443 : 80),
    method: req.method,
    path: `${backendPath}${req.url.includes('?') ? `?${req.url.split('?')[1]}` : ''}`,
    headers: {
      ...req.headers,
      host: backendUrl.host,
      origin: backendBaseUrl,
    },
  }, (proxyRes) => {
    res.statusCode = proxyRes.statusCode || 502;
    for (const [header, value] of Object.entries(proxyRes.headers)) {
      if (value !== undefined) {
        res.setHeader(header, value);
      }
    }
    proxyRes.pipe(res);
  });

  proxyReq.on('error', () => {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ detail: 'Backend unavailable' }));
  });

  req.pipe(proxyReq);
}

function requestLooksLikeStaticAsset(reqPath) {
  const fileName = path.basename(reqPath);
  if (fileName === 'robots.txt' || fileName === 'sitemap.xml' || fileName === 'manifest.webmanifest') {
    return true;
  }
  const ext = path.extname(fileName).toLowerCase();
  return ext.length > 0 && ext !== '.html';
}

const server = http.createServer((req, res) => {
  const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (reqPath === '/api' || reqPath.startsWith('/api/')) {
    proxyApi(req, res, reqPath);
    return;
  }
  let filePath = path.join(distDir, reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, ''));

  if (!filePath.startsWith(distDir)) {
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    fs.stat(filePath, (err2, stat2) => {
      if (!err2 && stat2.isFile()) {
        sendFile(res, filePath);
        return;
      }
      if (requestLooksLikeStaticAsset(reqPath)) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }
      sendFile(res, path.join(distDir, 'index.html'));
    });
  });
});

server.listen(port, () => {
  console.log(`Serving production build with cache headers at http://localhost:${port}`);
  console.log('Tip: run "npm run build:prod" before this command.');
});
