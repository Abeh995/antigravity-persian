"use strict";

const path = require("path");
const vscode = require("vscode");
const CdpClient = require("./src/cdp-client");
const MarkdownEditorProvider = require("./src/markdown-editor-provider");

let cdpClient = null;
let outputChannel = null;
let statusBarItem = null;
let scrollStatusBarItem = null;
let notifStatusBarItem = null;
let isHorizontalScrollEnabled = false;

function getConfig() {
  const cfg = vscode.workspace.getConfiguration("antigravityPersian");
  return {
    enableRtl: cfg.get("enableRtl", true),
    enableVazirmatn: cfg.get("enableVazirmatn", true),
    enableWorkbench: cfg.get("enableWorkbench", true),
    enableNotifications: cfg.get("enableNotifications", true),
    enableNotificationSound: cfg.get("enableNotificationSound", true),
    defaultMarkdownViewer: cfg.get("defaultMarkdownViewer", true),
    customCss: cfg.get("customCss", ""),
    customJs: cfg.get("customJs", ""),
  };
}

function updateStatusBar(active) {
  if (!statusBarItem) return;
  if (active) {
    statusBarItem.text = "$(globe) فارسی: فعال";
    statusBarItem.tooltip = "پشتیبانی از زبان فارسی و RTL فعال است (برای تغییر کلیک کنید)";
    statusBarItem.backgroundColor = undefined;
  } else {
    statusBarItem.text = "$(circle-slash) فارسی: غیرفعال";
    statusBarItem.tooltip = "پشتیبانی از زبان فارسی غیرفعال است (برای فعال‌سازی کلیک کنید)";
    statusBarItem.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  }
  statusBarItem.show();
}

function updateScrollStatusBar(enabled) {
  if (!scrollStatusBarItem) return;
  if (enabled) {
    scrollStatusBarItem.text = "$(arrow-both) اسکرول افقی: فعال";
    scrollStatusBarItem.tooltip = "اسکرول افقی چت‌ها فعال است (برای غیرفعال‌سازی کلیک کنید)";
    scrollStatusBarItem.backgroundColor = undefined;
  } else {
    scrollStatusBarItem.text = "$(arrow-both) اسکرول افقی: غیرفعال";
    scrollStatusBarItem.tooltip = "اسکرول افقی چت‌ها غیرفعال است (برای فعال‌سازی کلیک کنید)";
    scrollStatusBarItem.backgroundColor = undefined;
  }
  scrollStatusBarItem.show();
}

function updateNotifStatusBar(enabled) {
  if (!notifStatusBarItem) return;
  if (enabled) {
    notifStatusBarItem.text = "$(bell) اعلان‌ها: فعال";
    notifStatusBarItem.tooltip = "اعلان دسکتاپ هنگام پایان کار یا انتظار ایجنت فعال است (برای تغییر کلیک کنید)";
    notifStatusBarItem.backgroundColor = undefined;
  } else {
    notifStatusBarItem.text = "$(bell-slash) اعلان‌ها: غیرفعال";
    notifStatusBarItem.tooltip = "اعلان دسکتاپ ایجنت غیرفعال است (برای فعال‌سازی کلیک کنید)";
    notifStatusBarItem.backgroundColor = undefined;
  }
  notifStatusBarItem.show();
}

function log(msg) {
  if (outputChannel) {
    outputChannel.appendLine(`[${new Date().toLocaleTimeString()}] ${msg}`);
  }
}

const MARKDOWN_PATTERNS = ["*.md", "*.markdown"];

async function syncDefaultMarkdownViewerAssociation(enabled) {
  try {
    const workbenchCfg = vscode.workspace.getConfiguration("workbench");
    const current = workbenchCfg.get("editorAssociations") || {};
    const next = { ...current };
    let changed = false;

    for (const pattern of MARKDOWN_PATTERNS) {
      if (enabled) {
        if (next[pattern] !== MarkdownEditorProvider.viewType) {
          next[pattern] = MarkdownEditorProvider.viewType;
          changed = true;
        }
      } else if (next[pattern] === MarkdownEditorProvider.viewType) {
        delete next[pattern];
        changed = true;
      }
    }

    if (changed) {
      await workbenchCfg.update("editorAssociations", next, vscode.ConfigurationTarget.Global);
      log(`Updated workbench.editorAssociations (defaultMarkdownViewer=${enabled}).`);
    }
  } catch (err) {
    log(`Failed to sync workbench.editorAssociations: ${err.message}`);
  }
}

