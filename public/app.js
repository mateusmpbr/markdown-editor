import { renderMarkdown, escapeHtml } from './markdown.js';

const $ = (sel) => document.querySelector(sel);
const editor = $('#editor');
const preview = $('#preview');
const previewPane = $('.preview-pane');
const editorPane = $('.editor-pane');
const workspace = $('.workspace');
const fileList = $('#file-list');
const outline = $('#outline');
const filterInput = $('#filter');
const docName = $('#doc-name');
const saveStatus = $('#save-status');

const AUTOSAVE_MS = 800;
const MD_NAME = /\.(md|markdown|mdown|mkd)$/i;

const state = {
  files: [],
  current: null,
  mtime: null,
  dirty: false,
  saveTimer: null,
  saveChain: Promise.resolve(),
};

// ================================================================ API

async function request(method, url, { body, headers = {} } = {}) {
  const res = await fetch(url, { method, body, headers: { 'X-Requested-With': 'md-editor', ...headers } });
  if (!res.ok) {
    const err = new Error((await res.text()) || res.statusText);
    err.status = res.status;
    throw err;
  }
  return res;
}

const fileUrl = (p) => '/api/file?path=' + encodeURIComponent(p);
const TEXT = { 'Content-Type': 'text/plain; charset=utf-8' };

const api = {
  list: () => request('GET', '/api/files').then((r) => r.json()),
  read: (p) => request('GET', fileUrl(p)),
  save: (p, content, headers) =>
    request('PUT', fileUrl(p), { body: content, headers: { ...TEXT, ...headers } }).then((r) => r.json()),
  create: (p, content) => request('POST', fileUrl(p), { body: content, headers: TEXT }).then((r) => r.json()),
  remove: (p) => request('DELETE', fileUrl(p)),
  rename: (from, to) =>
    request('POST', '/api/rename', {
      body: JSON.stringify({ from, to }),
      headers: { 'Content-Type': 'application/json' },
    }).then((r) => r.json()),
};

// ================================================================ avisos

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => {
    el.classList.add('hide');
    setTimeout(() => el.remove(), 300);
  }, type === 'error' ? 6000 : 2800);
}

function setStatus(kind, detail = '') {
  const labels = { saved: 'Salvo', saving: 'Salvando…', dirty: 'Não salvo', error: 'Erro ao salvar' };
  saveStatus.className = `status ${kind}`;
  saveStatus.textContent = labels[kind] || '';
  saveStatus.title = detail;
}

// ================================================================ visualização

