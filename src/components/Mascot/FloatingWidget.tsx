import React, { useState, useRef } from 'react'
import { AnimeAvatar } from './AnimeAvatar'
import type { MascotState, SpeakerId, UploadedAttachment } from '../../types'
import { processUploadedFiles } from '../../utils/attachments'
import type { GlowTheme, AccessoryType, OutfitType } from './ThemeModal'
import type { UltronActiveTask } from '../../services/ultron/ultronClient'
import { voiceEngine } from '../../services/voice/voiceEngine'
import { Mic, MicOff, Maximize2, Send, Sparkles, Paperclip, Film, FileText, X, VolumeX } from 'lucide-react'
import { stripFormattingForPreview } from './FormattedMessage'

import { HolographicHUD } from '../Ultron/HolographicHUD'

interface FloatingWidgetProps {
  state: MascotState
  setState: (state: MascotState) => void
  activeSpeaker: SpeakerId
  onSelectSpeaker: (speaker: SpeakerId) => void
  activeTask: UltronActiveTask
  audioLevel?: number
  onExpand: () => void
  onSendMessage: (text: string, attachments?: UploadedAttachment[]) => void
  onStopSpeaking?: () => void
  speechText: string
  theme?: GlowTheme
  accessory?: AccessoryType
  outfit?: OutfitType
}

const parseMediaTags = (text: string) => {
  const regex = /\[(image|video):\s*(.+?)\]/gi
  const parts = []
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const plain = stripFormattingForPreview(text.slice(lastIndex, match.index))
      if (plain) parts.push(<span key={`text-${lastIndex}`}>{plain}</span>)
    }

    const type = match[1].toLowerCase()
    const url = match[2]

    if (type === 'image') {
      parts.push(
        <div key={`img-${match.index}`} className="my-1 rounded-xl overflow-hidden border border-white/10 shadow-lg bg-black/50">
          <img src={url} alt="Generated Media" className="w-full h-auto object-cover max-h-[120px]" />
        </div>
      )
    } else if (type === 'video') {
      parts.push(
        <div key={`vid-${match.index}`} className="my-1 rounded-xl overflow-hidden border border-white/10 shadow-lg bg-black">
          <video src={url} autoPlay loop muted playsInline controls className="w-full h-auto object-cover max-h-[120px]" />
        </div>
      )
    }

    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    const plain = stripFormattingForPreview(text.slice(lastIndex))
    if (plain) parts.push(<span key={`text-${lastIndex}`}>{plain}</span>)
  }

  return parts.length > 0 ? parts : text
}

