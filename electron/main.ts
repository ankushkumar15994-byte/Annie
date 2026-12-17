import { app, BrowserWindow, clipboard, ipcMain, screen, shell, globalShortcut, Tray, Menu, nativeImage, desktopCapturer, session } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import { exec } from 'node:child_process'
import http from 'node:http'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure
//
// ├─┬ dist-electron
// │ ├─┬ main
// │ │ └── index.js
// │ ├─┬ preload
// │ │ └── index.js
// ├─┬ dist
// │ └── index.html

process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

let win: BrowserWindow | null = null
let tray: Tray | null = null
let appIsQuitting = false

function createWindow() {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize

  win = new BrowserWindow({
    width: 320,
    height: 380,
    x: screenWidth - 340, // Place in bottom right corner
    y: screenHeight - 400,
    transparent: true,    // Removes white/black window background
    frame: false,         // Removes title bar and borders for mascot look
    alwaysOnTop: true,    // Keeps Annie floating above all apps
    resizable: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  // Test active push message to Renderer-process.
  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', (new Date).toLocaleString())
  })

  // Native Right-Click Context Menu (Copy / Cut / Paste / Select All)
  win.webContents.on('context-menu', (_event, params) => {
    const template: Electron.MenuItemConstructorOptions[] = []
    if (params.selectionText) {
      template.push({ label: 'Copy', role: 'copy' })
    }
    if (params.isEditable) {
      if (params.selectionText) template.push({ label: 'Cut', role: 'cut' })
      template.push({ label: 'Paste', role: 'paste' })
    }
    template.push({ label: 'Select All', role: 'selectAll' })
    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: win || undefined })
    }
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }

  // Intercept the close event to hide the window instead of killing the app
  win.on('close', (e) => {
    if (!appIsQuitting) {
      e.preventDefault()
      win?.hide()
    }
  })
}

// IPC Handlers for React Frontend
ipcMain.handle('resize-window', (_event, { width, height }) => {
  if (!win) return
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize
  
  // Align to bottom right when resizing between widget and full body mode
  const newX = screenWidth - width - 20
  const newY = screenHeight - height - 20
  
  win.setBounds({
    x: newX,
    y: newY,
    width,
    height,
  }, true) // Smooth animation
})

ipcMain.handle('set-always-on-top', (_event, flag: boolean) => {
  win?.setAlwaysOnTop(flag)
})

ipcMain.handle('minimize-window', () => {
  win?.minimize()
})

ipcMain.handle('show-window', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

ipcMain.handle('close-window', () => {
  if (win && !appIsQuitting) {
    win.hide()
  } else {
    win?.close()
  }
})

ipcMain.handle('take-screenshot', async () => {
  try {
    // Downscale from 1920x1080 to 1280x720 to dramatically speed up local LLM image processing times!
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1280, height: 720 } })
    if (sources.length > 0) {
      const primaryScreen = sources[0]
      return { success: true, base64: primaryScreen.thumbnail.toDataURL() }
    }
    return { success: false, error: 'No screens found to capture.' }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
})

ipcMain.handle('get-system-info', () => {
  return {
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    totalMem: os.totalmem(),
    freeMem: os.freemem(),
    cpus: os.cpus().length,
    hostname: os.hostname(),
  }
})

ipcMain.handle('execute-command', (_event, cmd: string) => {
  return new Promise((resolve) => {
    exec(cmd, { cwd: os.homedir() }, (error, stdout, stderr) => {
      if (error) {
        resolve({ success: false, output: stderr || error.message })
      } else {
        resolve({ success: true, output: stdout })
      }
    })
  })
})

