const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  clipboard,
  Tray,
  Menu
} = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

const CONFIG_FILE = "openclaw-desktop.json";
const DEFAULT_GATEWAY_URL = process.env.OPENCLAW_GATEWAY_URL || "http://127.0.0.1:18789";
const DEFAULT_TOKEN = process.env.OPENCLAW_GATEWAY_TOKEN || "";
const DEFAULT_WINDOW_BOUNDS = { width: 980, height: 760 };
const HEALTH_TIMEOUT_MS = 5000;

let controlWindow = null;
let dashboardWindow = null;
let tray = null;
let isQuitting = false;
let windowSaveTimer = null;

let state = {
  gatewayUrl: DEFAULT_GATEWAY_URL,
  token: DEFAULT_TOKEN,
  launchOnStartup: false,
  minimizeToTray: true,
  autoHealthCheck: true,
  windowBounds: { ...DEFAULT_WINDOW_BOUNDS }
};

function configPath() {
  return path.join(app.getPath("userData"), CONFIG_FILE);
}

async function readJsonFile(filepath) {
  try {
    const raw = await fs.readFile(filepath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function resolveOpenClawConfigPath() {
  if (process.env.OPENCLAW_CONFIG_PATH) {
    return process.env.OPENCLAW_CONFIG_PATH;
  }
  const stateDir = process.env.OPENCLAW_STATE_DIR || path.join(os.homedir(), ".openclaw");
  return path.join(stateDir, "openclaw.json");
}

function resolveGatewayUrlFromOpenClawConfig(cfg) {
  const port = Number(cfg?.gateway?.port);
  if (!Number.isFinite(port) || port <= 0) {
    return null;
  }
  return `http://127.0.0.1:${port}`;
}

async function resolveGatewayBootstrap() {
  const cfgPath = resolveOpenClawConfigPath();
  const cfg = await readJsonFile(cfgPath);
  if (!cfg || typeof cfg !== "object") {
    return null;
  }

  let token = null;
  if (
    cfg.gateway &&
    cfg.gateway.auth &&
    cfg.gateway.auth.mode === "token" &&
    typeof cfg.gateway.auth.token === "string" &&
    cfg.gateway.auth.token.trim()
  ) {
    token = cfg.gateway.auth.token.trim();
  }

  return {
    token,
    gatewayUrl: resolveGatewayUrlFromOpenClawConfig(cfg)
  };
}

function normalizeUrl(url) {
  const parsed = new URL(String(url || "").trim());
  return parsed.href.replace(/\/$/, "");
}

function supportsLaunchOnStartup() {
  return process.platform === "win32" || process.platform === "darwin";
}

function readStartupSetting() {
  if (!supportsLaunchOnStartup()) {
    return false;
  }
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch {
    return false;
  }
}

function applyStartupSetting(enabled) {
  if (!supportsLaunchOnStartup()) {
    return;
  }
  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    path: process.execPath
  });
}

function resolveDashboardUrl(config = state) {
  const base = normalizeUrl(config.gatewayUrl || DEFAULT_GATEWAY_URL);
  const token = String(config.token || "").trim();
  if (!token) {
    return `${base}/`;
  }
  return `${base}/#token=${encodeURIComponent(token)}`;
}

function normalizeState(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      gatewayUrl: DEFAULT_GATEWAY_URL,
      token: DEFAULT_TOKEN,
      launchOnStartup: readStartupSetting(),
      minimizeToTray: true,
      autoHealthCheck: true,
      windowBounds: { ...DEFAULT_WINDOW_BOUNDS }
    };
  }
  let gatewayUrl = DEFAULT_GATEWAY_URL;
  try {
    gatewayUrl = normalizeUrl(raw.gatewayUrl || DEFAULT_GATEWAY_URL);
  } catch {
    gatewayUrl = DEFAULT_GATEWAY_URL;
  }
  const inputBounds = raw.windowBounds && typeof raw.windowBounds === "object" ? raw.windowBounds : {};
  const width = Number(inputBounds.width);
  const height = Number(inputBounds.height);
  const x = Number(inputBounds.x);
  const y = Number(inputBounds.y);

  const normalizedBounds = {
    width: Number.isFinite(width) && width >= 700 ? width : DEFAULT_WINDOW_BOUNDS.width,
    height: Number.isFinite(height) && height >= 560 ? height : DEFAULT_WINDOW_BOUNDS.height,
    isMaximized: Boolean(inputBounds.isMaximized)
  };
  if (Number.isFinite(x)) {
    normalizedBounds.x = x;
  }
  if (Number.isFinite(y)) {
    normalizedBounds.y = y;
  }

  return {
    gatewayUrl,
    token: typeof raw.token === "string" ? raw.token : DEFAULT_TOKEN,
    launchOnStartup:
      typeof raw.launchOnStartup === "boolean" ? raw.launchOnStartup : readStartupSetting(),
    minimizeToTray: typeof raw.minimizeToTray === "boolean" ? raw.minimizeToTray : true,
    autoHealthCheck: typeof raw.autoHealthCheck === "boolean" ? raw.autoHealthCheck : true,
    windowBounds: normalizedBounds
  };
}

