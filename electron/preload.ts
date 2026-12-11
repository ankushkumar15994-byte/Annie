import { contextBridge, ipcRenderer } from 'electron'

// Expose safe API to React renderer process
contextBridge.exposeInMainWorld('annieAPI', {
  // Window controls
  resizeWindow: (width: number, height: number) => ipcRenderer.invoke('resize-window', { width, height }),
  setAlwaysOnTop: (flag: boolean) => ipcRenderer.invoke('set-always-on-top', flag),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  showWindow: () => ipcRenderer.invoke('show-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  
  // PC Automation Skills
  getSystemInfo: () => ipcRenderer.invoke('get-system-info'),
  executeCommand: (cmd: string) => ipcRenderer.invoke('execute-command', cmd),
  organizeFolder: (targetFolder?: string) => ipcRenderer.invoke('organize-folder', targetFolder),
  launchApp: (appName: string) => ipcRenderer.invoke('launch-app', appName),
  openUrl: (url: string) => ipcRenderer.invoke('open-url', url),
  startPhoneGateway: (port?: number) => ipcRenderer.invoke('start-phone-gateway', port),
  stopPhoneGateway: () => ipcRenderer.invoke('stop-phone-gateway'),
  getGatewayStatus: () => ipcRenderer.invoke('get-gateway-status'),
  checkFolderClutter: (targetFolder?: string) => ipcRenderer.invoke('check-folder-clutter', targetFolder),
  getAdbStatus: () => ipcRenderer.invoke('get-adb-status'),
  executeAdbCommand: (action: string, param?: string) => ipcRenderer.invoke('execute-adb-command', { action, param }),
  onPhoneCommand: (callback: (cmd: string) => void) => ipcRenderer.on('remote-phone-command', (_event, cmd) => callback(cmd)),
  offPhoneCommand: () => ipcRenderer.removeAllListeners('remote-phone-command'),
  onWakeUp: (callback: () => void) => ipcRenderer.on('wake-up', () => callback()),
  offWakeUp: () => ipcRenderer.removeAllListeners('wake-up'),
  listenVoice: (timeoutSeconds?: number) => ipcRenderer.invoke('listen-voice', timeoutSeconds),
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),
  writeFile: (filePath: string, content: string) => ipcRenderer.invoke('write-file', filePath, content),
  takeScreenshot: () => ipcRenderer.invoke('take-screenshot'),
  copyText: (text: string) => ipcRenderer.invoke('copy-text', text),
})

export type AnnieAPI = {
  resizeWindow: (width: number, height: number) => Promise<void>
  setAlwaysOnTop: (flag: boolean) => Promise<void>
  minimizeWindow: () => Promise<void>
  showWindow: () => Promise<void>
  closeWindow: () => Promise<void>
  getSystemInfo: () => Promise<any>
  executeCommand: (cmd: string) => Promise<any>
  organizeFolder: (targetFolder?: string) => Promise<{ success: boolean; message: string; movedCount?: number }>
  launchApp: (appName: string) => Promise<{ success: boolean; message: string }>
  openUrl: (url: string) => Promise<{ success: boolean; message: string }>
  startPhoneGateway: (port?: number) => Promise<{ running: boolean; url: string; port: number; ip: string }>
  stopPhoneGateway: () => Promise<{ running: boolean }>
  getGatewayStatus: () => Promise<{ running: boolean; url: string; port: number; ip: string }>
  checkFolderClutter: (targetFolder?: string) => Promise<{ count: number; cluttered: boolean; folder: string }>
  getAdbStatus: () => Promise<{ connected: boolean; model: string; battery: string; message: string }>
  executeAdbCommand: (action: string, param?: string) => Promise<{ success: boolean; message: string }>
  onPhoneCommand: (callback: (cmd: string) => void) => void
  offPhoneCommand: () => void
  onWakeUp: (callback: () => void) => void
  offWakeUp: () => void
  listenVoice?: (timeoutSeconds?: number) => Promise<{ success: boolean; text: string; error?: string }>
  readFile: (filePath: string) => Promise<{ success: boolean; data?: string; error?: string }>
  writeFile: (filePath: string, content: string) => Promise<{ success: boolean; message?: string; error?: string }>
  takeScreenshot: () => Promise<{ success: boolean; base64?: string; error?: string }>
  copyText: (text: string) => Promise<{ success: boolean; error?: string }>
}

declare global {
  interface Window {
    annieAPI: AnnieAPI
  }
}