const dirOf = (p) => (p && p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

function rawBase() {
  const dir = dirOf(state.current);
  return '/raw/' + (dir ? dir.split('/').map(encodeURIComponent).join('/') + '/' : '');
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

function render() {
  const { html, headings } = renderMarkdown(editor.value, { base: rawBase() });
  preview.innerHTML = html || `<p class="empty">${state.current ? 'Comece a escrever…' : 'Selecione ou crie um arquivo.'}</p>`;
  renderOutline(headings);
  updateStats();
}

function renderOutline(headings) {
  if (!headings.length) {
    outline.innerHTML = '<li class="muted">Sem títulos</li>';
    return;
  }
  outline.replaceChildren(
    ...headings.map((h, index) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = '#' + h.id;
      a.textContent = h.text || '(sem título)';
      a.title = h.text;
      a.dataset.index = index;
      a.style.paddingLeft = `${8 + (h.level - 1) * 12}px`;
      li.append(a);
      return li;
    }),
  );
}

function updateStats() {
  const text = editor.value;
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  const minutes = Math.max(1, Math.round(words / 200));
  $('#stats').textContent = state.current
    ? `${words.toLocaleString('pt-BR')} palavras · ${text.length.toLocaleString('pt-BR')} caracteres · ~${minutes} min de leitura`
    : '';
}

function updateCursor() {
  if (!state.current) {
    $('#cursor').textContent = '';
    return;
  }
  const before = editor.value.slice(0, editor.selectionStart);
  const line = before.split('\n').length;
  const col = editor.selectionStart - before.lastIndexOf('\n');
  $('#cursor').textContent = `Ln ${line}, Col ${col}`;
}

// ================================================================ arquivos

async function refreshFiles() {
  const { root, files } = await api.list();
  state.files = files;
  $('#root-path').textContent = root;
  $('#root-path').title = 'Pasta de documentos: ' + root;
  renderFiles();
  return files;
}

function renderFiles() {
  const filter = filterInput.value.trim().toLowerCase();
  const items = state.files.filter((f) => f.path.toLowerCase().includes(filter));
  if (!items.length) {
    fileList.innerHTML = `<li class="muted">${state.files.length ? 'Nenhum arquivo encontrado.' : 'Nenhum arquivo. Clique em + para criar.'}</li>`;
    return;
  }
  fileList.replaceChildren(
    ...items.map((file) => {
      const li = document.createElement('li');
      li.className = 'file-item' + (file.path === state.current ? ' active' : '');
      li.dataset.path = file.path;
      li.title = file.path;

      const name = document.createElement('span');
      name.className = 'name';
      const slash = file.path.lastIndexOf('/');
      name.textContent = file.path.slice(slash + 1);
      if (slash >= 0) {
        const dir = document.createElement('span');
        dir.className = 'dir';
        dir.textContent = file.path.slice(0, slash + 1);
        name.prepend(dir);
      }

      const actions = document.createElement('span');
      actions.className = 'actions';
      actions.innerHTML =
        '<button data-act="rename" title="Renomear / mover">✎</button><button data-act="delete" title="Mover para a lixeira">✕</button>';
      li.append(name, actions);
      return li;
    }),
  );
}

function closeDocument() {
  clearTimeout(state.saveTimer);
  Object.assign(state, { current: null, mtime: null, dirty: false });
  editor.value = '';
  editor.disabled = true;
  editor.placeholder = 'Selecione um arquivo na barra lateral ou crie um novo com +';
  docName.textContent = 'Nenhum arquivo';
  document.title = 'Editor Markdown';
  setStatus('');
  render();
  renderFiles();
  updateCursor();
}

async function openFile(path, { force = false, skipFlush = false } = {}) {
  if (path === state.current && !force) return;
  if (!skipFlush) await flushSave();
  try {
    const res = await api.read(path);
    const text = await res.text();
    Object.assign(state, { current: path, mtime: Number(res.headers.get('X-Mtime')), dirty: false });
    editor.disabled = false;
    editor.placeholder = 'Escreva em Markdown…';
    editor.value = text;
    editor.setSelectionRange(0, 0);
    editor.scrollTop = 0;
    previewPane.scrollTop = 0;
    localStorage.setItem('md:last', path);
    docName.textContent = path;
    document.title = `${path.split('/').pop()} — Editor Markdown`;
    setStatus('saved');
    render();
    renderFiles();
    updateCursor();
  } catch (err) {
    toast(`Não foi possível abrir "${path}": ${err.message}`, 'error');
  }
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(save, AUTOSAVE_MS);
}

function save(options) {
  clearTimeout(state.saveTimer);
  state.saveChain = state.saveChain.then(() => doSave(options)).catch(() => {});
  return state.saveChain;
}

async function flushSave() {
  if (state.dirty) save();
  await state.saveChain;
}

async function doSave({ force = false } = {}) {
  if (!state.current || !state.dirty) return;
  const path = state.current;
  const content = editor.value;
  setStatus('saving');
  try {
    const headers = { 'X-Base-Mtime': String(state.mtime ?? '') };
    if (force) headers['X-Force'] = '1';
    const { mtime } = await api.save(path, content, headers);
    if (path !== state.current) return;
    state.mtime = mtime;
    const file = state.files.find((f) => f.path === path);
    if (file) file.mtime = mtime;
    if (editor.value === content) {
      state.dirty = false;
      setStatus('saved');
    } else {
      setStatus('dirty');
      scheduleSave();
    }
  } catch (err) {
    if (err.status === 409 && path === state.current) {
      const overwrite = confirm(
        `"${path}" foi alterado fora do editor.\n\nOK: sobrescrever com a sua versão\nCancelar: descartar suas alterações e recarregar do disco`,
      );
      if (overwrite) return doSave({ force: true });
      state.dirty = false;
      return openFile(path, { force: true, skipFlush: true });
    }
    setStatus('error', err.message);
    toast(`Erro ao salvar: ${err.message}`, 'error');
  }
}

function normalizeName(name) {
  name = name.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  return MD_NAME.test(name) ? name : name + '.md';
}

async function newFile() {
  const dir = dirOf(state.current);
  const input = prompt('Nome do novo arquivo (pode incluir pastas, ex.: notas/ideias.md):', dir ? `${dir}/sem-titulo.md` : 'sem-titulo.md');
  if (!input?.trim()) return;
  const name = normalizeName(input);
  const title = name.split('/').pop().replace(MD_NAME, '').replace(/[-_]+/g, ' ');
  try {
    const { path } = await api.create(name, `# ${title}\n\n`);
    await refreshFiles();
    await openFile(path);
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function renameFile(path) {
  const input = prompt('Novo nome ou caminho:', path);
  if (!input?.trim()) return;
  const to = normalizeName(input);
  if (to === path) return;
  try {
    if (path === state.current) await flushSave();
    const result = await api.rename(path, to);
    if (state.current === path) {
      state.current = result.path;
      localStorage.setItem('md:last', result.path);
      docName.textContent = result.path;
      document.title = `${result.path.split('/').pop()} — Editor Markdown`;
      render();
    }
    await refreshFiles();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteFile(path) {
  if (!confirm(`Mover "${path}" para a lixeira?\n\n(Ele fica guardado na pasta .lixeira dentro da pasta de documentos.)`)) return;
  try {
    if (path === state.current) {
      clearTimeout(state.saveTimer);
      state.dirty = false;
      await state.saveChain;
    }
    await api.remove(path);
    if (path === state.current) closeDocument();
    await refreshFiles();
    toast('Arquivo movido para .lixeira/');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ================================================================ edição

/** Substitui um trecho mantendo o histórico de desfazer (Ctrl+Z) do navegador. */
function replaceRange(start, end, text, selStart, selEnd) {
  editor.focus();
  editor.setSelectionRange(start, end);
  let ok = true;
  if (text) ok = document.execCommand('insertText', false, text);
  else if (start !== end) ok = document.execCommand('delete');
  if (!ok) {
    editor.setRangeText(text, start, end, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (selStart != null) editor.setSelectionRange(selStart, selEnd ?? selStart);
}

function wrap(before, after, placeholder) {
  const { selectionStart: s, selectionEnd: e, value: v } = editor;
  const sel = v.slice(s, e);
  if (v.slice(s - before.length, s) === before && v.slice(e, e + after.length) === after) {
    replaceRange(s - before.length, e + after.length, sel, s - before.length, e - before.length);
  } else if (sel.length >= before.length + after.length && sel.startsWith(before) && sel.endsWith(after)) {
    const inner = sel.slice(before.length, sel.length - after.length);
    replaceRange(s, e, inner, s, s + inner.length);
  } else {
    const inner = sel || placeholder;
    replaceRange(s, e, before + inner + after, s + before.length, s + before.length + inner.length);
  }
}

function selectedLines() {
  const { selectionStart: s, value: v } = editor;
  let e = editor.selectionEnd;
  if (e > s && v[e - 1] === '\n') e--;
  const start = v.lastIndexOf('\n', s - 1) + 1;
  let end = v.indexOf('\n', e);
  if (end < 0) end = v.length;
  return [start, end];
}

function transformLines(fn) {
  const [start, end] = selectedLines();
  const lines = editor.value.slice(start, end).split('\n');
  const out = fn(lines).join('\n');
  replaceRange(start, end, out, start, start + out.length);
}

const LIST_PREFIX = /^(\s*)(?:[-*+] (?:\[[ xX]\] )?|\d+[.)] )/;

function toggleLinePrefix(prefix, matcher, { stripList = true } = {}) {
  transformLines((lines) => {
    const content = lines.filter((l) => l.trim());
    const all = content.length > 0 && content.every((l) => matcher.test(l));
    return lines.map((l, i) => {
      if (!l.trim() && lines.length > 1) return l;
      if (all) return l.replace(matcher, '$1');
      const base = stripList ? l.replace(LIST_PREFIX, '$1') : l;
      const indent = base.match(/^\s*/)[0];
      return indent + (typeof prefix === 'function' ? prefix(i) : prefix) + base.slice(indent.length);
    });
  });
}

function setHeading(level) {
  transformLines((lines) =>
    lines.map((l) => {
      const m = l.match(/^(#{1,6})\s+/);
      const text = l.replace(/^#{1,6}\s+/, '');
      return m && m[1].length === level ? text : '#'.repeat(level) + ' ' + text;
    }),
  );
}

function insertBlock(text, selectFrom = 0, selectLength = 0) {
  const { selectionStart: s, selectionEnd: e, value: v } = editor;
  const before = v.slice(0, s);
  const pre = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const after = v.slice(e);
  const post = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const at = s + pre.length + selectFrom;
  replaceRange(s, e, pre + text + post, at, at + selectLength);
}

const actions = {
  h1: () => setHeading(1),
  h2: () => setHeading(2),
  h3: () => setHeading(3),
  bold: () => wrap('**', '**', 'texto em negrito'),
  italic: () => wrap('*', '*', 'texto em itálico'),
  strike: () => wrap('~~', '~~', 'texto tachado'),
  mark: () => wrap('==', '==', 'texto destacado'),
  code: () => {
    const sel = editor.value.slice(editor.selectionStart, editor.selectionEnd);
    if (sel.includes('\n')) wrap('```\n', '\n```', '');
    else if (!sel && /(^|\n)$/.test(editor.value.slice(0, editor.selectionStart))) insertBlock('```\n\n```', 4);
    else wrap('`', '`', 'código');
  },
  ul: () => toggleLinePrefix('- ', /^(\s*)[-*+] (?!\[[ xX]\] )/),
  ol: () => toggleLinePrefix((i) => `${i + 1}. `, /^(\s*)\d+[.)] /),
  task: () => toggleLinePrefix('- [ ] ', /^(\s*)[-*+] \[[ xX]\] /),
  quote: () => toggleLinePrefix('> ', /^(\s*)> ?/, { stripList: false }),
  link: () => {
    const { selectionStart: s, selectionEnd: e, value: v } = editor;
    const sel = v.slice(s, e);
    if (/^(https?:\/\/|www\.)\S+$/.test(sel)) {
      replaceRange(s, e, `[texto](${sel})`, s + 1, s + 6);
    } else {
      const label = sel || 'texto do link';
      const urlAt = s + label.length + 3;
      replaceRange(s, e, `[${label}](https://)`, urlAt, urlAt + 8);
    }
  },
  image: () => {
    const { selectionStart: s, selectionEnd: e, value: v } = editor;
    const alt = v.slice(s, e) || 'descrição';
    const urlAt = s + alt.length + 4;
    replaceRange(s, e, `![${alt}](caminho/da/imagem.png)`, urlAt, urlAt + 23);
  },
  table: () =>
    insertBlock('| Coluna 1 | Coluna 2 | Coluna 3 |\n| -------- | :------: | -------: |\n| texto    |  texto   |    texto |', 2, 8),
  hr: () => insertBlock('---', 3),
};

function indentLines(outdent) {
  const { selectionStart: s, selectionEnd: e, value: v } = editor;
  const multiLine = v.slice(s, e).includes('\n');
  if (!outdent && !multiLine) {
    // Num item de lista vazio ou no começo da linha, indenta a linha inteira; senão insere espaços.
    const lineStart = v.lastIndexOf('\n', s - 1) + 1;
    const beforeCaret = v.slice(lineStart, s);
    if (!LIST_PREFIX.test(beforeCaret) || s !== e) {
      replaceRange(s, e, '  ', s + 2);
      return;
    }
  }
  const [start] = selectedLines();
  const caretOffset = s - start;
  let firstDelta = 0;
  transformLines((lines) =>
    lines.map((l, i) => {
      const next = outdent ? l.replace(/^( {1,2}|\t)/, '') : '  ' + l;
      if (i === 0) firstDelta = next.length - l.length;
      return next;
    }),
  );
  if (!multiLine) {
    const pos = Math.max(start, start + caretOffset + firstDelta);
    editor.setSelectionRange(pos, pos);
  }
}

/** Ao pressionar Enter numa lista ou citação, continua com o próximo marcador. */
function continueBlock() {
  const { selectionStart: s, selectionEnd: e, value: v } = editor;
  if (s !== e) return false;
  const lineStart = v.lastIndexOf('\n', s - 1) + 1;
  let lineEnd = v.indexOf('\n', s);
  if (lineEnd < 0) lineEnd = v.length;
  const line = v.slice(lineStart, s);
  const rest = v.slice(s, lineEnd);

  const m = line.match(/^((?:\s*>)*\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/);
  if (m) {
    const [, lead, marker, num, delim, space, task, content] = m;
    if (!(content + rest).trim()) {
      replaceRange(lineStart, s, ''); // item vazio: encerra a lista
      return true;
    }
    const next = num ? `${Number(num) + 1}${delim}` : marker;
    const insert = `\n${lead}${next}${space}${task ? '[ ] ' : ''}`;
    replaceRange(s, s, insert, s + insert.length);
    return true;
  }

  const q = line.match(/^((?:\s*>)+\s?)(.*)$/);
  if (q) {
    if (!(q[2] + rest).trim()) {
      replaceRange(lineStart, s, '');
      return true;
    }
    replaceRange(s, s, '\n' + q[1], s + 1 + q[1].length);
    return true;
  }
  return false;
}

/** Marca/desmarca a n-ésima tarefa (- [ ]) no texto-fonte. */
function toggleTask(checkbox) {
  if (!state.current) return;
  const index = [...preview.querySelectorAll('input[type="checkbox"]')].indexOf(checkbox);
  const re = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(\][ \t])/;
  let pos = 0;
  let n = 0;
  let fence = null;
  for (const line of editor.value.split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = null;
    } else if (f) {
      fence = f[1];
    } else {
      const m = line.match(re);
      if (m && n++ === index) {
        const at = pos + m[1].length;
        const keepTop = editor.scrollTop;
        replaceRange(at, at + 1, m[2] === ' ' ? 'x' : ' ');
        editor.scrollTop = keepTop;
        return;
      }
    }
    pos += line.length + 1;
  }
}

// ================================================================ posição no editor

const mirror = document.createElement('div');
mirror.className = 'editor-mirror';
document.body.append(mirror);

/** Distância (px) do topo do editor até o caractere `pos`, considerando quebras de linha. */
function offsetOf(pos) {
  const cs = getComputedStyle(editor);
  for (const prop of ['fontFamily', 'fontSize', 'lineHeight', 'letterSpacing', 'tabSize', 'paddingTop', 'paddingLeft', 'paddingRight']) {
    mirror.style[prop] = cs[prop];
  }
  mirror.style.width = editor.clientWidth + 'px';
  mirror.textContent = editor.value.slice(0, pos);
  const marker = document.createElement('span');
  marker.textContent = '​';
  mirror.append(marker);
  return marker.offsetTop;
}

function jumpToHeading(index) {
  let n = 0;
  let pos = 0;
  let fence = null;
  const lines = editor.value.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0]) fence = null;
    } else if (f) {
      fence = f[1];
    } else {
      const isAtx = /^ {0,3}#{1,6}(\s|$)/.test(line);
      const isSetext = line.trim() && /^ {0,3}(=+|-+)\s*$/.test(lines[i + 1] || '') && !/^\s*([-*+]|\d+[.)])\s/.test(line);
      if (isAtx || isSetext) {
        if (n++ === index) {
          editor.focus({ preventScroll: true });
          editor.setSelectionRange(pos, pos);
          editor.scrollTop = Math.max(0, offsetOf(pos) - 24);
          updateCursor();
          return;
        }
      }
    }
    pos += line.length + 1;
  }
}

// ================================================================ interface

function setView(view) {
  document.body.dataset.view = view;
  localStorage.setItem('md:view', view);
  document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
}

function toggleSidebar() {
  const hidden = document.body.classList.toggle('no-sidebar');
  localStorage.setItem('md:sidebar', hidden ? 'hidden' : 'shown');
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('md:theme', next);
}

async function exportHtml() {
  if (!state.current) return toast('Abra um arquivo para exportar.', 'warn');
  const css = await fetch('/preview.css').then((r) => r.text());
  const title = state.current.split('/').pop().replace(MD_NAME, '');
  const { html } = renderMarkdown(editor.value);
  const doc = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body { margin: 0; background: #fff; }
${css}
</style>
</head>
<body>
<article class="markdown-body">
${html}</article>
</body>
</html>
`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
  a.download = `${title}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function resolveRelative(href) {
  const parts = href.startsWith('/') ? [] : dirOf(state.current).split('/').filter(Boolean);
  for (const seg of decodeURIComponent(href).split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

// Rolagem sincronizada entre editor e visualização.
let scrollLeader = null;
let scrollTimer = null;
function syncScroll(from, to) {
  if (document.body.dataset.view !== 'split' || scrollLeader === to) return;
  scrollLeader = from;
  const max = from.scrollHeight - from.clientHeight;
  const ratio = max > 0 ? from.scrollTop / max : 0;
  to.scrollTop = ratio * (to.scrollHeight - to.clientHeight);
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => (scrollLeader = null), 100);
}

// ================================================================ eventos

editor.addEventListener('input', () => {
  if (!state.current) return;
  state.dirty = true;
  setStatus('dirty');
  scheduleSave();
  scheduleRender();
});

editor.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && !e.shiftKey) {
    const action = { b: 'bold', i: 'italic', k: 'link' }[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      actions[action]();
      return;
    }
  }
  if (e.key === 'Tab' && !mod && !e.altKey) {
    e.preventDefault();
    indentLines(e.shiftKey);
  } else if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && !e.isComposing) {
    if (continueBlock()) e.preventDefault();
  }
});

document.addEventListener('selectionchange', () => {
  if (document.activeElement === editor) updateCursor();
});

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === 's') {
    e.preventDefault();
    if (state.dirty) save();
    else if (state.current) setStatus('saved');
  } else if (mod && key === '\\') {
    e.preventDefault();
    toggleSidebar();
  } else if (mod && e.altKey && key === 'n') {
    e.preventDefault();
    newFile();
  } else if (e.altKey && !mod && ['1', '2', '3'].includes(e.key)) {
    e.preventDefault();
    setView(['editor', 'split', 'preview'][Number(e.key) - 1]);
  }
});