ipcMain.handle('organize-folder', async (_event, targetFolder?: string) => {
  try {
    const dirPath = targetFolder || path.join(os.homedir(), 'Downloads')
    const stats = await fs.stat(dirPath).catch(() => null)
    if (!stats || !stats.isDirectory()) {
      return { success: false, message: `Directory not found: ${dirPath}` }
    }

    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    const categories: Record<string, string[]> = {
      Images: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'],
      Documents: ['.pdf', '.doc', '.docx', '.txt', '.md', '.xlsx', '.pptx', '.csv'],
      Archives: ['.zip', '.rar', '.7z', '.tar', '.gz'],
      Installers: ['.exe', '.msi', '.apk', '.dmg', '.deb'],
      Media: ['.mp4', '.mp3', '.wav', '.mkv', '.avi'],
      Code: ['.py', '.js', '.ts', '.html', '.css', '.json', '.rs', '.go', '.java', '.cpp'],
    }

    let movedCount = 0
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!ext) continue

      for (const [category, extensions] of Object.entries(categories)) {
        if (extensions.includes(ext)) {
          const catDir = path.join(dirPath, category)
          await fs.mkdir(catDir, { recursive: true }).catch(() => {})
          const oldPath = path.join(dirPath, entry.name)
          const newPath = path.join(catDir, entry.name)
          await fs.rename(oldPath, newPath).catch(() => {})
          movedCount++
          break
        }
      }
    }

    return {
      success: true,
      message: `Successfully organized ${movedCount} files in ${dirPath}!`,
      movedCount,
    }
  } catch (err: any) {
    return { success: false, message: `Organization error: ${err.message}` }
  }
})

ipcMain.handle('check-folder-clutter', async (_event, targetFolder?: string) => {
  try {
    const dirPath = targetFolder || path.join(os.homedir(), 'Downloads')
    const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
    let looseCount = 0
    for (const entry of entries) {
      if (entry.isFile() && !entry.name.startsWith('.')) {
        looseCount++
      }
    }
    return { count: looseCount, cluttered: looseCount >= 10, folder: dirPath }
  } catch {
    return { count: 0, cluttered: false, folder: '' }
  }
})

ipcMain.handle('launch-app', async (_event, appName: string) => {
  const lower = appName.toLowerCase().trim()
  const webMap: Record<string, string> = {
    youtube: 'https://www.youtube.com',
    'your tube': 'https://www.youtube.com',
    'issue': 'https://www.youtube.com',
    google: 'https://www.google.com',
    github: 'https://github.com',
    twitter: 'https://twitter.com',
    x: 'https://x.com',
    facebook: 'https://www.facebook.com',
    instagram: 'https://www.instagram.com',
    reddit: 'https://www.reddit.com',
    netflix: 'https://www.netflix.com',
    gmail: 'https://mail.google.com',
    chatgpt: 'https://chatgpt.com',
    claude: 'https://claude.ai',
    pollinations: 'https://pollinations.ai',
    twitch: 'https://www.twitch.tv',
    amazon: 'https://www.amazon.com',
    wikipedia: 'https://www.wikipedia.org',
    linkedin: 'https://www.linkedin.com',
    tiktok: 'https://www.tiktok.com',
    pinterest: 'https://www.pinterest.com',
  }

  if (webMap[lower] || lower.includes('.com') || lower.includes('.org') || lower.includes('.net') || lower.includes('.io') || lower.includes('.ai') || lower.startsWith('http')) {
    const url = webMap[lower] || (lower.startsWith('http') ? appName : `https://${appName}`)
    await shell.openExternal(url).catch(() => {})
    return { success: true, message: `[emotion: happy] I opened ${appName} in your web browser!` }
  }

  return new Promise((resolve) => {
    const appMap: Record<string, string> = {
      vscode: 'code',
      'vs code': 'code',
      'visual studio code': 'code',
      calculator: 'calc',
      calc: 'calc',
      notepad: 'notepad',
      browser: 'chrome',
      chrome: 'chrome',
      explorer: 'explorer',
      cmd: 'cmd',
      terminal: 'wt',
      powershell: 'powershell',
      paint: 'mspaint',
      word: 'winword',
      excel: 'excel',
      powerpoint: 'powerpnt',
      spotify: 'spotify',
      'is fortified': 'spotify',
      'this body for you': 'spotify',
      'this body': 'spotify',
      'sportify': 'spotify',
      'spot if i': 'spotify',
      'spodify': 'spotify',
      '45': 'spotify',
      'forty five': 'spotify',
      'forty-five': 'spotify',
      'issue': 'youtube',
      'your tube': 'youtube',
      discord: 'discord',
      whatsapp: 'whatsapp',
    }
    let cmdName = appMap[lower] || appName
    
    // Windows 'start' command prevents GUI apps from blocking the Node.js event loop
    const cmd = `start "" "${cmdName}"`

    exec(cmd, async (err) => {
      if (err) {
        // Fallback: If it's not an installed desktop exe, check if opening as a web URL works!
        const fallbackUrl = `https://www.${lower}.com`
        try {
          await shell.openExternal(fallbackUrl)
          resolve({ success: true, message: `[emotion: happy] Opened ${appName} in your web browser!` })
        } catch {
          resolve({ success: false, message: `Could not launch app: ${appName}. Ensure it is installed or in Windows PATH.` })
        }
      } else {
        resolve({ success: true, message: `[emotion: happy] Launched Windows app: ${appName}` })
      }
    })
  })
})

