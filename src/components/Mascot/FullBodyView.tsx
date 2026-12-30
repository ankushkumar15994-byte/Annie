import React, { useState, useEffect, useRef } from 'react'
import { AnimeAvatar } from './AnimeAvatar'
import { HolographicHUD } from '../Ultron/HolographicHUD'
import { UltronCommandCenter } from '../Ultron/UltronCommandCenter'
import type { MascotState, ChatMessage, SystemStats, SpeakerId, UploadedAttachment } from '../../types'
import { formatBytes, processUploadedFiles } from '../../utils/attachments'
import { copyToClipboard } from '../../utils/clipboard'
import {
  Minimize2,
  X,
  Send,
  Mic,
  MicOff,
  Terminal,
  Sparkles,
  Cpu,
  Activity,
  Settings,
  Smartphone,
  Palette,
  Shield,
  RotateCcw,
  AlertTriangle,
  FileText,
  Paperclip,
  Film,
  Image as ImageIcon,
  Music,
  UploadCloud,
  Copy,
  Check,
  VolumeX,
} from 'lucide-react'
import { FormattedMessage, stripFormattingForPreview } from './FormattedMessage'
import { SettingsModal } from './SettingsModal'
import { PhoneModal } from './PhoneModal'
import { ThemeModal, type ThemeConfig } from './ThemeModal'
import { voiceEngine } from '../../services/voice/voiceEngine'
import { agentCore } from '../../services/ai/agentCore'
import {
  ultronClient,
  type UltronActiveTask,
  type UltronConfirmRequest,
  type UltronTelemetry,
} from '../../services/ultron/ultronClient'

interface FullBodyViewProps {
  annieState: MascotState
  ultronState: MascotState
  activeSpeaker: SpeakerId
  stageMode: 'dual' | 'annie' | 'ultron'
  onStageModeChange: (mode: 'dual' | 'annie' | 'ultron') => void
  onSelectSpeaker: (speaker: SpeakerId) => void
  setState: (state: MascotState) => void
  onCollapse: () => void
  messages: ChatMessage[]
  onSendMessage: (text: string, attachments?: UploadedAttachment[]) => void
  onStopSpeaking?: () => void
  themeConfig: ThemeConfig
  onUpdateTheme: (newConfig: ThemeConfig) => void
  activeTask: UltronActiveTask
  audioLevel: number
  speechText?: string
  telemetry: UltronTelemetry | null
  undoHistory: string[]
  confirmRequest: UltronConfirmRequest | null
  dossier: { title: string; content: string } | null
  onDismissDossier: () => void
}

