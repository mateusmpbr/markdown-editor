// Parser Markdown sem dependências: subconjunto prático de CommonMark + GitHub Flavored Markdown.
// Suporta: títulos (ATX e setext), parágrafos, ênfase, negrito, tachado, ==marca==, código inline,
// blocos de código cercados, citações, alertas do GitHub (> [!NOTE]), listas (aninhadas, ordenadas,
// de tarefas), tabelas com alinhamento, linhas horizontais, links, imagens, autolinks e quebras de linha.
// Todo HTML no texto é escapado, então o resultado é seguro para innerHTML.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const RE = {
  blank: /^\s*$/,
  fence: /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/,
  atx: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
  hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
  quote: /^ {0,3}> ?/,
  list: /^( *)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/,
  tableSep: /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/,
  setext1: /^ {0,3}=+[ \t]*$/,
  setext2: /^ {0,3}-+[ \t]*$/,
  task: /^\[([ xX])\][ \t]+(.*)$/s,
  alert: /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/i,
};

const ALERT_TITLES = {
  note: 'Nota',
  tip: 'Dica',
  important: 'Importante',
  warning: 'Atenção',
  caution: 'Cuidado',
};

function safeUrl(url, { image = false, base = '' } = {}) {
  url = url.trim();
  const plain = url.replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
  if (/^(javascript|vbscript|file):/.test(plain)) return '#';
  if (plain.startsWith('data:') && !(image && /^data:image\/(png|gif|jpe?g|webp|avif|svg\+xml)[;,]/.test(plain))) {
    return '#';
  }
  if (image && base && !/^([a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(url)) url = base + url;
  return escapeHtml(url);
}

const titleAttr = (t) => (t ? ` title="${escapeHtml(t)}"` : '');

// ---------------------------------------------------------------- inline

function inline(src, ctx) {
  const tokens = [];
  const stash = (html) => `\u0000${tokens.push(html) - 1}\u0000`;

  const render = (text) => {
    // Código inline primeiro: nada dentro dele é interpretado.
    text = text.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, __, code) =>
      stash(`<code>${escapeHtml(code.replace(/^ ([\s\S]*[^ ][\s\S]*) $/, '$1'))}</code>`),
    );
    // Quebra de linha com barra invertida e caracteres escapados.
    text = text.replace(/\\\n/g, () => stash('<br>\n'));
    text = text.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, (_, c) => stash(escapeHtml(c)));
    // Imagens e links.
    text = text.replace(
      /!\[([^\]]*)\]\(\s*<?([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+["']([^"']*)["'])?\s*\)/g,
      (_, alt, url, title) =>
        stash(
          `<img src="${safeUrl(url, { image: true, base: ctx.base })}" alt="${escapeHtml(alt)}"${titleAttr(title)} loading="lazy">`,
        ),
    );
    text = text.replace(
      /\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+["']([^"']*)["'])?\s*\)/g,
      (_, label, url, title) => stash(`<a href="${safeUrl(url)}"${titleAttr(title)}>${render(label)}</a>`),
    );
    // Autolinks.
    text = text.replace(/<((?:https?|ftp|mailto):[^\s<>]+)>/gi, (_, url) =>
      stash(`<a href="${safeUrl(url)}">${escapeHtml(url)}</a>`),
    );
    text = text.replace(/<([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)>/g, (_, email) =>
      stash(`<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`),
    );
    text = text.replace(
      /(^|[\s(])((?:https?:\/\/|www\.)[^\s<\u0000]*[^\s<\u0000.,:;"')\]!?*_~])/gi,
      (_, pre, url) =>
        pre + stash(`<a href="${safeUrl(/^www\./i.test(url) ? 'http://' + url : url)}">${escapeHtml(url)}</a>`),
    );

    text = escapeHtml(text);

    // Quebra de linha com dois espaços no fim.
    text = text.replace(/ {2,}\n/g, '<br>\n');
    // Ênfases.
    text = text.replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>');
    text = text.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, '$1<strong>$2</strong>');
    text = text.replace(/\*(?=[^\s*])([\s\S]*?[^\s*])\*/g, '<em>$1</em>');
    text = text.replace(/(^|[^\p{L}\p{N}_])_(?=[^\s_])([\s\S]*?[^\s_])_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>');
    text = text.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
    text = text.replace(/==(?=\S)([\s\S]*?\S)==/g, '<mark>$1</mark>');
    return text;
  };

  let out = render(src);
  // Restaura os trechos protegidos (podem estar aninhados, ex.: imagem dentro de link).
  while (out.includes('\u0000')) out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[i]);
  return out;
}

// ---------------------------------------------------------------- blocos

function isBlockStart(line) {
  if (RE.fence.test(line) || RE.atx.test(line) || RE.hr.test(line) || RE.quote.test(line)) return true;
  const m = line.match(RE.list);
  return Boolean(m && m[4].trim());
}

function heading(level, text, ctx) {
  const html = inline(text.trim(), ctx);
  const plain = html
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);
  let id =
    plain
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s+/g, '-') || 'secao';
  const seen = ctx.slugs.get(id) || 0;
  ctx.slugs.set(id, seen + 1);
  if (seen) id += `-${seen}`;
  ctx.headings.push({ level, text: plain, id });
  return `<h${level} id="${escapeHtml(id)}">${html}</h${level}>\n`;
}

