/**
 * Persian Chat Observer & RTL Formatter for Antigravity IDE
 * Injected into the Chat Webview target via Chrome DevTools Protocol
 */
(function() {
  const STYLE_ID = 'antigravity-persian-chat-style';
  const PERSIAN_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const IGNORED_TAGS = new Set(['code', 'pre', 'kbd', 'samp', 'script', 'style', 'svg', 'nav']);
  const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'td', 'th']);
  const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, div, textarea, input, [contenteditable="true"], [contenteditable="plaintext-only"]';
  const IGNORED_ANCESTOR_SELECTOR = 'pre, code, .code-block, .terminal-output, [data-lang], .monaco-editor, nav[aria-label="Conversation turns"], [data-testid="conversation-navigator"]';
  const SKIP_TEXT_SELECTOR = 'pre, code, kbd, samp, script, style, svg, ul, ol, .code-block, .terminal-output, .monaco-editor, [data-lang]';

  // Cleanup existing observer if any
  if (window.__antigravityPersianObserver) {
    try {
      window.__antigravityPersianObserver.disconnect();
    } catch (_) {}
  }

  function applyStyles(cssText) {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.head.appendChild(style);
    }
    style.textContent = cssText;
  }

  function isIgnored(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName.toLowerCase();
    if (IGNORED_TAGS.has(tag)) {
      return true;
    }
    if (el.closest(IGNORED_ANCESTOR_SELECTOR)) {
      return true;
    }
    return false;
  }

  function hasDirectNonEmptyText(el) {
    for (let i = 0; i < el.childNodes.length; i++) {
      const n = el.childNodes[i];
      if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0) {
        return true;
      }
    }
    return false;
  }

  // Read element text without forcing layout reflow or leaking nested code/sublists
  function getOwnReadableText(el) {
    let text = '';
    const stack = [];
    for (let i = el.childNodes.length - 1; i >= 0; i--) {
      stack.push(el.childNodes[i]);
    }
    while (stack.length > 0) {
      const node = stack.pop();
      if (node.nodeType === 3) {
        text += node.nodeValue || '';
      } else if (node.nodeType === 1) {
        if (node.matches && node.matches(SKIP_TEXT_SELECTOR)) {
          continue;
        }
        for (let i = node.childNodes.length - 1; i >= 0; i--) {
          stack.push(node.childNodes[i]);
        }
      }
    }
    return text;
  }

  function setRtlState(el, isRtl) {
    if (isRtl) {
      if (el.getAttribute('data-persian-rtl') !== 'true') {
        el.setAttribute('data-persian-rtl', 'true');
      }
      el.classList.add('persian-rtl');
    } else {
      if (el.hasAttribute('data-persian-rtl')) {
        el.removeAttribute('data-persian-rtl');
      }
      el.classList.remove('persian-rtl');
    }
  }

  function updateListContainer(listEl) {
    if (!listEl || listEl.nodeType !== 1) return;
    const tag = listEl.tagName.toLowerCase();
    if (tag !== 'ul' && tag !== 'ol') return;

    let hasPersianItem = false;
    for (let i = 0; i < listEl.children.length; i++) {
      const child = listEl.children[i];
      if (child.tagName && child.tagName.toLowerCase() === 'li' && child.classList.contains('persian-rtl')) {
        hasPersianItem = true;
        break;
      }
    }

    if (hasPersianItem) {
      listEl.setAttribute('data-persian-rtl-list', 'true');
      listEl.classList.add('persian-rtl-list');
    } else {
      listEl.removeAttribute('data-persian-rtl-list');
      listEl.classList.remove('persian-rtl-list');
    }
    listEl.classList.remove('persian-rtl');
    listEl.removeAttribute('data-persian-rtl');
  }

  function checkElement(el) {
    if (isIgnored(el)) return;

    const tag = el.tagName.toLowerCase();
    const ce = el.getAttribute('contenteditable');
    const isInput = tag === 'textarea' ||
                    (tag === 'input' && (el.type === 'text' || el.type === 'search' || !el.type)) ||
                    ce === 'true' || ce === 'plaintext-only';

    // Handle user inputs (prompt contenteditable/textarea, search boxes)
    if (isInput) {
      if (el.__persianKeySelectionHandler) {
        el.removeEventListener('keydown', el.__persianKeySelectionHandler);
        delete el.__persianKeySelectionHandler;
        delete el.__persianKeySelectionAttached;
      }
      if (!el.__persianInputHandlerAttached) {
        el.__persianInputHandlerAttached = true;

        const updateInputDirection = () => {
          const val = typeof el.value === 'string' ? el.value : (el.textContent || '');
          setRtlState(el, PERSIAN_REGEX.test(val));
        };

        el.addEventListener('input', updateInputDirection);
        el.addEventListener('keyup', updateInputDirection);
        updateInputDirection();
      }
      return;
    }

    // Target block containers and text holders
    const isDivBlock = tag === 'div' &&
                       !el.closest('button, [role="button"]') &&
                       (hasDirectNonEmptyText(el) || el.classList.contains('persian-rtl'));
    const isBlock = BLOCK_TAGS.has(tag) || isDivBlock;

    if (isBlock) {
      const text = getOwnReadableText(el);
      const isRtl = Boolean(text && PERSIAN_REGEX.test(text));
      setRtlState(el, isRtl);

      if (tag === 'li' && el.parentElement) {
        updateListContainer(el.parentElement);
      }
    }
  }

  function processSubtree(root) {
    if (!root || root.nodeType !== 1) return;
    checkElement(root);
    const elements = root.querySelectorAll(BLOCK_SELECTOR);
    for (let i = 0; i < elements.length; i++) {
      checkElement(elements[i]);
    }
  }

  // Initial pass
  processSubtree(document.body);

  // Real-time observer with ancestor re-evaluation and deduplication
  const pendingSubtrees = new Set();
  const pendingChecks = new Set();
  let rafId = null;

  function enqueueAncestors(el) {
    let curr = el;
    while (curr && curr !== document.body && curr.nodeType === 1) {
      const tag = curr.tagName.toLowerCase();
      if (BLOCK_TAGS.has(tag) || tag === 'div') {
        pendingChecks.add(curr);
      }
      curr = curr.parentElement;
    }
  }

  function flushPendingNodes() {
    for (const root of pendingSubtrees) {
      if (root.isConnected) {
        processSubtree(root);
      }
    }
    for (const el of pendingChecks) {
      if (el.isConnected) {
        checkElement(el);
      }
    }
    pendingSubtrees.clear();
    pendingChecks.clear();
    rafId = null;
  }

  const observer = new MutationObserver((mutations) => {
    let hasUpdates = false;
    for (let i = 0; i < mutations.length; i++) {
      const mut = mutations[i];
      if (mut.type === 'childList') {
        if (mut.target && mut.target.nodeType === 1) {
          enqueueAncestors(mut.target);
          hasUpdates = true;
        }
        for (let j = 0; j < mut.addedNodes.length; j++) {
          const node = mut.addedNodes[j];
          if (node.nodeType === 1) {
            pendingSubtrees.add(node);
            hasUpdates = true;
          }
        }
      } else if (mut.type === 'characterData' && mut.target && mut.target.parentElement) {
        enqueueAncestors(mut.target.parentElement);
        hasUpdates = true;
      }
    }

    if (hasUpdates && !rafId) {
      rafId = requestAnimationFrame(flushPendingNodes);
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  window.__antigravityPersianObserver = observer;
  window.__antigravityPersian = {
    applyStyles,
    processSubtree,
    version: '1.0.0',
    active: true,
  };

  return { status: 'success', active: true };
})();
