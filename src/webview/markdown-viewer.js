import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js';
import katex from 'katex';
import mermaid from 'mermaid';

const vscode = acquireVsCodeApi();
const PERSIAN_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

let currentText = '';
let activeEditBlock = null; // { startLine, endLine, el }
let tocVisible = true;
let mermaidCounter = 0;

function isDarkTheme() {
  return (
    document.body.classList.contains('vscode-dark') ||
    document.body.classList.contains('vscode-high-contrast')
  );
}

function detectDirection(text) {
  if (!text) return 'ltr';
  const cleaned = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/https?:\/\/\S+/g, '');
  return PERSIAN_REGEX.test(cleaned) ? 'rtl' : 'ltr';
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Markdown-it Setup ---
const md = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
  breaks: true,
});

// Block Math rule: $$ ... $$
md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const startPos = state.bMarks[startLine] + state.tShift[startLine];
  const maxPos = state.eMarks[startLine];
  const firstLine = state.src.slice(startPos, maxPos).trim();

  if (!firstLine.startsWith('$$')) return false;
  if (silent) return true;

  // Single-line $$ ... $$
  if (firstLine.length > 2 && firstLine.endsWith('$$')) {
    const token = state.push('math_block', 'div', 0);
    token.content = firstLine.slice(2, -2).trim();
    token.map = [startLine, startLine + 1];
    token.markup = '$$';
    state.line = startLine + 1;
    return true;
  }

  let nextLine = startLine + 1;
  let foundClose = false;
  while (nextLine < endLine) {
    const pos = state.bMarks[nextLine] + state.tShift[nextLine];
    const max = state.eMarks[nextLine];
    if (state.src.slice(pos, max).trim().endsWith('$$')) {
      foundClose = true;
      break;
    }
    nextLine++;
  }

  if (!foundClose) return false;

  const contentLines = [];
  for (let i = startLine + 1; i < nextLine; i++) {
    contentLines.push(state.src.slice(state.bMarks[i], state.eMarks[i]));
  }
  const closeLine = state.src.slice(state.bMarks[nextLine] + state.tShift[nextLine], state.eMarks[nextLine]).trim();
  if (closeLine.length > 2) {
    contentLines.push(closeLine.slice(0, -2));
  }

  const token = state.push('math_block', 'div', 0);
  token.content = contentLines.join('\n').trim();
  token.map = [startLine, nextLine + 1];
  token.markup = '$$';
  state.line = nextLine + 1;
  return true;
});

// Inline Math rule: $...$
md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
  if (state.src[state.pos] !== '$') return false;
  if (state.src[state.pos + 1] === '$') return false; // skip $$

  const start = state.pos + 1;
  let end = start;
  while (end < state.posMax) {
    if (state.src[end] === '$' && state.src[end - 1] !== '\\') {
      break;
    }
    end++;
  }
  if (end >= state.posMax || end === start) return false;

  const content = state.src.slice(start, end);
  if (/^\s|\s$/.test(content)) return false;

  if (!silent) {
    const token = state.push('math_inline', 'span', 0);
    token.content = content;
    token.markup = '$';
  }
  state.pos = end + 1;
  return true;
});

md.renderer.rules.math_block = (tokens, idx) => {
  const tex = tokens[idx].content;
  try {
    return `<div class="md-math-block">${katex.renderToString(tex, { displayMode: true, throwOnError: false })}</div>`;
  } catch (e) {
    return `<pre class="md-math-block">${escapeHtml(tex)}</pre>`;
  }
};

md.renderer.rules.math_inline = (tokens, idx) => {
  const tex = tokens[idx].content;
  try {
    return katex.renderToString(tex, { displayMode: false, throwOnError: false });
  } catch (e) {
    return `<code>${escapeHtml(tex)}</code>`;
  }
};

