import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../public/markdown.js';

const html = (md, opts) => renderMarkdown(md, opts).html.trim();

test('títulos com id e sumário', () => {
  const { html, headings } = renderMarkdown('# Olá *mundo*\n\nTexto\n---\n\n# Olá mundo');
  assert.match(html, /<h1 id="olá-mundo">Olá <em>mundo<\/em><\/h1>/);
  assert.match(html, /<h2 id="texto">Texto<\/h2>/);
  assert.match(html, /<h1 id="olá-mundo-1">/);
  assert.deepEqual(headings.map((h) => h.level), [1, 2, 1]);
});

test('ênfases e código inline', () => {
  assert.equal(
    html('**a** *b* ***c*** ~~d~~ ==e== `<f>` snake_case_var _g_'),
    '<p><strong>a</strong> <em>b</em> <strong><em>c</em></strong> <del>d</del> <mark>e</mark> <code>&lt;f&gt;</code> snake_case_var <em>g</em></p>',
  );
});

test('HTML é sempre escapado', () => {
  assert.equal(html('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(html('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
});

test('URLs perigosas são neutralizadas', () => {
  assert.equal(html('[x](javascript:alert(1))'), '<p><a href="#">x</a></p>');
  assert.equal(html('[x](JaVaScRiPt:alert(1))'), '<p><a href="#">x</a></p>');
  assert.doesNotMatch(html('[x](java\tscript:alert(1))'), /href="java/i);
  assert.equal(html('[x](data:text/html,oi)'), '<p><a href="#">x</a></p>');
  assert.equal(html('[x](https://a.com/"onmouseover="y)'), '<p><a href="https://a.com/&quot;onmouseover=&quot;y">x</a></p>');
});

test('links, imagens e autolinks', () => {
  assert.equal(
    html('[a **b**](https://x.com "t") ![i](img/a.png)', { base: '/raw/' }),
    '<p><a href="https://x.com" title="t">a <strong>b</strong></a> <img src="/raw/img/a.png" alt="i" loading="lazy"></p>',
  );
  assert.equal(html('[w](https://w.org/Foo_(bar))'), '<p><a href="https://w.org/Foo_(bar)">w</a></p>');
  assert.equal(html('veja https://a.com/x_y.'), '<p>veja <a href="https://a.com/x_y">https://a.com/x_y</a>.</p>');
});

test('listas aninhadas, numeradas e de tarefas', () => {
  assert.equal(
    html('- a\n  - b\n- [x] c\n- [ ] d'),
    '<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul></li>\n<li class="task"><input type="checkbox" checked> c</li>\n<li class="task"><input type="checkbox"> d</li>\n</ul>',
  );
  assert.equal(html('3. a\n4. b'), '<ol start="3">\n<li>a</li>\n<li>b</li>\n</ol>');
  assert.match(html('- a\n\n- b'), /<li><p>a<\/p><\/li>/);
});

test('citações, alertas e linha horizontal', () => {
  assert.equal(html('> a\n> > b'), '<blockquote>\n<p>a</p>\n<blockquote>\n<p>b</p>\n</blockquote>\n</blockquote>');
  assert.match(html('> [!NOTE]\n> oi'), /<div class="alert alert-note">/);
  assert.equal(html('***'), '<hr>');
});

test('tabelas com alinhamento e pipe escapado', () => {
  const out = html('| a | b |\n|:-:|--:|\n| 1 \\| 2 | 3 |');
  assert.match(out, /<th style="text-align:center">a<\/th>/);
  assert.match(out, /<td style="text-align:center">1 \| 2<\/td><td style="text-align:right">3<\/td>/);
});

test('blocos de código preservam o conteúdo', () => {
  assert.equal(html('```js\nconst a = "<x>"; // **não**\n```'), '<pre><code class="language-js">const a = &quot;&lt;x&gt;&quot;; // **não**</code></pre>');
});
