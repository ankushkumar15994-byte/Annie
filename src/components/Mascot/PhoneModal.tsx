import React, { useState, useEffect } from 'react'
import { X, Smartphone, Wifi, Play, Square, CheckCircle2, AlertCircle } from 'lucide-react'

interface PhoneModalProps {
  onClose: () => void
}

export const PhoneModal: React.FC<PhoneModalProps> = ({ onClose }) => {
  const [status, setStatus] = useState<{ running: boolean; url: string; port: number; ip: string }>({
    running: false,
    url: '',
    port: 3847,
    ip: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [adbStatus, setAdbStatus] = useState<{ connected: boolean; model: string; battery: string; message: string }>({
    connected: false,
    model: 'Checking...',
    battery: 'N/A',
    message: '',
  })

  useEffect(() => {
    checkStatus()
    checkAdb()
  }, [])

  const checkStatus = async () => {
    if (window.annieAPI && window.annieAPI.getGatewayStatus) {
      const s = await window.annieAPI.getGatewayStatus()
      setStatus(s)
    }
  }

  const checkAdb = async () => {
    if (window.annieAPI && window.annieAPI.getAdbStatus) {
      const res = await window.annieAPI.getAdbStatus()
      setAdbStatus(res)
    }
  }

  const handleStart = async () => {
    setLoading(true)
    setError(null)
    try {
      if (window.annieAPI && window.annieAPI.startPhoneGateway) {
        const s = await window.annieAPI.startPhoneGateway()
        setStatus(s)
      } else {
        setError('Phone Gateway is only available when running in Electron.')
      }
    } catch (e: any) {
      setError(e.message || 'Failed to start gateway.')
    } finally {
      setLoading(false)
    }
  }

  const handleStop = async () => {
    setLoading(true)
    try {
      if (window.annieAPI && window.annieAPI.stopPhoneGateway) {
        await window.annieAPI.stopPhoneGateway()
        await checkStatus()
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col p-6 animate-fade-in text-slate-100 select-none overflow-hidden">
      
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-5 h-5 text-cyan-400" />
          <h2 className="font-bold text-base tracking-wide bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
            ANNIE // Mobile Companion Gateway
          </h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-5 pr-1 font-sans text-xs">
        <div className="p-3.5 rounded-2xl bg-cyan-950/30 border border-cyan-500/20 flex items-start gap-3 text-cyan-200">
          <Wifi className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Annie's Mobile Gateway starts a local Node.js HTTP server on your PC. Any phone or tablet connected to your home Wi-Fi can access Annie remotely to send commands or trigger PC automation tasks!
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center gap-2 text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-6 rounded-3xl bg-slate-900/80 border border-white/10 flex flex-col items-center justify-center text-center space-y-4">
          <div className={`p-4 rounded-full ${status.running ? 'bg-emerald-500/20 text-emerald-400 animate-pulse' : 'bg-slate-800 text-slate-500'}`}>
            <Smartphone className="w-10 h-10" />
          </div>

          <div>
            <h3 className="font-bold text-sm text-slate-200">
              {status.running ? 'Gateway Server is ONLINE' : 'Gateway Server is OFFLINE'}
            </h3>
            <p className="text-slate-400 text-xs mt-1">
              {status.running ? 'Your phone can connect immediately over Wi-Fi!' : 'Click start below to expose Annie to your mobile devices.'}
            </p>
          </div>

          {status.running && status.url && (
            <div className="w-full max-w-xs p-3 rounded-2xl bg-black/60 border border-cyan-500/40 space-y-1.5">
              <span className="text-[10px] text-cyan-400 font-bold uppercase tracking-wider block">Connect on Phone Browser:</span>
              <a 
                href={status.url} 
                target="_blank" 
                rel="noreferrer"
                className="font-mono text-sm font-bold text-white hover:text-cyan-300 underline block break-all"
              >
                {status.url}
              </a>
              <span className="text-[10px] text-slate-500 block">IP: {status.ip} | Port: {status.port}</span>
            </div>
          )}

          <div className="pt-2">
            {!status.running ? (
              <button
                onClick={handleStart}
                disabled={loading}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-cyan-500/25 hover:opacity-90 transition-all disabled:opacity-50"
              >
                <Play className="w-4 h-4 fill-current" /> Start Mobile Companion Server
              </button>
            ) : (
              <button
                onClick={handleStop}
                disabled={loading}
                className="px-6 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-rose-600/25 transition-all disabled:opacity-50"
              >
                <Square className="w-4 h-4 fill-current" /> Stop Mobile Gateway
              </button>
            )}
          </div>
        </div>

        {/* ADB Phone Automation Section */}
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-pink-500/20 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-pink-400" />
              <h3 className="font-bold text-sm text-slate-200">Android Direct Control (ADB)</h3>
            </div>
            <button
              onClick={checkAdb}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-slate-300 transition-colors"
            >
              Refresh Phone
            </button>
          </div>

          <div className="p-3 rounded-2xl bg-slate-950/60 border border-white/5 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-pink-300">{adbStatus.connected ? adbStatus.model : 'No Phone Connected'}</p>
              <p className="text-[10px] text-slate-400">{adbStatus.message || 'Connect phone via USB & enable USB Debugging'}</p>
            </div>
            {adbStatus.connected && (
              <div className="px-2.5 py-1 rounded-xl bg-pink-500/20 border border-pink-500/30 text-pink-300 font-mono font-bold text-xs">
                ⚡ {adbStatus.battery}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            <button
              onClick={() => window.annieAPI?.executeAdbCommand('launch-app', 'youtube')}
              disabled={!adbStatus.connected}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 font-semibold text-slate-200 text-[11px] transition-all border border-white/5"
            >
              📺 YouTube
            </button>
            <button
              onClick={() => window.annieAPI?.executeAdbCommand('launch-app', 'camera')}
              disabled={!adbStatus.connected}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 font-semibold text-slate-200 text-[11px] transition-all border border-white/5"
            >
              📸 Camera
            </button>
            <button
              onClick={() => window.annieAPI?.executeAdbCommand('lock')}
              disabled={!adbStatus.connected}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 font-semibold text-slate-200 text-[11px] transition-all border border-white/5"
            >
              🔒 Lock
            </button>
            <button
              onClick={() => window.annieAPI?.executeAdbCommand('home')}
              disabled={!adbStatus.connected}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 font-semibold text-slate-200 text-[11px] transition-all border border-white/5"
            >
              🏠 Home
            </button>
          </div>
        </div>

        <div className="space-y-2 border-t border-white/10 pt-4">
          <h4 className="font-semibold text-slate-300 text-xs flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> How It Works Under The Hood:
          </h4>
          <ul className="list-disc list-inside space-y-1 text-slate-400 text-[11px] leading-relaxed">
            <li><strong>Node HTTP Module:</strong> Electron initializes `http.createServer(port 3847)` directly inside the host operating system.</li>
            <li><strong>LAN Discovery:</strong> We inspect `os.networkInterfaces()` to find your PC's local Wi-Fi IPv4 address (e.g. `192.168.x.x`).</li>
            <li><strong>IPC Bridge:</strong> When you tap a command on your phone, the HTTP server emits `remote-phone-command` via IPC straight to React!</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