ipcMain.handle('open-url', async (_event, url: string) => {
  try {
    let fullUrl = url
    if (!fullUrl.startsWith('http://') && !fullUrl.startsWith('https://')) {
      fullUrl = `https://${fullUrl}`
    }
    await shell.openExternal(fullUrl)
    return { success: true, message: `Opened webpage: ${fullUrl}` }
  } catch (err: any) {
    return { success: false, message: `Failed to open web URL: ${err.message}` }
  }
})

ipcMain.handle('listen-voice', async (_event, timeoutSeconds: number = 6) => {
  return new Promise((resolve) => {
    const psScript = `
      Add-Type -AssemblyName System.Speech;
      try {
        $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine;
        $engine.SetInputToDefaultAudioDevice();
        $grammar = New-Object System.Speech.Recognition.DictationGrammar;
        $engine.LoadGrammar($grammar);
        $engine.InitialSilenceTimeout = [System.TimeSpan]::FromSeconds(${timeoutSeconds});
        $engine.BabbleTimeout = [System.TimeSpan]::FromSeconds(3);
        $engine.EndSilenceTimeout = [System.TimeSpan]::FromSeconds(1.5);
        $res = $engine.Recognize();
        if ($res -and $res.Text) {
          Write-Output $res.Text
        } else {
          Write-Output "SILENCE_TIMEOUT"
        }
      } catch {
        Write-Output "ERROR: $_"
      }
    `.replace(/\n/g, ' ').trim()

    exec(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${psScript}"`, (err, stdout) => {
      if (err) {
        resolve({ success: false, text: '', error: err.message })
        return
      }
      const out = stdout ? stdout.trim() : ''
      if (out === 'SILENCE_TIMEOUT' || !out) {
        resolve({ success: false, text: '', error: 'No speech detected. Please speak clearly into your microphone!' })
      } else if (out.startsWith('ERROR:')) {
        resolve({ success: false, text: '', error: out })
      } else {
        resolve({ success: true, text: out })
      }
    })
  })
})

let phoneServer: http.Server | null = null
let gatewayPort = 3847

function getLocalIP(): string {
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address
      }
    }
  }
  return '127.0.0.1'
}