async function loadState() {
  try {
    const parsed = JSON.parse(await fs.readFile(configPath(), "utf8"));
    state = normalizeState(parsed);
  } catch {
    state = normalizeState(null);
  }

  const bootstrap = await resolveGatewayBootstrap();
  let changed = false;
  if (bootstrap) {
    if (!state.token && bootstrap.token) {
      state.token = bootstrap.token;
      changed = true;
    }
    const shouldAdoptGatewayUrl =
      !state.gatewayUrl || state.gatewayUrl === DEFAULT_GATEWAY_URL;
    if (bootstrap.gatewayUrl && shouldAdoptGatewayUrl && state.gatewayUrl !== bootstrap.gatewayUrl) {
      state.gatewayUrl = bootstrap.gatewayUrl;
      changed = true;
    }
  }
  if (changed) {
    await saveState();
  }
}

async function saveState() {
  await fs.writeFile(configPath(), JSON.stringify(state, null, 2), "utf8");
}

function saveControlWindowBoundsSoon() {
  if (!controlWindow || controlWindow.isDestroyed()) {
    return;
  }
  clearTimeout(windowSaveTimer);
  windowSaveTimer = setTimeout(async () => {
    if (!controlWindow || controlWindow.isDestroyed()) {
      return;
    }
    const bounds = controlWindow.getBounds();
    state.windowBounds = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized: controlWindow.isMaximized()
    };
    await saveState();
  }, 250);
}

function buildControlWindowOptions() {
  const bounds = state.windowBounds || DEFAULT_WINDOW_BOUNDS;
  return {
    width: bounds.width || DEFAULT_WINDOW_BOUNDS.width,
    height: bounds.height || DEFAULT_WINDOW_BOUNDS.height,
    ...(Number.isFinite(bounds.x) ? { x: bounds.x } : {}),
    ...(Number.isFinite(bounds.y) ? { y: bounds.y } : {})
  };
}

