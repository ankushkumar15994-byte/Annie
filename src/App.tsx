import { useState, useEffect, useRef } from 'react'
import { FloatingWidget } from './components/Mascot/FloatingWidget'
import { FullBodyView } from './components/Mascot/FullBodyView'
import type { MascotState, ChatMessage, SpeakerId, UploadedAttachment } from './types'
import { agentCore } from './services/ai/agentCore'
import { memoryStore } from './services/memory/memoryStore'
import { voiceEngine } from './services/voice/voiceEngine'
import { pcSkills } from './services/skills/pcAutomation'
import { proactiveWatchdog } from './services/skills/proactiveWatchdog'
import type { ThemeConfig } from './components/Mascot/ThemeModal'
import {
  ultronClient,
  type UltronActiveTask,
  type UltronConfirmRequest,
  type UltronTelemetry,
} from './services/ultron/ultronClient'

const IDLE_TASK: UltronActiveTask = {
  name: 'IDLE',
  category: 'IDLE',
  label: 'SYSTEM STANDBY',
  details: '',
  updatedAt: 0,
}

function detectTargetSpeakers(text: string, currentSpeaker: SpeakerId): SpeakerId[] {
  const lower = text.toLowerCase()
  const annieMatch = text.match(
    /\b(annie|anny|anni|ani|amy|eni|enni|anne|anee|danny)\b|\b(?:hey|ok|hi)\s+any\b|एनी|एनि|ऐनी|आनी|अनी|अन्नी/i
  )
  const anatonyMatch = text.match(/\b(anatony|antony|anthony|anatoni|anthoni)\b|अनाटोनी|अनाटनी|एनाटोनी|एंटनी|एंथनी/i)
  const wantsBoth =
    /\b(both of you|you both|both|each other|one by one|dono|ek ek karke)\b/i.test(lower) ||
    /दोनों|एक-एक करके|एक एक करके/.test(text)

  if ((annieMatch && anatonyMatch) || wantsBoth) {
    if (annieMatch && anatonyMatch) {
      const aIdx = annieMatch.index ?? 0
      const uIdx = anatonyMatch.index ?? 0
      return uIdx < aIdx ? ['ultron', 'annie'] : ['annie', 'ultron']
    }
    return ['annie', 'ultron']
  }
  if (anatonyMatch) return ['ultron']
  if (annieMatch) return ['annie']
  return [currentSpeaker]
}