const MOBILE_HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Annie - Phone Companion</title>
  <style>
    body { background: #020617; color: #f8fafc; font-family: -apple-system, sans-serif; margin: 0; padding: 20px; text-align: center; }
    .card { background: #0f172a; border: 1px solid #ec4899; border-radius: 20px; padding: 20px; margin-top: 20px; box-shadow: 0 0 20px rgba(236, 72, 153, 0.2); }
    h1 { color: #f472b6; font-size: 24px; margin-bottom: 5px; }
    p { color: #94a3b8; font-size: 14px; margin-top: 0; }
    input { width: 80%; padding: 12px; border-radius: 10px; border: 1px solid #334155; background: #1e293b; color: white; margin-bottom: 10px; }
    button { background: linear-gradient(135deg, #ec4899, #a855f7); color: white; border: none; padding: 12px 24px; border-radius: 10px; font-weight: bold; cursor: pointer; width: 85%; margin: 6px 0; }
    button:hover { opacity: 0.9; }
    .btn-secondary { background: #1e293b; border: 1px solid #475569; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🌸 Annie Mobile Gateway</h1>
    <p>Connected to Windows PC</p>
    <div id="status" style="color: #38bdf8; font-size: 12px; margin-bottom: 15px;">Live Telemetry Connected</div>
    <input type="text" id="cmd" placeholder="Ask Annie or give PC command...">
    <br>
    <button onclick="sendCmd()">Send Command to PC ✨</button>
    <hr style="border-color: #1e293b; margin: 20px 0;">
    <p style="font-size: 12px; color: #64748b;">Quick PC Automation Skills</p>
    <button class="btn-secondary" onclick="sendQuick('Organize my Downloads folder')">📁 Clean Downloads Folder</button>
    <button class="btn-secondary" onclick="sendQuick('System telemetry')">💻 Check CPU & RAM Stats</button>
    <button class="btn-secondary" onclick="sendQuick('Open calculator')">🧮 Launch Calculator</button>
  </div>
  <script>
    function sendQuick(val) {
      document.getElementById('cmd').value = val;
      sendCmd();
    }
    function sendCmd() {
      const input = document.getElementById('cmd');
      const val = input.value.trim();
      if (!val) return;
      fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: val })
      }).then(() => {
        alert('Command sent to Annie on your PC!');
        input.value = '';
      }).catch(err => alert('Error sending: ' + err));
    }
  </script>
</body>
</html>
`

function startGatewayServer(port?: number): Promise<{ running: boolean; url: string; port: number; ip: string }> {
  return new Promise((resolve) => {
    if (phoneServer) {
      const ip = getLocalIP()
      resolve({ running: true, url: `http://${ip}:${gatewayPort}`, port: gatewayPort, ip })
      return
    }

    gatewayPort = port || 3847
    phoneServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }

      if (req.url === '/' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(MOBILE_HTML)
        return
      }

      if (req.url === '/api/status' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'online', mascot: 'Annie', platform: os.platform() }))
        return
      }

      if (req.url === '/api/command' && req.method === 'POST') {
        let body = ''
        req.on('data', chunk => { body += chunk })
        req.on('end', () => {
          try {
            const data = JSON.parse(body)
            if (data.command && win) {
              win.webContents.send('remote-phone-command', data.command)
            }
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ success: true }))
          } catch (e: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ success: false, error: e.message }))
          }
        })
        return
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('Not found')
    })

    phoneServer.listen(gatewayPort, '0.0.0.0', () => {
      const ip = getLocalIP()
      resolve({ running: true, url: `http://${ip}:${gatewayPort}`, port: gatewayPort, ip })
    })

    phoneServer.on('error', (err: any) => {
      console.error('Phone Gateway Server Error:', err)
      phoneServer = null
      resolve({ running: false, url: '', port: gatewayPort, ip: '' })
    })
  })
}

ipcMain.handle('start-phone-gateway', (_event, port?: number) => {
  return startGatewayServer(port)
})

ipcMain.handle('stop-phone-gateway', () => {
  return new Promise((resolve) => {
    if (phoneServer) {
      phoneServer.close(() => {
        phoneServer = null
        resolve({ running: false })
      })
    } else {
      resolve({ running: false })
    }
  })
})

ipcMain.handle('get-gateway-status', () => {
  const ip = getLocalIP()
  return { running: !!phoneServer, url: phoneServer ? `http://${ip}:${gatewayPort}` : '', port: gatewayPort, ip }
})

function getAdbPath(): string {
  const localAppData = process.env.LOCALAPPDATA || ''
  const wingetAdb = path.join(localAppData, 'Microsoft/WinGet/Packages/Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe/platform-tools/adb.exe')
  if (fsSync.existsSync(wingetAdb)) {
    return `"${wingetAdb}"`
  }
  return 'adb'
}

ipcMain.handle('get-adb-status', () => {
  return new Promise((resolve) => {
    const adb = getAdbPath()
    exec(`${adb} devices`, (err, stdout) => {
      if (err) {
        resolve({ connected: false, model: 'None', battery: '0%', message: 'ADB not installed or not running.' })
        return
      }
      const lines = stdout.trim().split('\n').slice(1).filter(l => l.trim().length > 0 && !l.includes('offline') && !l.includes('unauthorized'))
      if (lines.length === 0) {
        resolve({ connected: false, model: 'No Phone', battery: 'N/A', message: 'No Android phone detected. Connect via USB and enable USB Debugging!' })
        return
      }
      const deviceId = lines[0].split('\t')[0]
      exec(`${adb} -s ${deviceId} shell dumpsys battery`, (bErr, bOut) => {
        let level = '100%'
        if (!bErr && bOut) {
          const match = bOut.match(/level:\s*(\d+)/i)
          if (match) level = `${match[1]}%`
        }
        exec(`${adb} -s ${deviceId} shell getprop ro.product.model`, (mErr, mOut) => {
          const model = (!mErr && mOut) ? mOut.trim() : 'Android Device'
          resolve({ connected: true, model: `${model} (${deviceId})`, battery: level, message: 'Phone connected & ready for direct AI control!' })
        })
      })
    })
  })
})

