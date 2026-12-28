/**
 * Workbench Persian RTL & Font Observer for Antigravity IDE
 * Injected into the top-level workbench target via Chrome DevTools Protocol
 */
(function() {
  const PERSIAN_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

  if (window.__antigravityPersianWorkbenchObserver) {
    try {
      window.__antigravityPersianWorkbenchObserver.disconnect();
    } catch (_) {}
  }

  function processNotification(node) {
    if (!node || node.nodeType !== 1) return;
    const msg = node.querySelector('.message');
    if (msg) {
      const text = msg.textContent || '';
      if (PERSIAN_REGEX.test(text)) {
        msg.setAttribute('data-persian-rtl', 'true');
        msg.classList.add('persian-rtl');
      } else if (msg.hasAttribute('data-persian-rtl')) {
        msg.removeAttribute('data-persian-rtl');
        msg.classList.remove('persian-rtl');
      }
    }
  }

  function processEditorLine(line) {
    if (!line || line.nodeType !== 1) return;
    const text = line.textContent || '';
    if (PERSIAN_REGEX.test(text)) {
      line.setAttribute('data-persian-rtl', 'true');
      line.classList.add('persian-rtl');
    } else if (line.hasAttribute('data-persian-rtl')) {
      line.removeAttribute('data-persian-rtl');
      line.classList.remove('persian-rtl');
    }
  }

  function updateEditorMinimapPadding(editor) {
    if (!editor || editor.nodeType !== 1) return;
    const minimap = editor.querySelector('.minimap');
    const scrollbar = editor.querySelector('.scrollbar.vertical');
    const minimapWidth = minimap ? minimap.getBoundingClientRect().width : 0;
    const scrollbarWidth = scrollbar ? scrollbar.getBoundingClientRect().width : 14;
    const offset = Math.ceil(minimapWidth + Math.max(scrollbarWidth, 12) + 8);
    editor.style.setProperty('--persian-minimap-offset', `${offset}px`);
  }

  function processAll() {
    // 1. Process Toasts & Notifications
    const toasts = document.querySelectorAll('.notification-toast, .notification-list-item');
    for (let i = 0; i < toasts.length; i++) {
      processNotification(toasts[i]);
    }

    // 2. Process Editor Lines in markdown/text editors
    const editors = document.querySelectorAll('.monaco-editor');
    for (let e = 0; e < editors.length; e++) {
      const editor = editors[e];
      updateEditorMinimapPadding(editor);
      const lines = editor.querySelectorAll('.view-line');
      for (let i = 0; i < lines.length; i++) {
        processEditorLine(lines[i]);
      }
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(() => {
      const editors = document.querySelectorAll('.monaco-editor');
      for (let i = 0; i < editors.length; i++) {
        updateEditorMinimapPadding(editors[i]);
      }
    });
    resizeObserver.observe(document.body);
    window.__antigravityPersianResizeObserver = resizeObserver;
  }

  const observer = new MutationObserver((mutations) => {
    requestAnimationFrame(() => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'childList') {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const node = m.addedNodes[j];
            if (node.nodeType === 1) {
              if (node.classList && (node.classList.contains('notification-toast') || node.classList.contains('notification-list-item'))) {
                processNotification(node);
              } else if (node.classList && node.classList.contains('view-line')) {
                processEditorLine(node);
              } else {
                const innerToasts = node.querySelectorAll ? node.querySelectorAll('.notification-toast, .notification-list-item') : [];
                for (let k = 0; k < innerToasts.length; k++) {
                  processNotification(innerToasts[k]);
                }
                const innerLines = node.querySelectorAll ? node.querySelectorAll('.view-line') : [];
                for (let k = 0; k < innerLines.length; k++) {
                  processEditorLine(innerLines[k]);
                }
              }
            }
          }
        } else if (m.type === 'characterData' && m.target && m.target.parentElement) {
          const parent = m.target.parentElement;
          const toast = parent.closest('.notification-toast, .notification-list-item');
          if (toast) processNotification(toast);
          const line = parent.closest('.view-line');
          if (line) processEditorLine(line);
        }
      }
    });
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  window.__antigravityPersianWorkbenchObserver = observer;
  window.__antigravityPersianWorkbench = {
    active: true,
    version: '1.0.0',
    processAll,
  };

  // Initial pass
  processAll();

  return { success: true, target: 'workbench-observer' };
})();