// Code Fence & Mermaid renderer
md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx];
  const info = (token.info || '').trim();
  const lang = info.split(/\s+/)[0].toLowerCase();
  const code = token.content;

  if (lang === 'mermaid') {
    return `<div class="md-mermaid" data-mermaid="${escapeHtml(code)}">Loading diagram...</div>`;
  }

  let highlighted = '';
  if (lang && hljs.getLanguage(lang)) {
    try {
      highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch (_) {
      highlighted = escapeHtml(code);
    }
  } else {
    highlighted = escapeHtml(code);
  }

  const label = lang || 'text';
  return `
    <div class="md-code-wrapper">
      <div class="md-code-header">
        <span>${escapeHtml(label)}</span>
        <button class="md-copy-btn" type="button" data-copy="${escapeHtml(code)}">کپی</button>
      </div>
      <pre><code class="hljs language-${escapeHtml(label)}">${highlighted}</code></pre>
    </div>
  `;
};

// Wrap tables for horizontal scroll
md.renderer.rules.table_open = () => '<div class="md-table-wrap"><table>';
md.renderer.rules.table_close = () => '</table></div>';

// Extract top-level blocks with [startLine, endLine]
function parseBlocks(text) {
  const tokens = md.parse(text, {});
  const blocks = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.nesting === 1) {
      // Find matching closing token at level 0
      const startLine = tok.map ? tok.map[0] : 0;
      let endLine = tok.map ? tok.map[1] : startLine + 1;
      let depth = 1;
      let j = i + 1;
      while (j < tokens.length && depth > 0) {
        if (tokens[j].nesting === 1) depth++;
        else if (tokens[j].nesting === -1) depth--;
        if (tokens[j].map && tokens[j].map[1] > endLine) {
          endLine = tokens[j].map[1];
        }
        j++;
      }
      const slice = tokens.slice(i, j);
      blocks.push({ tokens: slice, startLine, endLine });
      i = j;
    } else {
      const startLine = tok.map ? tok.map[0] : 0;
      const endLine = tok.map ? tok.map[1] : startLine + 1;
      blocks.push({ tokens: [tok], startLine, endLine });
      i++;
    }
  }

  return blocks;
}

// Enhance rendered block HTML (Callouts, Task checkboxes, per-item RTL)
function renderBlockHtml(block, rawBlockText) {
  const firstTok = block.tokens[0];

  // Check if blockquote is an Obsidian/GitHub Callout: > [!TYPE] Title
  if (firstTok && firstTok.type === 'blockquote_open') {
    const rawHtml = md.renderer.render(block.tokens, md.options, {});
    const temp = document.createElement('div');
    temp.innerHTML = rawHtml;
    const bq = temp.querySelector('blockquote');
    if (bq) {
      const firstP = bq.querySelector('p');
      if (firstP) {
        const match = firstP.innerHTML.match(/^\[!([A-Za-z]+)\](?:[ \t]*(.*?))?(?:<br\s*\/?>|\n|$)([\s\S]*)/);
        if (match) {
          const type = match[1].toLowerCase();
          const title = (match[2] || type.toUpperCase()).trim();
          const rest = (match[3] || '').trim();
          const icons = {
            note: 'ℹ️',
            info: 'ℹ️',
            tip: '💡',
            hint: '💡',
            success: '✅',
            important: '❗',
            warning: '⚠️',
            caution: '⚠️',
            danger: '🔥',
            error: '❌',
          };
          const icon = icons[type] || '📌';
          if (rest) {
            firstP.innerHTML = rest;
          } else {
            firstP.remove();
          }
          return `
            <div class="md-callout" data-callout="${escapeHtml(type)}">
              <div class="md-callout-title"><span>${icon}</span><span>${title}</span></div>
              <div class="md-callout-body">${bq.innerHTML}</div>
            </div>
          `;
        }
      }
    }
    return rawHtml;
  }

  // Interactive Task Lists: convert [ ] / [x] inside list items
  if (firstTok && (firstTok.type === 'bullet_list_open' || firstTok.type === 'ordered_list_open')) {
    const rawHtml = md.renderer.render(block.tokens, md.options, {});
    const temp = document.createElement('div');
    temp.innerHTML = rawHtml;
    const listItems = temp.querySelectorAll('li');
    const rawLines = rawBlockText.split('\n');
    let lineSearchStart = 0;

    listItems.forEach((li) => {
      const html = li.innerHTML;
      const taskMatch = html.match(/^(\s*(?:<p>)?)\[([ xX])\]\s+/);
      if (taskMatch) {
        const checked = taskMatch[2].toLowerCase() === 'x';
        // Find matching line index within block
        let foundOffset = -1;
        for (let k = lineSearchStart; k < rawLines.length; k++) {
          if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(rawLines[k])) {
            foundOffset = k;
            lineSearchStart = k + 1;
            break;
          }
        }
        const absoluteLine = foundOffset >= 0 ? block.startLine + foundOffset : -1;
        li.classList.add('task-list-item');
        const checkboxHtml = `<input type="checkbox" class="task-checkbox" ${checked ? 'checked' : ''} data-line="${absoluteLine}" />`;
        li.innerHTML = html.replace(/^(\s*(?:<p>)?)\[([ xX])\]\s+/, `$1${checkboxHtml}`);
      }
      const liDir = detectDirection(li.textContent || '');
      li.setAttribute('dir', liDir);
    });
    return temp.innerHTML;
  }

  return md.renderer.render(block.tokens, md.options, {});
}

function autoResizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
}

function commitActiveEdit() {
  if (!activeEditBlock) return;
  const { startLine, endLine, textarea } = activeEditBlock;
  const newText = textarea.value;
  activeEditBlock = null;
  vscode.postMessage({
    type: 'updateBlock',
    startLine,
    endLine,
    newText,
  });
}

function cancelActiveEdit() {
  if (!activeEditBlock) return;
  activeEditBlock = null;
  renderDocument(currentText);
}

function enterBlockEdit(blockEl, startLine, endLine) {
  if (activeEditBlock) {
    commitActiveEdit();
  }

  const lines = currentText.split('\n');
  const rawBlock = lines.slice(startLine, endLine).join('\n');

  blockEl.classList.add('editing');
  blockEl.innerHTML = '';

  const textarea = document.createElement('textarea');
  textarea.className = 'md-block-editor';
  textarea.value = rawBlock;
  textarea.dir = detectDirection(rawBlock);

  const hint = document.createElement('div');
  hint.className = 'md-block-editor-hint';
  hint.textContent = 'Esc یا کلیک بیرون برای ذخیره و پیش‌نمایش • Ctrl+Enter برای ثبت';

  blockEl.appendChild(textarea);
  blockEl.appendChild(hint);

  activeEditBlock = { startLine, endLine, el: blockEl, textarea };
  autoResizeTextarea(textarea);
  textarea.focus();

  textarea.addEventListener('input', () => {
    textarea.dir = detectDirection(textarea.value);
    autoResizeTextarea(textarea);
  });

  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      commitActiveEdit();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commitActiveEdit();
    }
  });

  textarea.addEventListener('blur', () => {
    setTimeout(() => {
      if (activeEditBlock && activeEditBlock.textarea === textarea) {
        commitActiveEdit();
      }
    }, 80);
  });
}

async function renderMermaidDiagrams(container) {
  const nodes = container.querySelectorAll('.md-mermaid[data-mermaid]');
  if (!nodes.length) return;

  mermaid.initialize({
    startOnLoad: false,
    theme: isDarkTheme() ? 'dark' : 'default',
    securityLevel: 'loose',
  });

  for (const node of nodes) {
    const code = node.getAttribute('data-mermaid') || '';
    const id = `mermaid-svg-${++mermaidCounter}`;
    try {
      const { svg } = await mermaid.render(id, code);
      node.innerHTML = svg;
    } catch (err) {
      node.innerHTML = `<pre style="color: #f85149;">Mermaid error: ${escapeHtml(String(err))}</pre>`;
    }
  }
}