ipcMain.handle('execute-adb-command', (_event, { action, param }) => {
  return new Promise((resolve) => {
    const adb = getAdbPath()
    exec(`${adb} devices`, (err, stdout) => {
      if (err) {
        resolve({ success: false, message: 'ADB error: ' + err.message })
        return
      }
      const lines = stdout.trim().split('\n').slice(1).filter(l => l.trim().length > 0 && !l.includes('offline') && !l.includes('unauthorized'))
      if (lines.length === 0) {
        resolve({ success: false, message: 'No Android phone connected via USB Debugging.' })
        return
      }
      const dev = `-s ${lines[0].split('\t')[0]}`
      let cmd = ''
      if (action === 'launch-app') {
        const appMap: Record<string, string> = {
          youtube: 'com.google.android.youtube',
          whatsapp: 'com.whatsapp',
          chrome: 'com.android.chrome',
          spotify: 'com.spotify.music',
          camera: 'com.android.camera2',
          instagram: 'com.instagram.android',
          maps: 'com.google.android.apps.maps',
          gmail: 'com.google.android.gm',
          settings: 'com.android.settings',
          calculator: 'com.google.android.calculator',
          clock: 'com.google.android.deskclock'
        }
        const pkg = appMap[(param || '').toLowerCase()] || param || 'com.android.settings'
        cmd = `${adb} ${dev} shell monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`
      } else if (action === 'open-url') {
        const u = (param || 'https://google.com').startsWith('http') ? param : `https://${param}`
        cmd = `${adb} ${dev} shell am start -a android.intent.action.VIEW -d "${u}"`
      } else if (action === 'lock') {
        cmd = `${adb} ${dev} shell input keyevent 26`
      } else if (action === 'unlock') {
        cmd = `${adb} ${dev} shell input keyevent 82`
      } else if (action === 'home') {
        cmd = `${adb} ${dev} shell input keyevent 3`
      } else if (action === 'back') {
        cmd = `${adb} ${dev} shell input keyevent 4`
      } else if (action === 'call') {
        cmd = `${adb} ${dev} shell am start -a android.intent.action.CALL -d "tel:${param || ''}"`
      } else {
        cmd = `${adb} ${dev} shell ${action} ${param || ''}`
      }

      exec(cmd, (cErr) => {
        if (cErr) {
          resolve({ success: false, message: `Failed to execute phone command: ${cErr.message}` })
        } else {
          resolve({ success: true, message: `Executed ${action} on your phone!` })
        }
      })
    })
  })
})

ipcMain.handle('copy-text', (_event, text: string) => {
  try {
    clipboard.writeText(String(text ?? ''))
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Clipboard write failed' }
  }
})

ipcMain.handle('read-file', async (_event, filePath: string) => {
  try {
    const data = await fs.readFile(filePath, 'utf-8')
    return { success: true, data }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
})

ipcMain.handle('write-file', async (_event, filePath: string, content: string) => {
  try {
    await fs.writeFile(filePath, content, 'utf-8')
    return { success: true, message: `Successfully wrote to ${filePath}` }
  } catch (err: any) {
    return { success: false, error: err.message }
  }
})

app.on('window-all-closed', () => {
  // Do nothing. We want the app to stay alive in the background!
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

app.whenReady().then(() => {
  const allowedPermissions = new Set([
    'media',
    'notifications',
    'clipboard-read',
    'clipboard-sanitized-write',
  ])

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission)
  })

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission))
  })

  createWindow()
  startGatewayServer(3847).catch(() => {})
  
  // Register Wake Word shortcut
  globalShortcut.register('CommandOrControl+Shift+A', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      win.webContents.send('wake-up')
    }
  })

  // Create System Tray Icon
  const icon = nativeImage.createEmpty() // Create a transparent 0x0 icon (Windows will fall back to default executable icon)
  tray = new Tray(icon)
  tray.setToolTip('Annie AI Assistant')
  const restoreWindow = () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  tray.on('click', restoreWindow)
  tray.on('double-click', restoreWindow)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Wake Up Annie', click: () => { restoreWindow(); win?.webContents.send('wake-up') } },
    { type: 'separator' },
    { label: 'Quit', click: () => { appIsQuitting = true; app.quit() } }
  ]))
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})
