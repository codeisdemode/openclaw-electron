const api = window.openclawDesktopAPI;

const HEALTH_POLL_MS = 15000;
const MAX_HEALTH_LOG_ROWS = 40;

const els = {
  gatewayUrl: document.getElementById("gatewayUrl"),
  gatewayToken: document.getElementById("gatewayToken"),
  launchOnStartup: document.getElementById("launchOnStartup"),
  minimizeToTray: document.getElementById("minimizeToTray"),
  autoHealthCheck: document.getElementById("autoHealthCheck"),
  dashboardUrl: document.getElementById("dashboardUrl"),
  statusText: document.getElementById("statusText"),
  saveBtn: document.getElementById("saveBtn"),
  healthBtn: document.getElementById("healthBtn"),
  copyBtn: document.getElementById("copyBtn"),
  openInternalBtn: document.getElementById("openInternalBtn"),
  openExternalBtn: document.getElementById("openExternalBtn"),
  healthBadge: document.getElementById("healthBadge"),
  healthMeta: document.getElementById("healthMeta"),
  healthLog: document.getElementById("healthLog")
};

let healthTimer = null;
let latestSettings = null;

function setStatus(text, isError = false) {
  els.statusText.textContent = text;
  els.statusText.style.color = isError ? "#b91c1c" : "#0f172a";
}

function setHealthBadge(state, text) {
  els.healthBadge.classList.remove("ok", "error");
  if (state === "ok") {
    els.healthBadge.classList.add("ok");
  }
  if (state === "error") {
    els.healthBadge.classList.add("error");
  }
  els.healthBadge.textContent = text;
}

function appendHealthLog(text) {
  const item = document.createElement("li");
  item.textContent = text;
  els.healthLog.prepend(item);
  while (els.healthLog.children.length > MAX_HEALTH_LOG_ROWS) {
    els.healthLog.removeChild(els.healthLog.lastChild);
  }
}

function formatTime(date) {
  return date.toLocaleTimeString();
}

function applySettings(settings) {
  latestSettings = settings;
  els.gatewayUrl.value = settings.gatewayUrl || "";
  els.gatewayToken.value = settings.token || "";
  els.dashboardUrl.textContent = settings.dashboardUrl || "";
  els.launchOnStartup.checked = Boolean(settings.launchOnStartup);
  els.launchOnStartup.disabled = !settings.startupSupported;
  els.minimizeToTray.checked = Boolean(settings.minimizeToTray);
  els.autoHealthCheck.checked = Boolean(settings.autoHealthCheck);
}

function collectSettingsFromForm() {
  return {
    gatewayUrl: els.gatewayUrl.value.trim(),
    token: els.gatewayToken.value.trim(),
    launchOnStartup: Boolean(els.launchOnStartup.checked),
    minimizeToTray: Boolean(els.minimizeToTray.checked),
    autoHealthCheck: Boolean(els.autoHealthCheck.checked)
  };
}

function restartHealthTimer() {
  clearInterval(healthTimer);
  healthTimer = null;
  if (!latestSettings || !latestSettings.autoHealthCheck) {
    return;
  }
  healthTimer = setInterval(() => {
    runHealthCheck({ silent: true });
  }, HEALTH_POLL_MS);
}

async function refreshSettings() {
  try {
    const settings = await api.getSettings();
    applySettings(settings);
    restartHealthTimer();
    setStatus("Loaded saved settings.");
  } catch (error) {
    setStatus(`Failed to load settings: ${error.message || String(error)}`, true);
  }
}

async function saveSettings() {
  const settings = collectSettingsFromForm();
  if (!settings.gatewayUrl) {
    setStatus("Gateway URL is required.", true);
    return null;
  }

  try {
    const saved = await api.saveSettings(settings);
    applySettings(saved);
    restartHealthTimer();
    setStatus("Settings saved.");
    return saved;
  } catch (error) {
    setStatus(`Save failed: ${error.message || String(error)}`, true);
    return null;
  }
}

async function runHealthCheck({ silent = false } = {}) {
  if (!silent) {
    setStatus("Checking gateway...");
  }
  const result = await api.checkGatewayHealth();
  const stamp = formatTime(new Date());
  if (result.ok) {
    setHealthBadge("ok", "Online");
    els.healthMeta.textContent = `HTTP ${result.status} in ${result.durationMs} ms`;
    appendHealthLog(`${stamp} OK ${result.status} (${result.durationMs} ms)`);
    if (!silent) {
      setStatus(`Gateway reachable (${result.status}) in ${result.durationMs} ms.`);
    }
  } else {
    setHealthBadge("error", "Offline");
    const message = result.error ? String(result.error) : "Request failed";
    els.healthMeta.textContent = message;
    appendHealthLog(`${stamp} FAIL - ${message}`);
    if (!silent) {
      setStatus(`Gateway health failed: ${message}`, true);
    }
  }
}

els.saveBtn.addEventListener("click", async () => {
  await saveSettings();
});

els.healthBtn.addEventListener("click", async () => {
  const saved = await saveSettings();
  if (!saved) {
    return;
  }
  await runHealthCheck({ silent: false });
});

els.copyBtn.addEventListener("click", async () => {
  const saved = await saveSettings();
  if (!saved) {
    return;
  }
  await api.copyDashboardUrl();
  setStatus("Dashboard URL copied to clipboard.");
});

els.openInternalBtn.addEventListener("click", async () => {
  const saved = await saveSettings();
  if (!saved) {
    return;
  }
  const res = await api.openDashboardInternal();
  setStatus(`Opened in app: ${res.url}`);
});

els.openExternalBtn.addEventListener("click", async () => {
  const saved = await saveSettings();
  if (!saved) {
    return;
  }
  const res = await api.openDashboardExternal();
  setStatus(`Opened in browser: ${res.url}`);
});

refreshSettings().then(async () => {
  setHealthBadge("unknown", "Unknown");
  await runHealthCheck({ silent: true });
});