$('#toolbar').addEventListener('mousedown', (e) => e.preventDefault()); // mantém a seleção do editor
$('#toolbar').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (btn && state.current) actions[btn.dataset.action]();
});

fileList.addEventListener('click', (e) => {
  const item = e.target.closest('.file-item');
  if (!item) return;
  const act = e.target.closest('button')?.dataset.act;
  if (act === 'rename') renameFile(item.dataset.path);
  else if (act === 'delete') deleteFile(item.dataset.path);
  else openFile(item.dataset.path);
});
fileList.addEventListener('dblclick', (e) => {
  const item = e.target.closest('.file-item');
  if (item && !e.target.closest('button')) renameFile(item.dataset.path);
});

filterInput.addEventListener('input', renderFiles);
filterInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') fileList.querySelector('.file-item')?.click();
  if (e.key === 'Escape') {
    filterInput.value = '';
    renderFiles();
  }
});

outline.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  const view = document.body.dataset.view;
  if (view !== 'editor') document.getElementById(a.getAttribute('href').slice(1))?.scrollIntoView({ block: 'start' });
  if (view !== 'preview') {
    scrollLeader = editor; // evita que a rolagem sincronizada desfaça o salto da visualização
    jumpToHeading(Number(a.dataset.index));
  }
});

preview.addEventListener('click', (e) => {
  const checkbox = e.target.closest('input[type="checkbox"]');
  if (checkbox) {
    e.preventDefault();
    toggleTask(checkbox);
    return;
  }
  const a = e.target.closest('a');
  const href = a?.getAttribute('href');
  if (!href) return;
  e.preventDefault();
  if (href.startsWith('#')) {
    document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth' });
  } else if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
    window.open(href, '_blank', 'noopener');
  } else {
    const [target] = href.split('#');
    if (MD_NAME.test(target)) {
      const path = resolveRelative(target);
      if (state.files.some((f) => f.path === path)) openFile(path);
      else toast(`Arquivo não encontrado: ${path}`, 'error');
    } else {
      window.open(rawBase() + href, '_blank', 'noopener');
    }
  }
});

