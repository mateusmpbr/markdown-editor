#!/usr/bin/env node
// Servidor local do editor Markdown — sem dependências externas.
// Uso: node server.js [pasta-de-documentos]   (padrão: ./docs)
// Variáveis: PORT (padrão 3000), HOST (padrão 127.0.0.1), MD_DIR

import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(APP_DIR, 'public');
const ROOT = path.resolve(process.argv[2] || process.env.MD_DIR || path.join(APP_DIR, 'docs'));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 20 * 1024 * 1024;
const MD_EXT = /\.(md|markdown|mdown|mkd)$/i;
const TRASH = '.lixeira';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const APP_CSP = [
  "default-src 'self'",
  'img-src * data: blob:',
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isInside = (base, target) => target.startsWith(base.endsWith(path.sep) ? base : base + path.sep);
const toRel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

function resolveDoc(rel, { markdown = true } = {}) {
  if (typeof rel !== 'string' || !rel.trim() || rel.includes('\0')) {
    throw new HttpError(400, 'Caminho inválido.');
  }
  const abs = path.resolve(ROOT, rel);
  if (!isInside(ROOT, abs)) throw new HttpError(403, 'Caminho fora da pasta de documentos.');
  if (markdown && !MD_EXT.test(abs)) {
    throw new HttpError(400, 'Apenas arquivos Markdown (.md) são permitidos.');
  }
  return abs;
}

async function listFiles(dir = ROOT) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(abs)));
    } else if (entry.isFile() && MD_EXT.test(entry.name)) {
      const st = await fs.stat(abs);
      files.push({ path: toRel(abs), size: st.size, mtime: st.mtimeMs });
    }
  }
  return files;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Conteúdo grande demais.'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeAtomic(abs, content) {
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, abs);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

async function serveFile(res, abs, extraHeaders = {}) {
  let st;
  try {
    st = await fs.stat(abs);
  } catch {
    throw new HttpError(404, 'Não encontrado.');
  }
  if (!st.isFile()) throw new HttpError(404, 'Não encontrado.');
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  createReadStream(abs).pipe(res);
}

async function handleApi(req, res, url) {
  const rel = url.searchParams.get('path');

  switch (`${req.method} ${url.pathname}`) {
    case 'GET /api/files': {
      const files = (await listFiles()).sort((a, b) => a.path.localeCompare(b.path, 'pt-BR'));
      return send(res, 200, { root: ROOT, files });
    }

    case 'GET /api/file': {
      const abs = resolveDoc(rel);
      try {
        const [content, st] = await Promise.all([fs.readFile(abs, 'utf8'), fs.stat(abs)]);
        return send(res, 200, content, 'text/plain; charset=utf-8', { 'X-Mtime': String(st.mtimeMs) });
      } catch (err) {
        if (err.code === 'ENOENT') throw new HttpError(404, 'Arquivo não encontrado.');
        throw err;
      }
    }

    case 'PUT /api/file': {
      const abs = resolveDoc(rel);
      const content = await readBody(req);
      const base = req.headers['x-base-mtime'];
      if (base && !req.headers['x-force']) {
        const st = await fs.stat(abs).catch(() => null);
        if (st && Math.abs(st.mtimeMs - Number(base)) > 1) {
          throw new HttpError(409, 'O arquivo foi modificado fora do editor.');
        }
      }
      await writeAtomic(abs, content);
      const st = await fs.stat(abs);
      return send(res, 200, { mtime: st.mtimeMs });
    }

    case 'POST /api/file': {
      const abs = resolveDoc(rel);
      const content = await readBody(req);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      try {
        await fs.writeFile(abs, content, { encoding: 'utf8', flag: 'wx' });
      } catch (err) {
        if (err.code === 'EEXIST') throw new HttpError(409, 'Já existe um arquivo com esse nome.');
        throw err;
      }
      const st = await fs.stat(abs);
      return send(res, 201, { path: toRel(abs), mtime: st.mtimeMs });
    }

    case 'DELETE /api/file': {
      // Não apaga de vez: move para a pasta .lixeira dentro da pasta de documentos.
      const abs = resolveDoc(rel);
      if (!(await exists(abs))) throw new HttpError(404, 'Arquivo não encontrado.');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const dest = path.join(ROOT, TRASH, `${stamp}__${toRel(abs).replace(/\//g, '__')}`);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.rename(abs, dest);
      return send(res, 200, { trashed: toRel(dest) });
    }

    case 'POST /api/rename': {
      let body;
      try {
        body = JSON.parse((await readBody(req)) || '{}');
      } catch {
        throw new HttpError(400, 'JSON inválido.');
      }
      const from = resolveDoc(body.from);
      const to = resolveDoc(body.to);
      if (!(await exists(from))) throw new HttpError(404, 'Arquivo não encontrado.');
      const caseOnly = from.toLowerCase() === to.toLowerCase();
      if (from !== to && !caseOnly && (await exists(to))) {
        throw new HttpError(409, 'Já existe um arquivo com esse nome.');
      }
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.rename(from, to);
      return send(res, 200, { path: toRel(to) });
    }
  }
  throw new HttpError(404, 'Rota não encontrada.');
}

const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
const checkHost = ['127.0.0.1', 'localhost', '::1'].includes(HOST);

async function handle(req, res) {
  // Protege contra DNS rebinding: só aceita requisições endereçadas ao localhost.
  if (checkHost && !LOCAL_HOSTS.has(req.headers.host)) throw new HttpError(403, 'Host não permitido.');

  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname.startsWith('/api/')) {
    // Cabeçalho personalizado força preflight CORS: outros sites não conseguem alterar arquivos.
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'md-editor') {
      throw new HttpError(403, 'Requisição recusada.');
    }
    return handleApi(req, res, url);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Método não permitido.');

  if (pathname.startsWith('/raw/')) {
    // Arquivos da pasta de documentos (ex.: imagens referenciadas no Markdown).
    const abs = resolveDoc(pathname.slice(5), { markdown: false });
    return serveFile(res, abs, { 'Content-Security-Policy': 'sandbox' });
  }

  const abs = path.resolve(PUBLIC_DIR, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!isInside(PUBLIC_DIR, abs)) throw new HttpError(403, 'Proibido.');
  return serveFile(res, abs, { 'Content-Security-Policy': APP_CSP });
}

await fs.mkdir(ROOT, { recursive: true });

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = err.status || (err instanceof URIError ? 400 : 500);
    if (status === 500) console.error(err);
    if (res.headersSent) return res.destroy();
    send(res, status, err.status ? err.message : 'Erro interno do servidor.', 'text/plain; charset=utf-8');
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`A porta ${PORT} já está em uso. Tente: PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  console.log(`\n  Editor Markdown rodando em  http://${shown}:${PORT}`);
  console.log(`  Pasta de documentos:        ${ROOT}\n`);
  console.log('  Pressione Ctrl+C para encerrar.\n');
});