function showControlWindow() {
  if (controlWindow && !controlWindow.isDestroyed()) {
    controlWindow.show();
    controlWindow.focus();
    return;
  }

  const geometry = buildControlWindowOptions();
  controlWindow = new BrowserWindow({
    ...geometry,
    minWidth: 820,
    minHeight: 680,
    title: "OpenClaw Desktop",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  controlWindow.loadFile("index.html");
  if (state.windowBounds?.isMaximized) {
    controlWindow.maximize();
  }

  controlWindow.on("move", saveControlWindowBoundsSoon);
  controlWindow.on("resize", saveControlWindowBoundsSoon);
  controlWindow.on("maximize", saveControlWindowBoundsSoon);
  controlWindow.on("unmaximize", saveControlWindowBoundsSoon);
  controlWindow.on("close", (event) => {
    if (!isQuitting && state.minimizeToTray) {
      event.preventDefault();
      controlWindow.hide();
    }
  });

  controlWindow.on("closed", () => {
    controlWindow = null;
  });
}

function createOrFocusDashboardWindow(url) {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.loadURL(url);
    dashboardWindow.focus();
    return;
  }

  dashboardWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: "OpenClaw Dashboard",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  dashboardWindow.loadURL(url);
  dashboardWindow.on("closed", () => {
    dashboardWindow = null;
  });
}

function createTrayIfNeeded() {
  if (tray || process.platform === "darwin") {
    return;
  }
  try {
    tray = new Tray(process.execPath);
  } catch (error) {
    // In dev mode `process.execPath` is often electron.exe, which is not a valid tray image.
    tray = null;
    state.minimizeToTray = false;
    console.warn("Tray disabled (icon load failed):", error?.message || String(error));
    return;
  }
  tray.setToolTip("OpenClaw Desktop");
  tray.on("double-click", () => {
    showControlWindow();
  });
  tray.on("click", () => {
    showControlWindow();
  });
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) {
    return;
  }
  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Open Launcher",
      click: () => showControlWindow()
    },
    {
      label: "Open Dashboard In App",
      click: () => createOrFocusDashboardWindow(resolveDashboardUrl(state))
    },
    {
      label: "Open Dashboard In Browser",
      click: async () => shell.openExternal(resolveDashboardUrl(state))
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

function getSettingsPayload() {
  return {
    ...state,
    launchOnStartup: supportsLaunchOnStartup() ? Boolean(state.launchOnStartup) : false,
    startupSupported: supportsLaunchOnStartup(),
    dashboardUrl: resolveDashboardUrl(state)
  };
}

ipcMain.handle("settings:get", async () => {
  return getSettingsPayload();
});

ipcMain.handle("settings:save", async (_event, payload) => {
  const gatewayUrl = normalizeUrl(payload?.gatewayUrl || DEFAULT_GATEWAY_URL);
  const token = String(payload?.token || "").trim();
  const launchOnStartup = Boolean(payload?.launchOnStartup);
  const minimizeToTray =
    typeof payload?.minimizeToTray === "boolean" ? payload.minimizeToTray : state.minimizeToTray;
  const autoHealthCheck =
    typeof payload?.autoHealthCheck === "boolean"
      ? payload.autoHealthCheck
      : state.autoHealthCheck;

  state = {
    ...state,
    gatewayUrl,
    token,
    launchOnStartup: supportsLaunchOnStartup() ? launchOnStartup : false,
    minimizeToTray,
    autoHealthCheck
  };
  applyStartupSetting(state.launchOnStartup);
  await saveState();
  refreshTrayMenu();
  return getSettingsPayload();
});

ipcMain.handle("dashboard:openInternal", async () => {
  const url = resolveDashboardUrl(state);
  createOrFocusDashboardWindow(url);
  return { opened: true, url };
});

ipcMain.handle("dashboard:openExternal", async () => {
  const url = resolveDashboardUrl(state);
  await shell.openExternal(url);
  return { opened: true, url };
});

ipcMain.handle("dashboard:copyUrl", async () => {
  const url = resolveDashboardUrl(state);
  clipboard.writeText(url);
  return { copied: true, url };
});

ipcMain.handle("gateway:health", async () => {
  const base = normalizeUrl(state.gatewayUrl || DEFAULT_GATEWAY_URL);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  const startedAt = Date.now();
  try {
    const response = await fetch(`${base}/`, { signal: controller.signal });
    const durationMs = Date.now() - startedAt;
    return {
      ok: response.ok,
      status: response.status,
      durationMs,
      gatewayUrl: base
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      durationMs: Date.now() - startedAt,
      gatewayUrl: base,
      error: error?.message || String(error)
    };
  } finally {
    clearTimeout(timeout);
  }
});

ipcMain.handle("app:showControl", async () => {
  showControlWindow();
  return { shown: true };
});

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on("second-instance", () => {
  showControlWindow();
});

app.whenReady()
  .then(async () => {
    if (!gotSingleInstanceLock) {
      return;
    }
    await loadState();
    applyStartupSetting(state.launchOnStartup);
    createTrayIfNeeded();
    showControlWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        showControlWindow();
      } else {
        showControlWindow();
      }
    });
  })
  .catch((error) => {
    console.error("App startup failed:", error);
    app.quit();
  });

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !state.minimizeToTray) {
    app.quit();
  }
});
