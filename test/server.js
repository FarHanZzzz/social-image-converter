// Test only: serves the built page and test pictures, and saves what the page makes. node server.js FILES OUT
const http = require('http'), fs = require('fs'), path = require('path'), [, , files, out] = process.argv;
fs.mkdirSync(out, { recursive: true });
http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (q.method === 'POST') return q.pipe(fs.createWriteStream(path.join(out, path.basename(p)))).on('finish', () => r.end('ok'));
  if (p === '/list') return r.end(JSON.stringify(fs.readdirSync(files)));
  const f = p === '/' ? path.join(__dirname, '../dist/social-image-converter.html') : path.join(files, path.basename(p));
  if (!fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': p === '/' ? 'text/html; charset=utf-8' : 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
}).listen(4173, '127.0.0.1', () => console.log('ready'));
