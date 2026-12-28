"use strict";

const path = require("path");
const vscode = require("vscode");

class MarkdownEditorProvider {
  static viewType = "antigravityPersian.markdownViewer";

  constructor(context) {
    this.context = context;
  }

  async resolveCustomTextEditor(document, webviewPanel) {
    const extensionUri = this.context.extensionUri;

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(extensionUri, "media"),
        vscode.Uri.joinPath(extensionUri, "fonts"),
        vscode.Uri.joinPath(extensionUri, "src", "webview"),
      ],
    };

    webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);

    let isApplyingEdit = false;

    const updateWebview = () => {
      if (isApplyingEdit) return;
      webviewPanel.webview.postMessage({
        type: "update",
        text: document.getText(),
      });
    };

    const changeDocSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() === document.uri.toString()) {
        updateWebview();
      }
    });

    webviewPanel.onDidDispose(() => {
      changeDocSub.dispose();
    });

    webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case "ready": {
          updateWebview();
          break;
        }
        case "updateBlock": {
          const { startLine, endLine, newText } = msg;
          const totalLines = document.lineCount;
          const safeStart = Math.max(0, Math.min(startLine, totalLines));
          const safeEnd = Math.max(safeStart, Math.min(endLine, totalLines));

          let range;
          if (safeStart >= totalLines) {
            const lastLine = document.lineAt(totalLines - 1);
            range = new vscode.Range(lastLine.range.end, lastLine.range.end);
          } else if (safeEnd >= totalLines) {
            const startPos = new vscode.Position(safeStart, 0);
            const endPos = document.lineAt(totalLines - 1).range.end;
            range = new vscode.Range(startPos, endPos);
          } else {
            const startPos = new vscode.Position(safeStart, 0);
            const prevLineEnd = document.lineAt(Math.max(0, safeEnd - 1)).range.end;
            range = new vscode.Range(startPos, prevLineEnd);
          }

          const currentSlice = document.getText(range);
          if (currentSlice === newText) {
            updateWebview();
            return;
          }

          const edit = new vscode.WorkspaceEdit();
          edit.replace(document.uri, range, newText);
          isApplyingEdit = true;
          try {
            await vscode.workspace.applyEdit(edit);
          } finally {
            isApplyingEdit = false;
            updateWebview();
          }
          break;
        }
        case "toggleTask": {
          const { line, checked } = msg;
          if (line < 0 || line >= document.lineCount) return;
          const lineObj = document.lineAt(line);
          const updated = lineObj.text.replace(
            /^(\s*[-*+]\s+\[)[ xX](\])/,
            `$1${checked ? "x" : " "}$2`
          );
          if (updated === lineObj.text) return;

          const edit = new vscode.WorkspaceEdit();
          edit.replace(document.uri, lineObj.range, updated);
          isApplyingEdit = true;
          try {
            await vscode.workspace.applyEdit(edit);
          } finally {
            isApplyingEdit = false;
            updateWebview();
          }
          break;
        }
        case "openLink": {
          const href = msg.href;
          if (!href) return;
          if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) {
            vscode.env.openExternal(vscode.Uri.parse(href));
          } else {
            const docDir = path.dirname(document.uri.fsPath);
            const targetPath = path.resolve(docDir, href.split("#")[0]);
            const targetUri = vscode.Uri.file(targetPath);
            vscode.commands.executeCommand("vscode.open", targetUri);
          }
          break;
        }
        case "switchToSource": {
          await vscode.commands.executeCommand(
            "vscode.openWith",
            document.uri,
            "default",
            vscode.ViewColumn.Beside
          );
          break;
        }
      }
    });
  }

  getHtmlForWebview(webview) {
    const extUri = this.context.extensionUri;
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "media", "markdown-viewer.bundle.js")
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "src", "webview", "markdown-viewer.css")
    );
    const katexCssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "media", "katex", "katex.min.css")
    );
    const hljsDarkUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "media", "hljs-dark.min.css")
    );
    const hljsLightUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "media", "hljs-light.min.css")
    );
    const fontUri = webview.asWebviewUri(
      vscode.Uri.joinPath(extUri, "fonts", "Vazirmatn.woff2")
    );

    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="fa">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src ${webview.cspSource} data:; img-src ${webview.cspSource} https: http: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <style>
    @font-face {
      font-family: 'Vazirmatn';
      src: url('${fontUri}') format('woff2');
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }
  </style>
  <link rel="stylesheet" href="${katexCssUri}" />
  <link rel="stylesheet" href="${hljsDarkUri}" media="(prefers-color-scheme: dark)" />
  <link rel="stylesheet" href="${hljsLightUri}" media="(prefers-color-scheme: light)" />
  <link rel="stylesheet" href="${styleUri}" />
</head>
<body>
  <div class="md-toolbar" dir="rtl">
    <div class="md-toolbar-left">
      <button id="btn-toc" class="md-btn active" type="button" title="نمایش/مخفی کردن فهرست مطالب">📑 فهرست مطالب</button>
      <span class="md-hint">برای ویرایش هر بخش روی آن کلیک کنید</span>
    </div>
    <div class="md-toolbar-right">
      <button id="btn-source" class="md-btn" type="button" title="سوییچ به ویرایشگر کد Markdown">📝 ویرایش سورس</button>
    </div>
  </div>
  <div class="md-layout">
    <main id="md-content" class="md-content"></main>
    <aside id="md-toc" class="md-toc" dir="rtl">
      <div class="md-toc-title">فهرست مطالب</div>
      <ul id="md-toc-list" class="md-toc-list"></ul>
    </aside>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce() {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

module.exports = MarkdownEditorProvider;