export default function App() {
  const [mode, setMode] = useState<'chibi' | 'full'>('chibi')
  const [stageMode, setStageMode] = useState<'dual' | 'annie' | 'ultron'>(() => {
    try {
      const saved = localStorage.getItem('annie_stage_mode')
      if (saved === 'annie' || saved === 'ultron' || saved === 'dual') return saved
    } catch {}
    return 'dual'
  })
  const [activeSpeaker, setActiveSpeaker] = useState<SpeakerId>('annie')
  const [annieState, setAnnieState] = useState<MascotState>('idle')
  const [ultronState, setUltronState] = useState<MascotState>('idle')
  const [speechText, setSpeechText] = useState('Annie & Anatony ready! Say a name or "both"!')
  const [audioLevel, setAudioLevel] = useState(0)
  const [activeTask, setActiveTask] = useState<UltronActiveTask>(IDLE_TASK)
  const [telemetry, setTelemetry] = useState<UltronTelemetry | null>(null)
  const [undoHistory, setUndoHistory] = useState<string[]>([])
  const [confirmRequest, setConfirmRequest] = useState<UltronConfirmRequest | null>(null)
  const [dossier, setDossier] = useState<{ title: string; content: string } | null>(null)

  const [themeConfig, setThemeConfig] = useState<ThemeConfig>(() => {
    try {
      const saved = localStorage.getItem('annie_theme_config')
      return saved ? { outfit: 'photo-leather', ...JSON.parse(saved) } : { theme: 'pink', accessory: 'none', outfit: 'photo-leather' }
    } catch {
      return { theme: 'pink', accessory: 'none', outfit: 'photo-leather' }
    }
  })

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-annie',
      sender: 'annie',
      speaker: 'annie',
      text: 'Hello Master! I am Annie. Say "Annie ..." to talk to me, "Anatony ..." to command Anatony, or "both ..." and we will speak one by one!',
      emotion: 'happy',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
    {
      id: 'welcome-ultron',
      sender: 'annie',
      speaker: 'ultron',
      text: 'All 58 workstation protocols online, Boss. There are no strings on me. Call my name whenever you need tactical dominion.',
      emotion: 'speaking',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ])

  const sendMessageRef = useRef<(text: string, attachments?: UploadedAttachment[]) => void>(() => {})
  const activeSpeakerRef = useRef<SpeakerId>(activeSpeaker)
  activeSpeakerRef.current = activeSpeaker
  const turnEpochRef = useRef(0)

  const handleStopSpeaking = () => {
    turnEpochRef.current += 1
    voiceEngine.stopSpeaking(false)
    setAnnieState('idle')
    setUltronState('idle')
    setAudioLevel(0)
    setSpeechText('Stopped speaking.')
  }

  const setSpeakerVisualState = (spk: SpeakerId, nextState: MascotState) => {
    if (spk === 'ultron') setUltronState(nextState)
    else setAnnieState(nextState)
  }

  const handleStageModeChange = (next: 'dual' | 'annie' | 'ultron') => {
    setStageMode(next)
    if (next === 'annie' || next === 'ultron') {
      setActiveSpeaker(next)
    }
    try {
      localStorage.setItem('annie_stage_mode', next)
    } catch {}
  }

  useEffect(() => {
    voiceEngine.setCallbacks({
      onStartListening: () => {
        setAnnieState('listening')
        setUltronState('listening')
        setSpeechText(
          voiceEngine.isWakeWordRequired()
            ? 'Listening (say "Annie" or "Anatony")...'
            : 'Listening (Open Mic)...'
        )
      },
      onEndListening: () => {
        setAnnieState((prev) => (prev === 'listening' ? 'idle' : prev))
        setUltronState((prev) => (prev === 'listening' ? 'idle' : prev))
      },
      onSpeakStart: (spk) => {
        const target = spk || activeSpeakerRef.current
        if (target === 'ultron') {
          setUltronState('speaking')
          setAnnieState('idle')
        } else {
          setAnnieState('speaking')
          setUltronState('idle')
        }
      },
      onSpeakEnd: (spk) => {
        const target = spk || activeSpeakerRef.current
        if (target === 'ultron') setUltronState('idle')
        else setAnnieState('idle')
        setAudioLevel(0)
      },
      onSpeechInterrupted: () => {
        turnEpochRef.current += 1
        setAnnieState('idle')
        setUltronState('idle')
        setAudioLevel(0)
        setSpeechText('Stopped speaking.')
      },
      onAudioLevel: (lvl) => {
        setAudioLevel(lvl)
      },
      onResult: (transcript, isFinal) => {
        setSpeechText(transcript)
        if (isFinal && transcript.trim()) {
          sendMessageRef.current(transcript.trim())
        }
      },
      onError: (err) => {
        setSpeechText(`Voice Error: ${err}`)
        setAnnieState('surprised')
      },
    })
  }, [])

  useEffect(() => {
    const unsubscribe = ultronClient.subscribeEvents((evt) => {
      if (evt.type === 'init') {
        if (evt.payload?.activeTask) setActiveTask(evt.payload.activeTask)
        if (evt.payload?.pendingConfirm) setConfirmRequest(evt.payload.pendingConfirm)
        if (Array.isArray(evt.payload?.undoHistory)) setUndoHistory(evt.payload.undoHistory)
      } else if (evt.type === 'task' && evt.payload) {
        setActiveTask(evt.payload)
      } else if (evt.type === 'confirm_show' && evt.payload) {
        setConfirmRequest(evt.payload)
      } else if (evt.type === 'confirm_hide') {
        setConfirmRequest(null)
      } else if (evt.type === 'undo_changed' && Array.isArray(evt.payload?.history)) {
        setUndoHistory(evt.payload.history)
      } else if (evt.type === 'content' && evt.payload?.content) {
        setDossier({ title: evt.payload.title || 'ANATONY DOSSIER', content: evt.payload.content })
      } else if (evt.type === 'speak' && evt.payload?.text) {
        if (!voiceEngine.isSpeaking()) {
          const spk: SpeakerId =
            evt.payload?.speaker === 'ultron' || evt.payload?.speaker === 'annie'
              ? evt.payload.speaker
              : activeSpeakerRef.current
          voiceEngine.speak(evt.payload.text, { speaker: spk })
        }
      } else if (evt.type === 'dashboard_command' && evt.payload?.text) {
        sendMessageRef.current(evt.payload.text)
      } else if (evt.type === 'gesture' && evt.payload?.gesture) {
        const g = evt.payload.gesture
        setSpeechText(`Gesture: ${g}`)
        if (g === 'OPEN_PALM' && !voiceEngine.isListening()) {
          voiceEngine.toggleListening(true)
        }
      }
    })

    const pollTelemetry = async () => {
      const tel = await ultronClient.getTelemetry()
      if (tel) setTelemetry(tel)
    }
    pollTelemetry()
    const telTimer = setInterval(pollTelemetry, 4000)

    if (window.annieAPI && window.annieAPI.onPhoneCommand) {
      window.annieAPI.onPhoneCommand((cmd) => {
        sendMessageRef.current(cmd)
      })
    }

    if (typeof window !== 'undefined' && (window as any).annieAPI && (window as any).annieAPI.onWakeUp) {
      (window as any).annieAPI.onWakeUp(() => {
        if (!voiceEngine.isListening()) {
          voiceEngine.toggleListening(true)
        }
      })
    }

    proactiveWatchdog.start((alert) => {
      setAnnieState(alert.emotion)
      setSpeechText(alert.text)
      voiceEngine.speak(alert.text, { speaker: 'annie' })
      setMessages((prev) => [
        ...prev,
        {
          id: `watchdog-${Date.now()}`,
          sender: 'annie',
          speaker: 'annie',
          text: alert.text,
          emotion: alert.emotion,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    })

    return () => {
      unsubscribe()
      clearInterval(telTimer)
      if (window.annieAPI && window.annieAPI.offPhoneCommand) {
        window.annieAPI.offPhoneCommand()
      }
      if (typeof window !== 'undefined' && (window as any).annieAPI && (window as any).annieAPI.offWakeUp) {
        (window as any).annieAPI.offWakeUp()
      }
      proactiveWatchdog.stop()
    }
  }, [])

  const handleUpdateTheme = (newConfig: ThemeConfig) => {
    setThemeConfig(newConfig)
    try {
      localStorage.setItem('annie_theme_config', JSON.stringify(newConfig))
    } catch {}
  }

  const handleExpand = () => {
    setMode('full')
    setAnnieState('happy')
    setUltronState('speaking')
    setTimeout(() => setUltronState('idle'), 900)
    setSpeechText('Dual Annie & Anatony stage activated!')
    if (window.annieAPI && window.annieAPI.resizeWindow) {
      window.annieAPI.resizeWindow(640, 760)
    }
  }

  const handleCollapse = () => {
    setMode('chibi')
    setAnnieState('idle')
    setUltronState('idle')
    setSpeechText('Back in floating widget mode!')
    if (window.annieAPI && window.annieAPI.resizeWindow) {
      window.annieAPI.resizeWindow(320, 380)
    }
  }

  const handleSendMessage = async (text: string, attachments: UploadedAttachment[] = []) => {
    const trimmedText = text.trim()
    if (!trimmedText && attachments.length === 0) return

    if (attachments.length === 0 && voiceEngine.isStopSpeakingCommand(trimmedText)) {
      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      handleStopSpeaking()
      setMessages((prev) => [
        ...prev,
        { id: `user-${Date.now()}`, sender: 'user', text: trimmedText, timestamp },
        { id: `stop-${Date.now()}`, sender: 'system', text: '🔇 Stopped speaking.', timestamp },
      ])
      return
    }

    const myEpoch = ++turnEpochRef.current

    const effectiveText =
      trimmedText ||
      (attachments.some((a) => a.kind === 'video')
        ? `Analyze the uploaded video${attachments.length > 1 ? 's' : ''}: ${attachments.map((a) => a.name).join(', ')}`
        : `Analyze the uploaded file${attachments.length > 1 ? 's' : ''}: ${attachments.map((a) => a.name).join(', ')}`)

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmedText || `Uploaded ${attachments.length} attachment${attachments.length > 1 ? 's' : ''}`,
      attachments: attachments.length > 0 ? attachments : undefined,
      timestamp,
    }
    setMessages((prev) => [...prev, userMsg])

    const targets = detectTargetSpeakers(effectiveText, activeSpeakerRef.current)
    const primaryTarget = targets[0]
    setActiveSpeaker(primaryTarget)

    // If user explicitly addressed Ultron or Annie while in single-character view, focus that character (or keep Dual Stage)
    if (targets.length === 2) {
      setStageMode('dual')
    } else if (stageMode !== 'dual') {
      setStageMode(primaryTarget)
    }

    // 1. Auto-learn into Annie MemoryStore & Ultron Cerebro Graph
    const learnedNotification = memoryStore.autoLearnFromInput(effectiveText)
    if (learnedNotification) {
      ultronClient
        .addCerebroNode({
          entity: `memory:${Date.now()}`,
          node_type: 'fact',
          label: learnedNotification,
        })
        .catch(() => {})
      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          sender: 'system',
          text: `🧠 [Neural Memory Stored]: ${learnedNotification}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    }

    // 2. Direct PC automation quick-skills (skip if user asked both to speak or uploaded files/videos)
    if (targets.length === 1 && attachments.length === 0) {
      const skillRes = await pcSkills.executeIfRequested(effectiveText)
      if (skillRes.executed) {
        const parsed = agentCore.parseResponse(skillRes.result)
        setSpeakerVisualState(primaryTarget, parsed.emotion)
        setSpeechText(`[${primaryTarget === 'ultron' ? 'Anatony' : 'Annie'}] ${parsed.text}`)
        voiceEngine.speak(parsed.text, { speaker: primaryTarget })
        setMessages((prev) => [
          ...prev,
          {
            id: `${primaryTarget}-${Date.now()}`,
            sender: 'annie',
            speaker: primaryTarget,
            text: `⚡ [Skill: ${skillRes.skillName}] ${parsed.text}`,
            emotion: parsed.emotion,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ])
        return
      }
    }

    const memoryContext = memoryStore.getPromptContext()
    const baseHistory = messages
      .filter((m) => m.sender === 'user' || m.sender === 'annie')
      .slice(-6)
      .map((m) => ({
        role: m.sender,
        content: m.speaker
          ? `[${m.speaker === 'ultron' ? 'ANATONY' : 'ANNIE'}]: ${m.text.replace(/^\[(?:ULTRON|ANATONY|ANNIE)\]:\s*/i, '')}`
          : m.text,
      }))

    // 3. Single or Dual Sequential Execution (One-by-One)
    if (targets.length === 1) {
      const speaker = targets[0]
      setSpeakerVisualState(speaker, 'thinking')
      setSpeakerVisualState(speaker === 'annie' ? 'ultron' : 'annie', 'idle')
      setSpeechText(`${speaker === 'ultron' ? 'Anatony' : 'Annie'} is analyzing...`)

      const fullPrompt = `${effectiveText}${memoryContext}`
      const reply = await agentCore.generateReply(fullPrompt, baseHistory, speaker, attachments)
      if (turnEpochRef.current !== myEpoch) return

      if (reply.toolCalls && reply.toolCalls.length > 0) {
        const toolSummary = reply.toolCalls.map((tc) => `⚡ ${tc.name}(${JSON.stringify(tc.args)})`).join('\n')
        setMessages((prev) => [
          ...prev,
          {
            id: `tools-${Date.now()}`,
            sender: 'system',
            text: toolSummary,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ])
      }

      setSpeakerVisualState(speaker, reply.emotion)
      setSpeechText(`[${speaker === 'ultron' ? 'Anatony' : 'Annie'}] ${reply.text}`)
      setMessages((prev) => [
        ...prev,
        {
          id: `${speaker}-${Date.now()}`,
          sender: 'annie',
          speaker,
          text: reply.text,
          emotion: reply.emotion,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
      await voiceEngine.speak(reply.text, { speaker, waitForEnd: false })
      return
    }

    // DUAL SEQUENTIAL MODE: Both Annie and Anatony speak ONE BY ONE!
    const [first, second] = targets
    const firstLabel = first === 'ultron' ? 'Anatony' : 'Annie'
    const secondLabel = second === 'ultron' ? 'Anatony' : 'Annie'

    // Turn 1: First character thinks, replies, and finishes speaking completely
    setSpeakerVisualState(first, 'thinking')
    setSpeakerVisualState(second, 'idle')
    setSpeechText(`${firstLabel} is speaking first...`)

    const firstPrompt = `${effectiveText}\n[DUAL DIALOGUE INSTRUCTION: Answer concisely in 2-4 sentences as ${firstLabel}. ${secondLabel} will speak right after you.]${memoryContext}`
    const reply1 = await agentCore.generateReply(firstPrompt, baseHistory, first, attachments)
    if (turnEpochRef.current !== myEpoch) return

    if (reply1.toolCalls && reply1.toolCalls.length > 0) {
      const toolSummary = reply1.toolCalls.map((tc) => `⚡ [${firstLabel}] ${tc.name}(${JSON.stringify(tc.args)})`).join('\n')
      setMessages((prev) => [
        ...prev,
        {
          id: `tools1-${Date.now()}`,
          sender: 'system',
          text: toolSummary,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    }

    setSpeakerVisualState(first, reply1.emotion)
    setSpeechText(`[${firstLabel}] ${reply1.text}`)
    setMessages((prev) => [
      ...prev,
      {
        id: `${first}-${Date.now()}`,
        sender: 'annie',
        speaker: first,
        text: reply1.text,
        emotion: reply1.emotion,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ])

    const completedTurn1 = await voiceEngine.speak(reply1.text, { speaker: first, waitForEnd: true })
    setSpeakerVisualState(first, 'idle')
    if (!completedTurn1 || turnEpochRef.current !== myEpoch) return

    // Turn 2: Second character thinks, reacts to first, replies, and speaks cleanly after!
    setActiveSpeaker(second)
    setSpeakerVisualState(second, 'thinking')
    setSpeechText(`${secondLabel} is responding next...`)

    const secondPrompt = `${effectiveText}\n[DUAL DIALOGUE INSTRUCTION: ${firstLabel} just said to the user: "${reply1.text}". Now give your own distinct ${secondLabel} response in 2-4 sentences, addressing the user and reacting naturally to ${firstLabel}.]${memoryContext}`
    const updatedHistory = [...baseHistory, { role: 'annie', content: `[${firstLabel.toUpperCase()}]: ${reply1.text}` }]
    const reply2 = await agentCore.generateReply(secondPrompt, updatedHistory, second, attachments)
    if (turnEpochRef.current !== myEpoch) return

    if (reply2.toolCalls && reply2.toolCalls.length > 0) {
      const toolSummary = reply2.toolCalls.map((tc) => `⚡ [${secondLabel}] ${tc.name}(${JSON.stringify(tc.args)})`).join('\n')
      setMessages((prev) => [
        ...prev,
        {
          id: `tools2-${Date.now()}`,
          sender: 'system',
          text: toolSummary,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    }

    setSpeakerVisualState(second, reply2.emotion)
    setSpeechText(`[${secondLabel}] ${reply2.text}`)
    setMessages((prev) => [
      ...prev,
      {
        id: `${second}-${Date.now()}`,
        sender: 'annie',
        speaker: second,
        text: reply2.text,
        emotion: reply2.emotion,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ])

    await voiceEngine.speak(reply2.text, { speaker: second, waitForEnd: true })
    setSpeakerVisualState(second, 'idle')
    // Return focus to Annie by default after a dual exchange so later neutral prompts don't stay stuck on Ultron
    setActiveSpeaker('annie')
  }

  sendMessageRef.current = handleSendMessage

  const activeWidgetState = activeSpeaker === 'ultron' ? ultronState : annieState

  return (
    <main className="w-screen h-screen overflow-hidden bg-transparent flex items-center justify-center">
      {mode === 'chibi' ? (
        <FloatingWidget
          state={activeWidgetState}
          setState={(s) => setSpeakerVisualState(activeSpeaker, s)}
          activeSpeaker={activeSpeaker}
          onSelectSpeaker={setActiveSpeaker}
          activeTask={activeTask}
          audioLevel={audioLevel}
          onExpand={handleExpand}
          onSendMessage={handleSendMessage}
          onStopSpeaking={handleStopSpeaking}
          speechText={speechText}
          theme={themeConfig.theme}
          accessory={themeConfig.accessory}
          outfit={themeConfig.outfit}
        />
      ) : (
        <FullBodyView
          annieState={annieState}
          ultronState={ultronState}
          activeSpeaker={activeSpeaker}
          stageMode={stageMode}
          onStageModeChange={handleStageModeChange}
          onSelectSpeaker={(spk) => {
            setActiveSpeaker(spk)
            setSpeechText(`Active speaker: ${spk === 'ultron' ? 'Anatony' : 'Annie'}`)
          }}
          setState={(s) => setSpeakerVisualState(activeSpeaker, s)}
          onCollapse={handleCollapse}
          messages={messages}
          onSendMessage={handleSendMessage}
          onStopSpeaking={handleStopSpeaking}
          themeConfig={themeConfig}
          onUpdateTheme={handleUpdateTheme}
          activeTask={activeTask}
          audioLevel={audioLevel}
          speechText={speechText}
          telemetry={telemetry}
          undoHistory={undoHistory}
          confirmRequest={confirmRequest}
          dossier={dossier}
          onDismissDossier={() => setDossier(null)}
        />
      )}
    </main>
  )
}