function buildToc(container) {
  const tocList = document.getElementById('md-toc-list');
  const tocPanel = document.getElementById('md-toc');
  if (!tocList || !tocPanel) return;

  tocList.innerHTML = '';
  const headings = container.querySelectorAll('h1, h2, h3, h4');

  if (!headings.length) {
    tocPanel.classList.add('hidden');
    return;
  }

  if (tocVisible) {
    tocPanel.classList.remove('hidden');
  }

  headings.forEach((h, idx) => {
    const id = `md-heading-${idx}`;
    h.id = id;
    const level = h.tagName.substring(1);
    const li = document.createElement('li');
    li.className = 'md-toc-item';
    li.setAttribute('data-level', level);
    li.setAttribute('dir', detectDirection(h.textContent || ''));

    const a = document.createElement('a');
    a.className = 'md-toc-link';
    a.textContent = h.textContent || '';
    a.title = h.textContent || '';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      h.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    li.appendChild(a);
    tocList.appendChild(li);
  });
}

function renderDocument(text) {
  currentText = text;
  const container = document.getElementById('md-content');
  if (!container) return;

  // Do not interrupt user while actively typing in a block
  if (activeEditBlock) return;

  container.innerHTML = '';

  if (!text.trim()) {
    const empty = document.createElement('div');
    empty.className = 'md-empty';
    empty.dir = 'rtl';
    empty.textContent = 'این فایل خالی است. برای شروع نوشتن کلیک کنید...';
    empty.addEventListener('click', () => enterBlockEdit(empty, 0, 1));
    container.appendChild(empty);
    buildToc(container);
    return;
  }

  const lines = text.split('\n');
  const blocks = parseBlocks(text);

  for (const block of blocks) {
    const rawBlock = lines.slice(block.startLine, block.endLine).join('\n');
    const blockEl = document.createElement('div');
    blockEl.className = 'md-block';
    blockEl.dataset.startLine = String(block.startLine);
    blockEl.dataset.endLine = String(block.endLine);

    const firstType = block.tokens[0]?.type || '';
    const isCodeOrMath =
      firstType === 'fence' || firstType === 'code_block' || firstType === 'math_block';
    blockEl.dir = isCodeOrMath ? 'ltr' : detectDirection(rawBlock);

    blockEl.innerHTML = renderBlockHtml(block, rawBlock);

    // Click to edit block (unless clicking link, button, or checkbox)
    blockEl.addEventListener('click', (e) => {
      if (e.target.closest('a, button, input.task-checkbox')) return;
      if (window.getSelection()?.toString()) return;
      enterBlockEdit(blockEl, block.startLine, block.endLine);
    });

    container.appendChild(blockEl);
  }

  // Wire copy buttons
  container.querySelectorAll('.md-copy-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const code = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'کپی شد!';
        setTimeout(() => {
          btn.textContent = 'کپی';
        }, 1500);
      } catch (_) {}
    });
  });

  // Wire interactive checkboxes
  container.querySelectorAll('input.task-checkbox').forEach((cb) => {
    cb.addEventListener('click', (e) => {
      e.stopPropagation();
      const line = Number(cb.getAttribute('data-line'));
      if (!Number.isNaN(line) && line >= 0) {
        vscode.postMessage({
          type: 'toggleTask',
          line,
          checked: cb.checked,
        });
      }
    });
  });

  // Wire links
  container.querySelectorAll('a[href]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const href = a.getAttribute('href');
      if (href) {
        vscode.postMessage({ type: 'openLink', href });
      }
    });
  });

  buildToc(container);
  renderMermaidDiagrams(container);
}

// Toolbar actions
document.getElementById('btn-source')?.addEventListener('click', () => {
  if (activeEditBlock) commitActiveEdit();
  vscode.postMessage({ type: 'switchToSource' });
});

document.getElementById('btn-toc')?.addEventListener('click', () => {
  tocVisible = !tocVisible;
  const tocPanel = document.getElementById('md-toc');
  const btn = document.getElementById('btn-toc');
  if (tocPanel) {
    tocPanel.classList.toggle('hidden', !tocVisible);
    tocPanel.classList.toggle('mobile-open', tocVisible);
  }
  if (btn) btn.classList.toggle('active', tocVisible);
});

window.addEventListener('message', (event) => {
  const msg = event.data;
  if (msg.type === 'update') {
    renderDocument(msg.text || '');
  }
});

vscode.postMessage({ type: 'ready' });