function splitRow(row) {
  row = row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function parseTable(lines, i, ctx) {
  const head = splitRow(lines[i]);
  const aligns = splitRow(lines[i + 1]).map((c) =>
    /^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : /^:-+$/.test(c) ? 'left' : '',
  );
  if (head.length !== aligns.length) return null;

  const cell = (tag, text, col) =>
    `<${tag}${aligns[col] ? ` style="text-align:${aligns[col]}"` : ''}>${inline(text ?? '', ctx)}</${tag}>`;

  let html = '<table>\n<thead>\n<tr>' + head.map((t, c) => cell('th', t, c)).join('') + '</tr>\n</thead>\n';
  i += 2;
  const rows = [];
  while (i < lines.length && !RE.blank.test(lines[i]) && lines[i].includes('|')) {
    const cells = splitRow(lines[i]);
    rows.push('<tr>' + head.map((_, c) => cell('td', cells[c], c)).join('') + '</tr>');
    i++;
  }
  if (rows.length) html += `<tbody>\n${rows.join('\n')}\n</tbody>\n`;
  return { html: html + '</table>\n', next: i };
}

function parseList(lines, i, ctx) {
  const first = lines[i].match(RE.list);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const delim = first[2].slice(-1);
  const start = ordered ? parseInt(first[2], 10) : 1;
  const sameList = (m) =>
    m && m[1].length === indent && /\d/.test(m[2]) === ordered && (!ordered || m[2].slice(-1) === delim);
  const items = [];
  let loose = false;

  while (i < lines.length) {
    const m = lines[i].match(RE.list);
    if (!sameList(m) || RE.hr.test(lines[i])) break;
    if (!ordered && m[2] !== first[2]) break;

    const contentCol = indent + m[2].length + (m[3].length ? Math.min(m[3].length, 4) : 1);
    const body = [m[4]];
    i++;

    while (i < lines.length) {
      const line = lines[i];
      if (RE.blank.test(line)) {
        body.push('');
        i++;
        continue;
      }
      const lineIndent = line.match(/^ */)[0].length;
      if (lineIndent > indent) {
        body.push(line.slice(Math.min(lineIndent, contentCol)));
      } else if (body[body.length - 1] !== '' && !isBlockStart(line) && !RE.list.test(line)) {
        body.push(line.trimStart()); // continuação "preguiçosa" de parágrafo
      } else {
        break;
      }
      i++;
    }

    let trailing = 0;
    while (body.length > 1 && body[body.length - 1] === '') {
      body.pop();
      trailing++;
    }
    if (body.includes('')) loose = true;
    if (trailing && sameList(lines[i]?.match(RE.list))) loose = true;
    items.push(body);
  }

  const tag = ordered ? 'ol' : 'ul';
  let html = `<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>\n`;
  for (const body of items) {
    const task = body[0].match(RE.task);
    if (task) body[0] = task[2];
    let inner = parseBlocks(body, ctx, !loose).trim();
    if (task) {
      const box = `<input type="checkbox"${task[1] !== ' ' ? ' checked' : ''}> `;
      inner = inner.startsWith('<p>') ? '<p>' + box + inner.slice(3) : box + inner;
    }
    html += `<li${task ? ' class="task"' : ''}>${inner}</li>\n`;
  }
  return { html: html + `</${tag}>\n`, next: i };
}

function parseBlocks(lines, ctx, tight = false) {
  let out = '';
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    let m;

    if (RE.blank.test(line)) {
      i++;
      continue;
    }

    // Bloco de código cercado
    if ((m = line.match(RE.fence))) {
      const fenceChar = m[1][0];
      const close = new RegExp(`^ {0,3}\\${fenceChar}{${m[1].length},}[ \\t]*$`);
      const strip = new RegExp(`^ {0,${line.match(/^ */)[0].length}}`);
      const buf = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) buf.push(lines[i++].replace(strip, ''));
      i++;
      const lang = m[2] ? ` class="language-${escapeHtml(m[2])}"` : '';
      out += `<pre><code${lang}>${escapeHtml(buf.join('\n'))}</code></pre>\n`;
      continue;
    }

    if ((m = line.match(RE.atx))) {
      out += heading(m[1].length, m[2] || '', ctx);
      i++;
      continue;
    }

    if (RE.hr.test(line)) {
      out += '<hr>\n';
      i++;
      continue;
    }

    // Citação (e alertas do GitHub)
    if (RE.quote.test(line)) {
      const buf = [];
      while (
        i < lines.length &&
        (RE.quote.test(lines[i]) ||
          (!RE.blank.test(lines[i]) && buf.length && !RE.blank.test(buf.at(-1)) && !isBlockStart(lines[i])))
      ) {
        buf.push(lines[i].replace(RE.quote, ''));
        i++;
      }
      const alert = buf[0].match(RE.alert);
      if (alert) {
        const kind = alert[1].toLowerCase();
        out += `<div class="alert alert-${kind}">\n<p class="alert-title">${ALERT_TITLES[kind]}</p>\n${parseBlocks(buf.slice(1), ctx)}</div>\n`;
      } else {
        out += `<blockquote>\n${parseBlocks(buf, ctx)}</blockquote>\n`;
      }
      continue;
    }

    // Tabela
    if (line.includes('|') && lines[i + 1]?.includes('|') && RE.tableSep.test(lines[i + 1])) {
      const table = parseTable(lines, i, ctx);
      if (table) {
        out += table.html;
        i = table.next;
        continue;
      }
    }

    // Lista
    if (RE.list.test(line)) {
      const list = parseList(lines, i, ctx);
      out += list.html;
      i = list.next;
      continue;
    }

    // Parágrafo (ou título setext)
    const buf = [line];
    let setext = 0;
    i++;
    while (i < lines.length) {
      const next = lines[i];
      if (RE.blank.test(next)) break;
      if (RE.setext1.test(next)) {
        setext = 1;
        i++;
        break;
      }
      if (RE.setext2.test(next)) {
        setext = 2;
        i++;
        break;
      }
      if (isBlockStart(next)) break;
      buf.push(next);
      i++;
    }
    const text = buf.map((l) => l.replace(/^[ \t]+/, '')).join('\n').replace(/[ \t]+$/, '');
    if (setext) out += heading(setext, text, ctx);
    else out += tight ? inline(text, ctx) + '\n' : `<p>${inline(text, ctx)}</p>\n`;
  }
  return out;
}

/**
 * Converte Markdown em HTML.
 * @param {string} markdown
 * @param {{ base?: string }} [options] base: prefixo aplicado a imagens com caminho relativo.
 * @returns {{ html: string, headings: {level: number, text: string, id: string}[] }}
 */
export function renderMarkdown(markdown, { base = '' } = {}) {
  const ctx = { base, slugs: new Map(), headings: [] };
  const lines = String(markdown).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  return { html: parseBlocks(lines, ctx), headings: ctx.headings };
}