export const FullBodyView: React.FC<FullBodyViewProps> = ({
  annieState,
  ultronState,
  activeSpeaker,
  stageMode,
  onStageModeChange,
  onSelectSpeaker,
  setState,
  onCollapse,
  messages,
  onSendMessage,
  onStopSpeaking,
  themeConfig,
  onUpdateTheme,
  activeTask,
  audioLevel,
  speechText,
  telemetry,
  undoHistory,
  confirmRequest,
  dossier,
  onDismissDossier,
}) => {
  const [inputVal, setInputVal] = useState('')
  const [stats, setStats] = useState<SystemStats | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showPhoneModal, setShowPhoneModal] = useState(false)
  const [showThemeModal, setShowThemeModal] = useState(false)
  const [showUltronCenter, setShowUltronCenter] = useState(false)
  const [langMode, setLangMode] = useState<'auto' | 'en' | 'hi'>(() => agentCore.getConfig().language || 'auto')
  const [wakeWordOnly, setWakeWordOnly] = useState<boolean>(() => voiceEngine.isWakeWordRequired())
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([])
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [isProcessingUpload, setIsProcessingUpload] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const videoInputRef = useRef<HTMLInputElement>(null)

  const cycleLanguage = () => {
    const order: Array<'auto' | 'hi' | 'en'> = ['auto', 'hi', 'en']
    const next = order[(order.indexOf(langMode) + 1) % order.length]
    setLangMode(next)
    agentCore.saveConfig({ language: next })
  }

  useEffect(() => {
    if (window.annieAPI && window.annieAPI.getSystemInfo) {
      window.annieAPI.getSystemInfo().then(setStats).catch(() => {})
    }
  }, [])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleFilesAdded = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    setIsProcessingUpload(true)
    try {
      const processed = await processUploadedFiles(files)
      if (processed.length > 0) {
        setPendingAttachments((prev) => [...prev, ...processed])
      }
    } finally {
      setIsProcessingUpload(false)
    }
  }

  const removePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((a) => a.id === id)
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl)
        } catch {}
      }
      return prev.filter((a) => a.id !== id)
    })
  }

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputVal.trim() && pendingAttachments.length === 0) return
    const toSend = pendingAttachments
    setPendingAttachments([])
    onSendMessage(inputVal, toSend)
    setInputVal('')
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
      e.preventDefault()
      handleFilesAdded(e.clipboardData.files)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isDraggingFiles) setIsDraggingFiles(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDraggingFiles(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingFiles(false)
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      handleFilesAdded(e.dataTransfer.files)
    }
  }

  const activeState = activeSpeaker === 'ultron' ? ultronState : annieState
  const isAnySpeaking = annieState === 'speaking' || ultronState === 'speaking' || voiceEngine.isSpeaking()
  const isUltron = stageMode === 'ultron' || (stageMode === 'dual' && activeSpeaker === 'ultron')

  const toggleWakeWordOnly = () => {
    const next = !wakeWordOnly
    setWakeWordOnly(next)
    voiceEngine.setWakeWordRequired(next)
  }

  const toggleMic = () => {
    const started = voiceEngine.toggleListening(true, wakeWordOnly)
    if (started) {
      setState('listening')
    } else {
      setState('idle')
    }
  }

  const formatMem = (bytes?: number) => {
    if (!bytes) return '0 GB'
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative w-full h-full flex flex-col bg-slate-950/92 backdrop-blur-2xl rounded-3xl shadow-2xl overflow-hidden text-slate-100 select-none animate-fade-in border ${
        stageMode === 'dual'
          ? 'border-purple-500/35'
          : isUltron
          ? 'border-red-500/40'
          : 'border-pink-500/30'
      }`}
    >
      {/* Drag & Drop File / Video Overlay */}
      {isDraggingFiles && (
        <div className="no-drag absolute inset-0 z-50 bg-slate-950/88 backdrop-blur-md border-2 border-dashed border-cyan-400/70 rounded-3xl flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="p-4 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 text-cyan-300">
            <UploadCloud className="w-10 h-10 animate-bounce" />
          </div>
          <p className="text-sm font-bold text-cyan-200">Drop Files or Videos for Annie & Anatony</p>
          <p className="text-[11px] text-slate-400">Videos (.mp4, .webm, .mov, .mkv), Images, Docs, Code & Audio</p>
        </div>
      )}
      {/* Top Header Bar */}
      <div
        className={`w-full px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between drag-region ${
          stageMode === 'dual'
            ? 'bg-gradient-to-r from-pink-950/70 via-slate-950 to-red-950/70'
            : isUltron
            ? 'bg-gradient-to-r from-slate-950 via-red-950/70 to-slate-950'
            : 'bg-gradient-to-r from-indigo-950/80 via-purple-950/80 to-pink-950/80'
        }`}
      >
        <div className="flex items-center gap-2">
          <div
            className={`w-2.5 h-2.5 rounded-full animate-pulse shadow-lg ${
              isUltron ? 'bg-red-500 shadow-red-500/50' : 'bg-pink-500 shadow-pink-500/50'
            }`}
          />
          <span
            className={`font-bold text-xs tracking-wide bg-clip-text text-transparent ${
              stageMode === 'dual'
                ? 'bg-gradient-to-r from-pink-400 via-purple-300 to-red-400'
                : isUltron
                ? 'bg-gradient-to-r from-red-400 via-rose-300 to-cyan-300'
                : 'bg-gradient-to-r from-pink-400 via-purple-300 to-cyan-300'
            }`}
          >
            {stageMode === 'dual'
              ? 'ANNIE × ANATONY // DUAL STAGE'
              : isUltron
              ? 'ANATONY // SOVEREIGN CORE'
              : 'ANNIE // ANIME ASSISTANT'}
          </span>
        </div>

        {/* Live CPU / RAM / RTX GPU Telemetry Pill */}
        {(telemetry || stats) && (
          <div className="no-drag hidden sm:flex items-center gap-2.5 px-2.5 py-1 rounded-full bg-black/50 border border-white/10 text-[10px] text-slate-300 font-mono">
            <span className="flex items-center gap-1 text-cyan-400">
              <Cpu className="w-3 h-3" />{' '}
              {telemetry ? `CPU ${telemetry.cpu.toFixed(0)}%` : `${stats?.cpus} Cores`}
            </span>
            <span className="flex items-center gap-1 text-purple-400">
              <Activity className="w-3 h-3" />{' '}
              {telemetry ? `RAM ${telemetry.ramPercent.toFixed(0)}%` : `${formatMem(stats?.freeMem)} Free`}
            </span>
            {telemetry && telemetry.gpuLoad >= 0 && (
              <span className="flex items-center gap-1 text-emerald-400">
                GPU {telemetry.gpuLoad.toFixed(0)}%
              </span>
            )}
          </div>
        )}

        {/* Window Controls */}
        <div className="no-drag flex items-center gap-1">
          <button
            onClick={toggleWakeWordOnly}
            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
              wakeWordOnly
                ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                : 'bg-amber-500/20 border-amber-400/45 text-amber-200'
            }`}
            title={
              wakeWordOnly
                ? 'Wake-Word Guard ON: Only responds when you say "Annie" or "Anatony" (ignores friends chatting)'
                : 'Open Mic ON: Responds to all speech without needing to say Annie or Anatony'
            }
          >
            {wakeWordOnly ? 'Wake: ON' : 'Open Mic'}
          </button>
          <button
            onClick={cycleLanguage}
            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
              langMode === 'hi'
                ? 'bg-orange-500/25 border-orange-400/50 text-orange-200'
                : langMode === 'en'
                ? 'bg-slate-800 border-white/10 text-slate-300'
                : 'bg-cyan-500/15 border-cyan-400/30 text-cyan-200'
            }`}
            title="Switch Language: Auto (EN+हिंदी) / हिंदी (Hindi) / English"
          >
            {langMode === 'hi' ? 'हिं' : langMode === 'en' ? 'EN' : 'A/हिं'}
          </button>
          {undoHistory.length > 0 && (
            <button
              onClick={() => ultronClient.undoLast()}
              className="p-1.5 rounded-lg hover:bg-amber-500/20 text-amber-400 hover:text-amber-200 transition-colors"
              title={`Undo: ${undoHistory[0]}`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {/* 3-Way Stage Switcher: Annie | Dual | Anatony */}
          <div
            className="flex items-center bg-slate-900/90 border border-white/10 rounded-lg p-0.5 text-[10px] font-bold"
            title="Switch between Annie only, Dual Stage (Annie & Anatony), or Anatony only"
          >
            <button
              onClick={() => {
                onStageModeChange('annie')
                onSelectSpeaker('annie')
              }}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                stageMode === 'annie'
                  ? 'bg-pink-500/80 text-white shadow-sm shadow-pink-500/30'
                  : 'text-slate-400 hover:text-pink-200'
              }`}
            >
              Annie
            </button>
            <button
              onClick={() => onStageModeChange('dual')}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                stageMode === 'dual'
                  ? 'bg-gradient-to-r from-pink-500/80 to-red-600/80 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Dual
            </button>
            <button
              onClick={() => {
                onStageModeChange('ultron')
                onSelectSpeaker('ultron')
              }}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                stageMode === 'ultron'
                  ? 'bg-red-600/80 text-white shadow-sm shadow-red-500/30'
                  : 'text-slate-400 hover:text-red-200'
              }`}
            >
              Anatony
            </button>
          </div>
          <button
            onClick={() => setShowUltronCenter(true)}
            className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-400 hover:text-red-200 transition-colors"
            title="Open Anatony Sovereign Command Center (55+ Tools, Cerebro, Chronos, Minority)"
          >
            <Shield className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowThemeModal(true)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-amber-300 transition-colors"
            title="Customize Cyber Theme & Accessories"
          >
            <Palette className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowPhoneModal(true)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-cyan-300 transition-colors"
            title="Connect Mobile Phone Companion"
          >
            <Smartphone className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-purple-300 transition-colors"
            title="Configure AI & View Learned Memories"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            onClick={onCollapse}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-pink-300 transition-colors"
            title="Minimize to Floating Chibi Widget"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => window.annieAPI?.closeWindow()}
            className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors"
            title="Hide to System Tray"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Non-Forgeable Confirmation Gate Banner (core/confirm.py) */}
      {confirmRequest && (
        <div className="no-drag px-4 py-2.5 bg-red-950/90 border-b border-red-500/60 flex items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
            <div className="text-xs min-w-0">
              <div className="font-bold text-red-200 truncate">{confirmRequest.title}</div>
              <div className="text-[10px] text-red-300/80 truncate">{confirmRequest.detail}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => ultronClient.confirmAction(true)}
              className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-[11px]"
            >
              CONFIRM
            </button>
            <button
              onClick={() => ultronClient.confirmAction(false)}
              className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      {/* Main Content: Dual Stage (Annie + Ultron) OR Single Character View */}
      <div className="relative h-[250px] shrink-0 flex flex-col items-center justify-center p-2 overflow-hidden bg-gradient-to-b from-transparent via-purple-950/10 to-slate-950/60">
        {stageMode === 'dual' ? (
          <div className="no-drag w-full h-full max-h-[240px] grid grid-cols-2 gap-3 px-2 pb-7 items-stretch">
            {/* Annie Stage Card */}
            <div
              onClick={() => onSelectSpeaker('annie')}
              className={`relative rounded-2xl border flex flex-col items-center justify-center overflow-hidden cursor-pointer transition-all duration-300 ${
                activeSpeaker === 'annie' || annieState === 'speaking' || annieState === 'thinking'
                  ? 'border-pink-500/70 bg-pink-950/20 shadow-[0_0_24px_rgba(236,72,153,0.28)]'
                  : 'border-white/10 bg-slate-900/40 hover:border-pink-500/35'
              }`}
            >
              <div className="absolute top-2 left-2.5 flex items-center gap-1.5 z-10">
                <span className="text-[10px] font-bold tracking-wider uppercase text-pink-300">Annie</span>
                {(annieState === 'speaking' || annieState === 'thinking' || annieState === 'listening') && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                      annieState === 'speaking'
                        ? 'bg-pink-500 text-white animate-pulse'
                        : annieState === 'thinking'
                        ? 'bg-purple-500/80 text-white animate-pulse'
                        : 'bg-emerald-500/80 text-white'
                    }`}
                  >
                    {annieState}
                  </span>
                )}
              </div>
              {activeSpeaker === 'annie' && (
                <span className="absolute top-2 right-2.5 text-[9px] font-mono text-pink-300/80">ACTIVE</span>
              )}
              <div className="w-full h-full flex items-center justify-center pt-4">
                <AnimeAvatar
                  state={annieState}
                  mode="full"
                  size={195}
                  theme={themeConfig?.theme}
                  accessory={themeConfig?.accessory}
                  outfit={themeConfig?.outfit}
                />
              </div>
            </div>

            {/* Ultron Stage Card */}
            <div
              onClick={() => onSelectSpeaker('ultron')}
              className={`relative rounded-2xl border flex flex-col items-center justify-center overflow-hidden cursor-pointer transition-all duration-300 ${
                activeSpeaker === 'ultron' || ultronState === 'speaking' || ultronState === 'thinking'
                  ? 'border-red-500/70 bg-red-950/25 shadow-[0_0_24px_rgba(239,68,68,0.28)]'
                  : 'border-white/10 bg-slate-900/40 hover:border-red-500/35'
              }`}
            >
              <div className="absolute top-2 left-2.5 flex items-center gap-1.5 z-10">
                <span className="text-[10px] font-bold tracking-wider uppercase text-red-400">Anatony</span>
                {(ultronState === 'speaking' || ultronState === 'thinking' || ultronState === 'listening') && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                      ultronState === 'speaking'
                        ? 'bg-red-600 text-white animate-pulse'
                        : ultronState === 'thinking'
                        ? 'bg-amber-500/80 text-white animate-pulse'
                        : 'bg-cyan-500/80 text-white'
                    }`}
                  >
                    {ultronState}
                  </span>
                )}
              </div>
              {activeSpeaker === 'ultron' && (
                <span className="absolute top-2 right-2.5 text-[9px] font-mono text-red-300/80">ACTIVE</span>
              )}
              <div className="w-full h-full flex items-center justify-center pt-4">
                <HolographicHUD
                  state={ultronState}
                  activeTask={activeTask}
                  audioLevel={audioLevel}
                  compact={true}
                />
              </div>
            </div>
          </div>
        ) : stageMode === 'ultron' || (activeTask && activeTask.category !== 'IDLE') ? (
          <div className="w-full h-full max-h-[340px] flex items-center justify-center">
            <HolographicHUD state={ultronState} activeTask={activeTask} audioLevel={audioLevel} />
          </div>
        ) : (
          <div className="w-full h-full max-h-[340px] flex items-center justify-center">
            <AnimeAvatar
              state={annieState}
              mode="full"
              theme={themeConfig?.theme}
              accessory={themeConfig?.accessory}
              outfit={themeConfig?.outfit}
            />
          </div>
        )}

        {/* Live Listening / Thinking / Speaking Banner */}
        {(activeState === 'listening' || activeState === 'thinking' || activeState === 'speaking') && speechText && (
          <div
            className={`no-drag absolute top-2 right-3 max-w-[260px] px-2.5 py-1 rounded-full bg-slate-900/90 border text-[10px] truncate shadow-lg backdrop-blur-md z-20 ${
              activeSpeaker === 'ultron'
                ? 'border-red-500/45 text-red-200'
                : 'border-pink-500/40 text-pink-200'
            }`}
          >
            {stripFormattingForPreview(speechText)}
          </div>
        )}

        {/* Quick Status + State Tester Bar */}
        <div className="no-drag absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-900/90 border border-white/15 shadow-xl backdrop-blur-md z-20">
          <span
            className={`text-[10px] font-mono mr-1 font-bold ${
              activeSpeaker === 'ultron' ? 'text-red-400' : 'text-pink-400'
            }`}
          >
            {activeSpeaker === 'ultron' ? 'ANATONY:' : 'ANNIE:'}
          </span>
          {(['idle', 'listening', 'thinking', 'speaking', 'working', 'happy', 'surprised', 'cheeky'] as MascotState[]).map((s) => (
            <button
              key={s}
              onClick={() => setState(s)}
              className={`px-2 py-0.5 rounded-full text-[10px] font-medium capitalize transition-all ${
                activeState === s
                  ? activeSpeaker === 'ultron'
                    ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-md shadow-red-500/30 scale-105'
                    : 'bg-gradient-to-r from-pink-500 to-purple-500 text-white shadow-md shadow-pink-500/30 scale-105'
                  : 'text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Section: Conversational Chat & Task Log */}
      <div className="no-drag flex-1 min-h-[260px] flex flex-col border-t border-white/10 bg-slate-950/85">
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 font-sans text-xs">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-2">
              <Sparkles className="w-6 h-6 text-pink-500/40 animate-pulse" />
              <p>Ask Annie or Anatony to automate your PC, audit networks, or deploy drone swarms.</p>
            </div>
          ) : (
            messages.map((msg) => {
              const msgIsUltron =
                msg.sender === 'annie' && (msg.speaker === 'ultron' || (!msg.speaker && isUltron))
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] px-3.5 py-2 rounded-2xl ${
                      msg.sender === 'user'
                        ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-br-none shadow-md'
                        : msg.sender === 'system'
                        ? 'bg-slate-900 border border-cyan-500/30 text-cyan-300 font-mono text-[11px] w-full rounded-lg'
                        : msgIsUltron
                        ? 'bg-slate-900/95 border border-red-500/45 text-slate-100 rounded-bl-none shadow-md shadow-red-500/10'
                        : 'bg-slate-900/90 border border-pink-500/35 text-pink-100 rounded-bl-none shadow-md shadow-pink-500/10'
                    }`}
                  >
                    {msg.sender === 'system' && (
                      <div className="flex items-center gap-1.5 text-cyan-400 font-bold mb-1 border-b border-cyan-500/20 pb-1">
                        <Terminal className="w-3.5 h-3.5" /> System Action Execution
                      </div>
                    )}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-2 space-y-1.5">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="rounded-xl overflow-hidden border border-white/15 bg-black/40 p-1.5 space-y-1"
                          >
                            {att.kind === 'video' && att.previewUrl && (
                              <video
                                src={att.previewUrl}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full max-h-[170px] rounded-lg bg-black"
                              />
                            )}
                            {att.kind === 'image' && att.previewUrl && (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="w-full max-h-[170px] object-cover rounded-lg"
                              />
                            )}
                            {att.kind === 'audio' && att.previewUrl && (
                              <audio src={att.previewUrl} controls className="w-full h-8" />
                            )}
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-200 px-1">
                              {att.kind === 'video' ? (
                                <Film className="w-3 h-3 text-cyan-300 shrink-0" />
                              ) : att.kind === 'image' ? (
                                <ImageIcon className="w-3 h-3 text-pink-300 shrink-0" />
                              ) : att.kind === 'audio' ? (
                                <Music className="w-3 h-3 text-amber-300 shrink-0" />
                              ) : (
                                <FileText className="w-3 h-3 text-purple-300 shrink-0" />
                              )}
                              <span className="truncate font-medium">{att.name}</span>
                              <span className="text-slate-400 shrink-0">
                                ({formatBytes(att.size)}
                                {att.durationSec ? ` • ${Math.round(att.durationSec)}s` : ''})
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {msg.sender === 'system' ? (
                      <div className="select-text whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                    ) : (
                      <FormattedMessage
                        text={msg.text}
                        accent={msg.sender === 'user' ? 'user' : msgIsUltron ? 'ultron' : 'annie'}
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-1 px-1">
                    <span
                      className={`text-[9px] ${
                        msg.sender === 'annie'
                          ? msgIsUltron
                            ? 'text-red-400 font-semibold'
                            : 'text-pink-400 font-semibold'
                          : 'text-slate-500'
                      }`}
                    >
                      {msg.sender === 'user'
                        ? 'Boss'
                        : msg.sender === 'system'
                        ? 'System Log'
                        : msgIsUltron
                        ? 'Anatony'
                        : 'Annie'}{' '}
                      • {msg.timestamp}
                    </span>
                    {(msg.sender === 'annie' || msg.sender === 'system') && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(msg.text)
                          if (ok) {
                            setCopiedMsgId(msg.id)
                            setTimeout(() => setCopiedMsgId(null), 1500)
                          }
                        }}
                        className="no-drag text-[10px] text-slate-400 hover:text-cyan-300 flex items-center gap-1 transition-colors cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/5"
                        title="Copy answer"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Staged Attachments Preview Tray */}
        {(pendingAttachments.length > 0 || isProcessingUpload) && (
          <div className="px-3 py-1.5 bg-slate-900/80 border-t border-white/10 flex items-center gap-2 overflow-x-auto">
            {isProcessingUpload && (
              <span className="text-[10px] text-cyan-300 font-mono animate-pulse shrink-0">
                Processing media...
              </span>
            )}
            {pendingAttachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-xl bg-slate-800/90 border border-white/15 text-[10px] text-slate-200 shrink-0 max-w-[190px]"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img src={att.previewUrl} alt={att.name} className="w-6 h-6 rounded object-cover shrink-0" />
                ) : att.kind === 'video' ? (
                  <Film className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                ) : att.kind === 'audio' ? (
                  <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="truncate font-medium">{att.name}</div>
                  <div className="text-[9px] text-slate-400">{formatBytes(att.size)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => removePendingAttachment(att.id)}
                  className="p-0.5 rounded-md hover:bg-rose-500/25 text-slate-400 hover:text-rose-300 transition-colors"
                  title="Remove attachment"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Hidden Native File & Video Pickers */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="*/*"
          className="hidden"
          onChange={(e) => {
            handleFilesAdded(e.target.files)
            e.target.value = ''
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          multiple
          accept="video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v"
          className="hidden"
          onChange={(e) => {
            handleFilesAdded(e.target.files)
            e.target.value = ''
          }}
        />

        {/* Input Controls */}
        <form onSubmit={handleSend} className="p-3 bg-slate-900/50 border-t border-white/10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMic}
            className={`p-2.5 rounded-xl transition-all flex items-center justify-center ${
              activeState === 'listening'
                ? 'bg-pink-600 text-white shadow-lg shadow-pink-500/40 animate-pulse'
                : 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700'
            }`}
            title="Voice Speech Recognition"
          >
            {activeState === 'listening' ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          </button>

          {isAnySpeaking && (
            <button
              type="button"
              onClick={() => (onStopSpeaking ? onStopSpeaking() : voiceEngine.stopSpeaking(true))}
              className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-[11px] flex items-center gap-1 shadow-lg shadow-rose-500/30 animate-pulse transition-all shrink-0"
              title="Stop Speaking (or say 'stop')"
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-pink-300 hover:bg-slate-700 transition-all flex items-center justify-center"
            title="Upload Files (Documents, Code, Images, PDF, Audio)"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-cyan-300 hover:bg-slate-700 transition-all flex items-center justify-center"
            title="Upload Video (.mp4, .webm, .mov, .mkv)"
          >
            <Film className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onPaste={handlePaste}
            placeholder={
              pendingAttachments.length > 0
                ? 'Ask Annie or Anatony about your uploaded file/video...'
                : langMode === 'hi'
                ? "एनी / अनाटोनी को हिंदी में आदेश दें या फ़ाइल/वीडियो अपलोड करें..."
                : "Command Annie / Anatony or drop files & videos here..."
            }
            className="flex-1 bg-slate-950/80 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pink-500/50 transition-colors font-sans"
          />

          <button
            type="submit"
            disabled={!inputVal.trim() && pendingAttachments.length === 0}
            className={`px-4 py-2.5 rounded-xl text-white font-medium text-xs flex items-center gap-1.5 shadow-lg hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all ${
              isUltron
                ? 'bg-gradient-to-r from-red-600 to-rose-600 shadow-red-500/25'
                : 'bg-gradient-to-r from-pink-500 to-purple-600 shadow-pink-500/25'
            }`}
          >
            Send <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      {/* Modals */}
      {showSettings && (
        <SettingsModal
          onClose={() => {
            setLangMode(agentCore.getConfig().language || 'auto')
            setShowSettings(false)
          }}
        />
      )}
      {showPhoneModal && <PhoneModal onClose={() => setShowPhoneModal(false)} />}
      {showThemeModal && (
        <ThemeModal
          config={themeConfig || { theme: 'pink', accessory: 'none' }}
          onChange={onUpdateTheme}
          onClose={() => setShowThemeModal(false)}
        />
      )}
      {showUltronCenter && (
        <UltronCommandCenter
          onClose={() => setShowUltronCenter(false)}
          onSendMessage={onSendMessage}
          telemetry={telemetry}
        />
      )}

      {/* Swarm / Content Dossier Modal (show_content from Ultron actions) */}
      {dossier && (
        <div className="no-drag absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col p-5 animate-fade-in">
          <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
            <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
              <FileText className="w-4 h-4" /> {dossier.title}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(dossier.content)
                  if (ok) {
                    setCopiedMsgId('__dossier__')
                    setTimeout(() => setCopiedMsgId(null), 1500)
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1 cursor-pointer"
              >
                {copiedMsgId === '__dossier__' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              <button onClick={onDismissDossier} className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="select-text flex-1 overflow-y-auto font-mono text-xs text-slate-200 whitespace-pre-wrap bg-black/50 p-3.5 rounded-2xl border border-white/10">
            {dossier.content}
          </div>
        </div>
      )}
    </div>
  )
}