function activate(context) {
  outputChannel = vscode.window.createOutputChannel("Antigravity Persian");
  context.subscriptions.push(outputChannel);
  log("Activating Antigravity Persian extension v1.1.1...");

  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = "antigravityPersian.toggleRtl";
  context.subscriptions.push(statusBarItem);

  scrollStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  scrollStatusBarItem.command = "antigravityPersian.toggleHorizontalScroll";
  context.subscriptions.push(scrollStatusBarItem);
  updateScrollStatusBar(false);

  notifStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  notifStatusBarItem.command = "antigravityPersian.toggleNotifications";
  context.subscriptions.push(notifStatusBarItem);

  cdpClient = new CdpClient(context.extensionPath, log);

  const updateClientWorkspace = () => {
    const wsUri = vscode.workspace.workspaceFolders?.[0]?.uri.toString() || null;
    const wsName = vscode.workspace.name ||
      (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ? path.basename(vscode.workspace.workspaceFolders[0].uri.fsPath) : null);
    cdpClient.setWindowWorkspace(wsUri, wsName);
    log(`Workspace assigned: ${wsName || "none"} (${wsUri || "no-uri"})`);
  };

  updateClientWorkspace();
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => updateClientWorkspace())
  );

  const initialOptions = getConfig();
  syncDefaultMarkdownViewerAssociation(initialOptions.defaultMarkdownViewer);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("antigravityPersian.defaultMarkdownViewer")) {
        const enabled = vscode.workspace
          .getConfiguration("antigravityPersian")
          .get("defaultMarkdownViewer", true);
        syncDefaultMarkdownViewerAssociation(enabled);
      }
    })
  );
  cdpClient.setNotificationsEnabled(initialOptions.enableNotifications, initialOptions.enableNotificationSound);
  cdpClient.start(initialOptions);
  updateStatusBar(initialOptions.enableRtl);
  updateNotifStatusBar(initialOptions.enableNotifications);

  // --- Command: Re-apply ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.reapply", async () => {
      log("Manual reapply triggered.");
      await cdpClient.reapply(getConfig());
      vscode.window.showInformationMessage("قوانین RTL و فونت وزیرمتن مجدداً اعمال شد.");
    })
  );

  // --- Command: Toggle RTL ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.toggleRtl", async () => {
      const cfg = vscode.workspace.getConfiguration("antigravityPersian");
      const current = cfg.get("enableRtl", true);
      const next = !current;
      await cfg.update("enableRtl", next, vscode.ConfigurationTarget.Global);
      updateStatusBar(next);
      if (next) {
        cdpClient.start(getConfig());
        vscode.window.showInformationMessage("پشتیبانی فارسی و RTL فعال شد.");
      } else {
        cdpClient.stop();
        vscode.window.showInformationMessage("پشتیبانی فارسی و RTL غیرفعال شد.");
      }
    })
  );

  // --- Command: Toggle Horizontal Scroll ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.toggleHorizontalScroll", async () => {
      isHorizontalScrollEnabled = !isHorizontalScrollEnabled;
      updateScrollStatusBar(isHorizontalScrollEnabled);
      if (cdpClient) {
        await cdpClient.toggleHorizontalScroll(isHorizontalScrollEnabled);
      }
      vscode.window.showInformationMessage(
        isHorizontalScrollEnabled ? "اسکرول افقی چت‌ها فعال شد." : "اسکرول افقی چت‌ها غیرفعال شد."
      );
    })
  );

  // --- Command: Toggle Notifications ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.toggleNotifications", async () => {
      const cfg = vscode.workspace.getConfiguration("antigravityPersian");
      const current = cfg.get("enableNotifications", true);
      const next = !current;
      await cfg.update("enableNotifications", next, vscode.ConfigurationTarget.Global);
      updateNotifStatusBar(next);
      if (cdpClient) {
        cdpClient.setNotificationsEnabled(next, cfg.get("enableNotificationSound", true));
      }
      vscode.window.showInformationMessage(
        next ? "اعلان‌های دسکتاپ ایجنت فعال شد." : "اعلان‌های دسکتاپ ایجنت غیرفعال شد."
      );
    })
  );

  // --- Command: Restart ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.restart", () => {
      log("Restarting CDP client service...");
      cdpClient.stop();
      setTimeout(() => {
        cdpClient.start(getConfig());
        vscode.window.showInformationMessage("سرویس Antigravity Persian مجدداً راه‌اندازی شد.");
      }, 500);
    })
  );

  // --- Register Markdown Viewer Custom Editor & Toggle Commands ---
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      MarkdownEditorProvider.viewType,
      new MarkdownEditorProvider(context),
      {
        webviewOptions: {
          retainContextWhenHidden: true,
        },
        supportsMultipleEditorsPerDocument: true,
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.openMarkdownViewer", async (uri) => {
      const targetUri = uri || vscode.window.activeTextEditor?.document.uri;
      if (targetUri) {
        await vscode.commands.executeCommand(
          "vscode.openWith",
          targetUri,
          MarkdownEditorProvider.viewType
        );
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.openMarkdownSource", async (uri) => {
      const targetUri = uri || vscode.window.activeTextEditor?.document.uri;
      if (targetUri) {
        await vscode.commands.executeCommand(
          "vscode.openWith",
          targetUri,
          "default",
          vscode.ViewColumn.Beside
        );
      }
    })
  );

  // --- Command: Status ---
  context.subscriptions.push(
    vscode.commands.registerCommand("antigravityPersian.status", () => {
      const opts = getConfig();
      const statusMsg = `وضعیت افزونه فارسی:
- راست‌به‌چپ (RTL): ${opts.enableRtl ? "فعال" : "غیرفعال"}
- فونت وزیرمتن: ${opts.enableVazirmatn ? "فعال" : "غیرفعال"}
- محیط IDE: ${opts.enableWorkbench ? "فعال" : "غیرفعال"}
- تارگت‌های متصل: ${cdpClient.injectedTargets.size}`;
      vscode.window.showInformationMessage(statusMsg);
    })
  );
}

function deactivate() {
  if (cdpClient) {
    cdpClient.stop();
    cdpClient = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