export const FloatingWidget: React.FC<FloatingWidgetProps> = ({
  state,
  setState,
  activeSpeaker,
  onSelectSpeaker,
  activeTask,
  audioLevel,
  onExpand,
  onSendMessage,
  onStopSpeaking,
  speechText,
  theme = 'pink',
  accessory = 'none',
  outfit = 'photo-leather',
}) => {
  const [inputVal, setInputVal] = useState('')
  const [isHovered, setIsHovered] = useState(false)
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const videoInputRef = useRef<HTMLInputElement>(null)

  const handleFilesAdded = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    const processed = await processUploadedFiles(files)
    if (processed.length > 0) {
      setPendingAttachments((prev) => [...prev, ...processed])
    }
  }

  const removeAttachment = (id: string) => {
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

  const toggleMic = () => {
    // Pass `true` to enable Continuous Listening mode (Wake Word / Barge-In support)
    const started = voiceEngine.toggleListening(true)
    if (started) {
      setState('listening')
    } else {
      setState('idle')
    }
  }

  return (
    <div 
      className={`w-full h-full flex flex-col items-center justify-end p-2 select-none drag-region rounded-2xl transition-colors ${
        isDragging ? 'bg-cyan-950/40 ring-2 ring-cyan-400/60' : ''
      }`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setIsDragging(false)
        handleFilesAdded(e.dataTransfer?.files)
      }}
    >
      {/* Dual Character Quick Switcher Pill */}
      <div className="no-drag mb-1 flex items-center gap-1 p-0.5 rounded-full bg-slate-900/90 border border-white/10 shadow-md text-[10px] font-semibold">
        <button
          onClick={() => onSelectSpeaker('annie')}
          className={`px-2.5 py-0.5 rounded-full transition-all cursor-pointer ${
            activeSpeaker === 'annie'
              ? 'bg-pink-500/80 text-white shadow-sm shadow-pink-500/40'
              : 'text-slate-400 hover:text-pink-200'
          }`}
        >
          Annie
        </button>
        <button
          onClick={() => onSelectSpeaker('ultron')}
          className={`px-2.5 py-0.5 rounded-full transition-all cursor-pointer ${
            activeSpeaker === 'ultron'
              ? 'bg-red-600/80 text-white shadow-sm shadow-red-500/40'
              : 'text-slate-400 hover:text-red-200'
          }`}
        >
          Anatony
        </button>
      </div>

      {/* Speech Bubble / Status */}
      <div
        className={`no-drag mb-1 px-3 py-1.5 rounded-2xl bg-slate-900/80 backdrop-blur-md border text-xs shadow-lg max-w-[220px] text-center animate-bounce-subtle transition-all duration-300 ${
          activeSpeaker === 'ultron'
            ? 'border-red-500/40 text-red-200 shadow-red-500/10'
            : 'border-pink-500/30 text-pink-200 shadow-pink-500/10'
        }`}
      >
        <span className="flex flex-col items-center gap-1.5 justify-center font-medium">
          <span className="flex items-center gap-1.5">
            <Sparkles
              className={`w-3 h-3 animate-spin ${activeSpeaker === 'ultron' ? 'text-red-400' : 'text-pink-400'}`}
              style={{ animationDuration: '4s' }}
            />
            {speechText
              ? parseMediaTags(speechText)
              : activeSpeaker === 'ultron'
                ? 'Anatony online. Command me.'
                : 'Hey master! Ready for work!'}
          </span>
        </span>
      </div>

      {/* Active Mascot Avatar (Draggable Area) */}
      <div className="relative cursor-grab active:cursor-grabbing hover:scale-105 transition-transform duration-300">
        {activeSpeaker === 'ultron' ? (
          <div className="w-[170px] h-[170px] flex items-center justify-center">
            <HolographicHUD
              state={state}
              activeTask={activeTask}
              audioLevel={audioLevel}
              compact={true}
            />
          </div>
        ) : (
          <AnimeAvatar state={state} mode="chibi" size={170} theme={theme} accessory={accessory} outfit={outfit} />
        )}
      </div>

      {/* Staged Compact File / Video Chips */}
      {pendingAttachments.length > 0 && (
        <div className="no-drag w-full max-w-[270px] mt-1 flex flex-wrap items-center justify-center gap-1">
          {pendingAttachments.map((att) => (
            <span
              key={att.id}
              className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/95 border border-cyan-400/40 text-[10px] text-slate-200 max-w-[130px]"
            >
              {att.kind === 'video' ? (
                <Film className="w-2.5 h-2.5 text-cyan-300 shrink-0" />
              ) : (
                <FileText className="w-2.5 h-2.5 text-pink-300 shrink-0" />
              )}
              <span className="truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                className="text-slate-400 hover:text-rose-300"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Hidden File & Video Pickers */}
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

      {/* Interactive Control Pill (Appears clearly on hover or always visible at bottom) */}
      <div className={`no-drag w-full max-w-[275px] mt-1 p-1 rounded-full bg-slate-950/90 backdrop-blur-md border border-indigo-500/30 shadow-xl flex items-center justify-between gap-0.5 transition-all duration-300 ${isHovered || state !== 'idle' || pendingAttachments.length > 0 ? 'opacity-100 translate-y-0' : 'opacity-85 translate-y-1'}`}>
        
        {/* Voice Mic Toggle */}
        <button
          type="button"
          onClick={toggleMic}
          className={`p-1.5 rounded-full transition-colors ${
            state === 'listening' 
              ? 'bg-pink-600 text-white animate-pulse' 
              : 'hover:bg-slate-800 text-slate-300'
          }`}
          title="Toggle Voice Command"
        >
          {state === 'listening' ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
        </button>

        {(state === 'speaking' || voiceEngine.isSpeaking()) && (
          <button
            type="button"
            onClick={() => (onStopSpeaking ? onStopSpeaking() : voiceEngine.stopSpeaking(true))}
            className="p-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white animate-pulse transition-colors"
            title="Stop Speaking (or say 'stop')"
          >
            <VolumeX className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Quick File Upload */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-1.5 rounded-full hover:bg-slate-800 text-slate-300 hover:text-pink-300 transition-colors"
          title="Upload File / Image / Doc"
        >
          <Paperclip className="w-3.5 h-3.5" />
        </button>

        {/* Quick Video Upload */}
        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          className="p-1.5 rounded-full hover:bg-slate-800 text-slate-300 hover:text-cyan-300 transition-colors"
          title="Upload Video"
        >
          <Film className="w-3.5 h-3.5" />
        </button>

        {/* Quick Task Input Form */}
        <form onSubmit={handleSend} className="flex-1 flex items-center min-w-0">
          <input
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onPaste={(e) => {
              if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
                e.preventDefault()
                handleFilesAdded(e.clipboardData.files)
              }
            }}
            placeholder={
              pendingAttachments.length > 0
                ? 'Ask about upload...'
                : activeSpeaker === 'ultron'
                ? 'Ask Anatony...'
                : 'Ask Annie...'
            }
            className="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none px-1.5 font-sans"
          />
          {(inputVal.trim() || pendingAttachments.length > 0) && (
            <button type="submit" className="text-pink-400 hover:text-pink-300 p-1">
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {/* Expand to Full-Body Mode */}
        <button
          type="button"
          onClick={onExpand}
          className="p-1.5 rounded-full hover:bg-pink-500/20 text-pink-400 hover:text-pink-300 transition-colors"
          title="Show Full Body & Chat"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