editor.addEventListener('scroll', () => syncScroll(editor, previewPane), { passive: true });
previewPane.addEventListener('scroll', () => syncScroll(previewPane, editor), { passive: true });

document.querySelectorAll('.segmented button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
$('#toggle-sidebar').addEventListener('click', toggleSidebar);
$('#theme').addEventListener('click', toggleTheme);
$('#new-file').addEventListener('click', newFile);
$('#export').addEventListener('click', exportHtml);
$('#print').addEventListener('click', () => window.print());

// Redimensionar painéis.
const divider = $('.divider');
divider.addEventListener('pointerdown', (e) => {
  divider.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
  const move = (ev) => {
    const r = workspace.getBoundingClientRect();
    const pct = Math.min(80, Math.max(20, ((ev.clientX - r.left) / r.width) * 100));
    editorPane.style.flexBasis = pct.toFixed(1) + '%';
  };
  const up = () => {
    divider.removeEventListener('pointermove', move);
    divider.removeEventListener('pointerup', up);
    document.body.classList.remove('resizing');
    localStorage.setItem('md:split', editorPane.style.flexBasis);
  };
  divider.addEventListener('pointermove', move);
  divider.addEventListener('pointerup', up);
});

// Ao voltar para a janela: atualiza a lista e recarrega o arquivo se ele mudou no disco.
window.addEventListener('focus', async () => {
  try {
    const files = await refreshFiles();
    if (!state.current) return;
    const file = files.find((f) => f.path === state.current);
    if (!file) {
      toast('O arquivo aberto foi removido ou renomeado fora do editor.', 'warn');
      return;
    }
    if (!state.dirty && Math.abs(file.mtime - state.mtime) > 1) {
      const { selectionStart, selectionEnd, scrollTop } = editor;
      await openFile(state.current, { force: true });
      editor.setSelectionRange(Math.min(selectionStart, editor.value.length), Math.min(selectionEnd, editor.value.length));
      editor.scrollTop = scrollTop;
      toast('Arquivo recarregado: ele foi alterado fora do editor.');
    }
  } catch {
    /* servidor indisponível; tenta de novo no próximo foco */
  }
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) {
    save();
    e.preventDefault();
    e.returnValue = '';
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && state.dirty) save();
});

// ================================================================ início

async function init() {
  setView(localStorage.getItem('md:view') || 'split');
  if (localStorage.getItem('md:sidebar') === 'hidden') document.body.classList.add('no-sidebar');
  const split = localStorage.getItem('md:split');
  if (split) editorPane.style.flexBasis = split;
  closeDocument();
  try {
    const files = await refreshFiles();
    const last = localStorage.getItem('md:last');
    const target = files.find((f) => f.path === last)?.path || files[0]?.path;
    if (target) await openFile(target);
  } catch (err) {
    toast(`Não foi possível conectar ao servidor: ${err.message}`, 'error');
  }
}

init();
