"use strict";

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { getVazirmatnBase64 } = require("./font-data");

class CdpClient {
  constructor(extensionPath, logger) {
    this.extensionPath = extensionPath;
    this.log = logger || console.log;
    this.injectedTargets = new Set();
    this.horizontalScrollEnabled = false;
    this.notificationsEnabled = true;
    this.notificationSoundEnabled = true;
    this.targetAgentStates = new Map();
    this.timer = null;
    this.isRunning = false;
    this.myWorkspaceUri = null;
    this.myWorkspaceName = null;

    this.msgId = 1;
    this.reloadTemplates();
  }

  setWindowWorkspace(uri, name) {
    this.myWorkspaceUri = uri || null;
    this.myWorkspaceName = name || null;
  }

  getTargetWorkspaceUri(urlStr) {
    try {
      const u = new URL(urlStr);
      return u.searchParams.get("workspaceUri");
    } catch (_) {
      return null;
    }
  }

  getTargetProjectName(targetUrl) {
    try {
      const uri = this.getTargetWorkspaceUri(targetUrl);
      if (uri) {
        const decoded = decodeURIComponent(uri);
        const cleanPath = decoded.replace(/^file:\/\//, "").replace(/\/+$/, "");
        const base = path.basename(cleanPath);
        if (base) return base;
      }
    } catch (_) {}
    return this.myWorkspaceName || "Antigravity";
  }

  acquireNotificationLock(targetId, stateName) {
    try {
      const lockDir = path.join(os.tmpdir(), "agy_notif_locks");
      if (!fs.existsSync(lockDir)) {
        fs.mkdirSync(lockDir, { recursive: true });
      }
      const safeId = String(targetId).replace(/[^a-zA-Z0-9_-]/g, "_");
      const lockFile = path.join(lockDir, `${safeId}_${stateName}.lock`);
      const now = Date.now();
      if (fs.existsSync(lockFile)) {
        try {
          const prevTime = parseInt(fs.readFileSync(lockFile, "utf8"), 10);
          if (!isNaN(prevTime) && (now - prevTime < 10000)) {
            return false;
          }
        } catch (_) {}
      }
      fs.writeFileSync(lockFile, String(now), "utf8");
      return true;
    } catch (_) {
      return true;
    }
  }

  reloadTemplates() {
    try {
      this.chatCssTemplate = fs.readFileSync(path.join(this.extensionPath, "src", "styles", "chat.css"), "utf8");
      this.workbenchCssTemplate = fs.readFileSync(path.join(this.extensionPath, "src", "styles", "workbench.css"), "utf8");
      this.chatObserverJs = fs.readFileSync(path.join(this.extensionPath, "src", "scripts", "chat-observer.js"), "utf8");
      this.workbenchObserverJs = fs.readFileSync(path.join(this.extensionPath, "src", "scripts", "workbench-observer.js"), "utf8");
    } catch (err) {
      this.log(`Error reading template files: ${err.message}`);
    }
  }

  findDevToolsActivePort() {
    const candidates = [
      path.join(os.homedir(), ".config", "Antigravity IDE", "DevToolsActivePort"),
      path.join(os.homedir(), ".config", "Antigravity", "DevToolsActivePort"),
      path.join(os.homedir(), ".config", "Code", "DevToolsActivePort"),
      path.join(os.homedir(), ".antigravity", "DevToolsActivePort"),
      path.join(os.homedir(), "AppData", "Roaming", "Antigravity IDE", "DevToolsActivePort"),
      path.join(os.homedir(), "AppData", "Roaming", "Antigravity", "DevToolsActivePort"),
      path.join(os.homedir(), "AppData", "Local", "Programs", "Antigravity IDE", "DevToolsActivePort"),
    ];

    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        try {
          const content = fs.readFileSync(filePath, "utf8");
          const firstLine = content.split(/\r?\n/)[0].trim();
          const port = parseInt(firstLine, 10);
          if (port > 0 && port < 65536) {
            return { port, filePath };
          }
        } catch (_) {}
      }
    }
    // Fallback to standard debugging port 9222
    return { port: 9222, filePath: "default-fallback" };
  }

  fetchTargets(port) {
    return new Promise((resolve, reject) => {
      const req = http.get(`http://localhost:${port}/json`, { timeout: 1500 }, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (err) {
            reject(err);
          }
        });
      });
      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("DevTools request timeout"));
      });
    });
  }

  evaluateOnTarget(wsUrl, expression) {
    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(wsUrl);
        const timeout = setTimeout(() => {
          try { ws.close(); } catch (_) {}
          resolve({ error: "timeout" });
        }, 2000);

        const messageId = (this.msgId = (this.msgId + 1) % 1000000);
        ws.onopen = () => {
          ws.send(JSON.stringify({
            id: messageId,
            method: "Runtime.evaluate",
            params: {
              expression,
              returnByValue: true,
            },
          }));
        };

        ws.onmessage = (event) => {
          clearTimeout(timeout);
          try {
            const data = JSON.parse(event.data);
            resolve(data.result?.result?.value !== undefined ? data.result?.result?.value : data);
          } catch (_) {
            resolve(null);
          } finally {
            try { ws.close(); } catch (_) {}
          }
        };

        ws.onerror = (err) => {
          clearTimeout(timeout);
          resolve({ error: err.message });
        };
      } catch (err) {
        resolve({ error: err.message });
      }
    });
  }

  buildChatCss(options = {}) {
    const base64Font = getVazirmatnBase64(this.extensionPath);
    const fontFace = base64Font ? `
      @font-face {
        font-family: 'Vazirmatn';
        src: url('data:font/woff2;base64,${base64Font}') format('woff2');
        font-weight: 100 900;
        font-style: normal;
        font-display: swap;
      }
    ` : "";

    const customCss = options.customCss || "";
    return `${fontFace}\n${this.chatCssTemplate}\n${customCss}`;
  }

  buildWorkbenchCss(options = {}) {
    // VS Code workbench CSP blocks data: URI in font-src, but permits vscode-file: protocol
    const normalizedPath = this.extensionPath.replace(/\\/g, "/");
    const localFontUrl = `vscode-file://vscode-app/${normalizedPath}/fonts/Vazirmatn.woff2`;

    const fontFace = `
      @font-face {
        font-family: 'Vazirmatn';
        src: url('${localFontUrl}') format('woff2');
        font-weight: 100 900;
        font-style: normal;
        font-display: swap;
      }
    `;

    const customCss = options.customCss || "";
    return `${fontFace}\n${this.workbenchCssTemplate}\n${customCss}`;
  }

  async injectChatTarget(target, options) {
    const css = this.buildChatCss(options);
    const customJs = options.customJs || "";

    const injectionScript = `
      (() => {
        try {
          // 1. Injected styles
          let style = document.getElementById('antigravity-persian-chat-style');
          if (!style) {
            style = document.createElement('style');
            style.id = 'antigravity-persian-chat-style';
            document.head.appendChild(style);
          }
          style.textContent = ${JSON.stringify(css)};

          // 2. Chat observer & RTL formatting
          ${this.chatObserverJs}

          // 3. User custom JS if any
          ${customJs}

          // 4. Horizontal scroll class
          if (${Boolean(this.horizontalScrollEnabled)}) {
            document.body.classList.add('agy-horizontal-scroll-enabled');
          } else {
            document.body.classList.remove('agy-horizontal-scroll-enabled');
          }

          return { success: true, targetId: ${JSON.stringify(target.id)} };
        } catch (e) {
          return { error: e.message };
        }
      })()
    `;

    const res = await this.evaluateOnTarget(target.webSocketDebuggerUrl, injectionScript);
    this.log(`Injected chat [${target.id.substring(0, 8)}]: ${JSON.stringify(res)}`);
  }

  async injectWorkbenchTarget(target, options) {
    const css = this.buildWorkbenchCss(options);

    const injectionScript = `
      (() => {
        try {
          // 1. Workbench style
          let style = document.getElementById('antigravity-persian-workbench-style');
          if (!style) {
            style = document.createElement('style');
            style.id = 'antigravity-persian-workbench-style';
            document.head.appendChild(style);
          }
          style.textContent = ${JSON.stringify(css)};

          // 2. Workbench observer (Toast notifications, fullscreen managers, and line RTL)
          ${this.workbenchObserverJs}

          return { success: true, target: 'workbench' };
        } catch (e) {
          return { error: e.message };
        }
      })()
    `;

    const res = await this.evaluateOnTarget(target.webSocketDebuggerUrl, injectionScript);
    this.log(`Injected workbench [${target.id.substring(0, 8)}]: ${JSON.stringify(res)}`);
  }

  async cycle(options = {}) {
    const portInfo = this.findDevToolsActivePort();
    if (!portInfo) {
      return;
    }

    let targets = [];
    try {
      targets = await this.fetchTargets(portInfo.port);
    } catch (_) {
      return;
    }

    const currentTargetIds = new Set(targets.map((t) => t.id));

    // Cleanup stale target IDs
    for (const id of this.injectedTargets) {
      if (!currentTargetIds.has(id)) {
        this.injectedTargets.delete(id);
      }
    }

    for (const target of targets) {
      const isWorkbench = target.type === "page" && target.url.includes("workbench.html");
      const isChat = target.type === "iframe" &&
        (target.url.includes("/c/") || target.url.includes("/artifact") || target.url.includes("extensionView=true"));
      const isMarkdownPreview = target.type === "iframe" &&
        (target.url.includes("markdown") || target.url.includes("preview"));

      if (isWorkbench && options.enableWorkbench !== false) {
        let isHealthy = false;
        if (this.injectedTargets.has(target.id)) {
          const check = await this.evaluateOnTarget(
            target.webSocketDebuggerUrl,
            `Boolean(window.__antigravityPersianWorkbench && document.getElementById('antigravity-persian-workbench-style'))`
          );
          isHealthy = (check === true);
        }

        if (!isHealthy) {
          this.injectedTargets.add(target.id);
          await this.injectWorkbenchTarget(target, options);
        }
      } else if ((isChat || isMarkdownPreview) && options.enableChat !== false) {
        let isHealthy = false;
        if (this.injectedTargets.has(target.id)) {
          const check = await this.evaluateOnTarget(
            target.webSocketDebuggerUrl,
            `Boolean(window.__antigravityPersian && document.getElementById('antigravity-persian-chat-style'))`
          );
          isHealthy = (check === true);
        }

        if (!isHealthy) {
          this.injectedTargets.add(target.id);
          await this.injectChatTarget(target, options);
        }

        if (isChat && this.notificationsEnabled) {
          // Workspace Affinity Check:
          // If this window has an associated workspaceUri, and the target chat has a workspaceUri,
          // only monitor this target if the workspaceUri matches this window!
          let isTargetOwner = true;
          if (this.myWorkspaceUri) {
            const targetWsUri = this.getTargetWorkspaceUri(target.url);
            if (targetWsUri) {
              isTargetOwner = (decodeURIComponent(targetWsUri) === decodeURIComponent(this.myWorkspaceUri));
            }
          }

          if (isTargetOwner) {
            try {
              const statusExpr = `(() => {
                const stopBtn = document.querySelector("[aria-label*='Stop'], button.stop, [title*='Stop execution']");
                const isRunning = Boolean(stopBtn);
                const questionBox = document.querySelector("[data-testid*='question'], [data-testid*='permission'], .question-container, [role='dialog']");
                const hasQuestionForm = Boolean(questionBox);
                let title = document.title || 'Antigravity';
                title = title.replace(/ - [^-\\n]+ - Antigravity$/, '').replace(/ - Antigravity$/, '').trim();
                return { isRunning, isWaitingInput: hasQuestionForm && !isRunning, title };
              })()`;
              const state = await this.evaluateOnTarget(target.webSocketDebuggerUrl, statusExpr);
              if (state && typeof state.isRunning === "boolean") {
                this.handleAgentStateTransition(target.id, state, target.url);
              }
            } catch (_) {}
          }
        }
      }
    }
  }

  start(options = {}) {
    if (this.isRunning) return;
    this.isRunning = true;
    this.injectedTargets.clear();
    this.reloadTemplates();

    const run = async () => {
      try {
        await this.cycle(options);
      } catch (err) {
        this.log(`Cycle error: ${err.message}`);
      }
      if (this.isRunning) {
        this.timer = setTimeout(run, 2000);
      }
    };

    run();
    setTimeout(() => { if (this.isRunning) this.cycle(options); }, 600);
  }

  stop() {
    this.isRunning = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.injectedTargets.clear();
  }

  async reapply(options = {}) {
    this.reloadTemplates();
    this.injectedTargets.clear();
    return this.cycle(options);
  }

  async toggleHorizontalScroll(enabled) {
    this.horizontalScrollEnabled = Boolean(enabled);
    const portInfo = this.findDevToolsActivePort();
    if (!portInfo) return;
    try {
      const targets = await this.fetchTargets(portInfo.port);
      const script = `(() => {
        if (${this.horizontalScrollEnabled}) {
          document.body.classList.add('agy-horizontal-scroll-enabled');
        } else {
          document.body.classList.remove('agy-horizontal-scroll-enabled');
        }
        return { scroll: ${this.horizontalScrollEnabled} };
      })()`;
      for (const target of targets) {
        const isChat = target.type === "iframe" &&
          (target.url.includes("/c/") || target.url.includes("/artifact") || target.url.includes("extensionView=true"));
        if (isChat) {
          await this.evaluateOnTarget(target.webSocketDebuggerUrl, script);
        }
      }
    } catch (_) {}
  }

  setNotificationsEnabled(enabled, soundEnabled) {
    this.notificationsEnabled = Boolean(enabled);
    if (typeof soundEnabled === "boolean") {
      this.notificationSoundEnabled = soundEnabled;
    }
  }

  handleAgentStateTransition(targetId, currentState, targetUrl) {
    if (!this.notificationsEnabled) return;
    const prev = this.targetAgentStates.get(targetId);
    if (!prev) {
      this.targetAgentStates.set(targetId, {
        isRunning: currentState.isRunning,
        isWaitingInput: currentState.isWaitingInput,
        title: currentState.title,
        lastNotifiedState: null
      });
      return;
    }

    const projectName = this.getTargetProjectName(targetUrl);

    // 1. Agent finished work (was running, now stopped)
    if (prev.isRunning && !currentState.isRunning) {
      if (prev.lastNotifiedState !== "finished") {
        if (this.acquireNotificationLock(targetId, "finished")) {
          this.log(`[Notification] Agent finished in [${projectName}] "${currentState.title}"`);
          this.sendLinuxNotification(
            `[پروژه: ${projectName}] پایان کار ایجنت`,
            `پاسخ و پردازش ایجنت در «${currentState.title}» تکمیل شد.`,
            "normal",
            true,
            projectName
          );
        }
        currentState.lastNotifiedState = "finished";
      }
    } else if (!prev.isWaitingInput && currentState.isWaitingInput && !currentState.isRunning) {
      // 2. Agent waiting for user response / input
      if (prev.lastNotifiedState !== "waiting") {
        if (this.acquireNotificationLock(targetId, "waiting")) {
          this.log(`[Notification] Agent waiting for input in [${projectName}] "${currentState.title}"`);
          this.sendLinuxNotification(
            `[پروژه: ${projectName}] نیاز به اقدام شما`,
            `ایجنت در «${currentState.title}» منتظر پاسخ یا تایید شماست.`,
            "critical",
            true,
            projectName
          );
        }
        currentState.lastNotifiedState = "waiting";
      }
    } else if (currentState.isRunning) {
      currentState.lastNotifiedState = "running";
    }

    this.targetAgentStates.set(targetId, {
      isRunning: currentState.isRunning,
      isWaitingInput: currentState.isWaitingInput,
      title: currentState.title,
      lastNotifiedState: currentState.lastNotifiedState ?? prev.lastNotifiedState
    });
  }

  sendLinuxNotification(title, body, urgency = "normal", playSound = true, projectName = null) {
    if (!this.notificationsEnabled) return;
    const iconCandidates = [
      "/opt/antigravity-ide/resources/app/extensions/agy/img/logo.png",
      "/opt/antigravity-ide/resources/app/out/media/jetski-logo-white.svg",
      path.join(this.extensionPath, "images", "icon.png")
    ];
    let iconPath = iconCandidates.find(p => fs.existsSync(p)) || "dialog-information";

    const args = [
      "-a", "Antigravity IDE",
      "-i", iconPath,
      "-u", urgency,
      "-A", "default=مشاهده چت",
      "-t", urgency === "critical" ? "25000" : "15000",
      title,
      body
    ];

    try {
      const proc = spawn("notify-send", args);
      let actionClicked = false;

      proc.stdout.on("data", (chunk) => {
        const out = chunk.toString().trim();
        if (out === "default" || out.includes("default")) {
          actionClicked = true;
        }
      });

      proc.on("close", () => {
        if (actionClicked && projectName) {
          this.log(`[Notification] Notification clicked for project "${projectName}". Focusing window...`);
          this.focusProjectWindow(projectName);
        }
      });

      proc.on("error", (err) => {
        this.log(`notify-send process error: ${err.message}`);
      });
    } catch (err) {
      this.log(`notify-send spawn error: ${err.message}`);
    }

    if (playSound && this.notificationSoundEnabled) {
      const soundFiles = [
        "/usr/share/sounds/freedesktop/stereo/complete.oga",
        "/usr/share/sounds/freedesktop/stereo/message.oga",
        "/usr/share/sounds/freedesktop/stereo/bell.oga"
      ];
      const soundFile = soundFiles.find(p => fs.existsSync(p));
      if (soundFile) {
        const player = fs.existsSync("/usr/bin/paplay") ? "paplay" : (fs.existsSync("/usr/bin/pw-play") ? "pw-play" : null);
        if (player) {
          execFile(player, [soundFile], { timeout: 3000 }, () => {});
        }
      }
    }
  }

  focusProjectWindow(projectName) {
    if (!projectName) return;
    execFile("hyprctl", ["clients", "-j"], { timeout: 3000 }, (err, stdout) => {
      if (err || !stdout) {
        this.log(`[Hyprland] Error fetching clients: ${err?.message}`);
        return;
      }
      try {
        const clients = JSON.parse(stdout);
        const agyClients = clients.filter(c => c.class === "antigravity-ide");
        const match = agyClients.find(c =>
          c.title.startsWith(projectName + " - ") ||
          c.title === projectName ||
          c.title.toLowerCase().includes(projectName.toLowerCase())
        );

        if (match && match.workspace) {
          const wsId = match.workspace.id || match.workspace.name;
          this.log(`[Hyprland] Switching to workspace ${wsId} for project "${projectName}" (addr: ${match.address})`);

          // 1. Switch workspace via Lua dispatcher
          execFile("hyprctl", ["dispatch", `hl.dsp.focus({ workspace = "${wsId}" })`], (dispErr) => {
            if (dispErr) {
              execFile("hyprctl", ["dispatch", "workspace", String(wsId)], () => {});
            }
          });

          // 2. Focus exact window address
          if (match.address) {
            execFile("hyprctl", ["dispatch", `hl.dsp.focus({ window = "address:${match.address}" })`], (winErr) => {
              if (winErr) {
                execFile("hyprctl", ["dispatch", "focuswindow", `address:${match.address}`], () => {});
              }
            });
          }
        } else {
          this.log(`[Hyprland] No matching Antigravity window found for project "${projectName}"`);
        }
      } catch (parseErr) {
        this.log(`[Hyprland] Error parsing clients json: ${parseErr.message}`);
      }
    });
  }
}

module.exports = CdpClient;
