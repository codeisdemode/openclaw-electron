const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("openclawDesktopAPI", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings) =>
    ipcRenderer.invoke("settings:save", {
      gatewayUrl: settings?.gatewayUrl,
      token: settings?.token,
      launchOnStartup: settings?.launchOnStartup,
      minimizeToTray: settings?.minimizeToTray,
      autoHealthCheck: settings?.autoHealthCheck
    }),
  openDashboardInternal: () => ipcRenderer.invoke("dashboard:openInternal"),
  openDashboardExternal: () => ipcRenderer.invoke("dashboard:openExternal"),
  copyDashboardUrl: () => ipcRenderer.invoke("dashboard:copyUrl"),
  checkGatewayHealth: () => ipcRenderer.invoke("gateway:health"),
  showControlWindow: () => ipcRenderer.invoke("app:showControl")
});
