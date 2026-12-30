export interface VoiceCallbacks {
  onResult?: (text: string, isFinal: boolean) => void
  onStartListening?: () => void
  onEndListening?: () => void
  onSpeakStart?: (speaker?: 'annie' | 'ultron') => void
  onSpeakEnd?: (speaker?: 'annie' | 'ultron') => void
  onSpeechInterrupted?: () => void
  onError?: (error: string) => void
  onAudioLevel?: (level: number) => void
}

export class VoiceEngine {
  private recognition: any = null
  private continuousMode = false
  private lastSpeakEndTime: number = 0
  private lastSpeakStartTime: number = 0
  private speakId: number = 0
  private isSpeechSynthesisActive: boolean = false
  private currentSpeaker: 'annie' | 'ultron' | undefined = undefined
  private activeAudioCleanup: (() => void) | null = null
  private pendingWaitResolve: ((completed: boolean) => void) | null = null
  private recordedDuringTTS: boolean = false

  public isListening(): boolean {
    return this._isListening
  }

  public isSpeaking(): boolean {
    return this.currentAudio !== null || this.isSpeechSynthesisActive || Boolean(this.synth?.speaking)
  }

  public isWakeWordRequired(): boolean {
    return this.wakeWordRequired
  }

  public setWakeWordRequired(required: boolean) {
    this.wakeWordRequired = required
    try {
      localStorage.setItem('annie_wake_word_only', String(required))
    } catch {}
  }

  public hasStrictWakeWord(text: string): boolean {
    const raw = (text || '').trim()
    if (!raw) return false
    return (
      /\b(?:hey\s+annie|ok\s+annie|hi\s+annie|hey\s+any|ok\s+any|hey\s+ani|annie|anny|anni|eni|enni|ani|anne|anee|amy|hey\s+ultron|ok\s+ultron|hi\s+ultron|ultron|altron|oltron|ultran|oltran|ultram|altran|electron|both\s+of\s+you|annie\s+and\s+ultron|ultron\s+and\s+annie)\b/i.test(
        raw
      ) ||
      /(?:एनी|एनि|ऐनी|आनी|अनी|अन्नी|अल्ट्रॉन|अल्ट्रोन|अल्त्रोन|अल्ट्रान|अल्ट्रन|उल्ट्रॉन|दोनों|सुनो एनी|सुनो अल्ट्रॉन)/.test(
        raw
      )
    )
  }

  public isStopSpeakingCommand(text: string): boolean {
    const cleaned = (text || '').trim()
    if (!cleaned) return false
    return /^(?:hey|ok|okay|please|pls|bhai|yaar|boss|master|annie|ani|any|ultron|both|dono|donon|\s|,|\.|!|\?|।)*(?:stop(?:\s+(?:speaking|talking|reading|it|now|that|voice|audio))?|shut\s*up|be\s+quiet|quiet|silence|mute|enough|shh+|ruko|ruk\s*jao|chup(?:\s+ho\s+jao)?|bas(?:\s+karo)?|band\s+karo|mat\s+bolo|chup\s+raho|रुको|रुक जाओ|चुप|चुप हो जाओ|बस करो|बंद करो|मत बोलो)(?:\s*(?:please|now|pls|na|yaar|annie|ultron))?[.!?।,\s]*$/i.test(
      cleaned
    )
  }

  public hasBargeInStopPhrase(text: string): boolean {
    return /\b(stop|stop speaking|stop talking|shut up|be quiet|quiet|silence|mute|enough|ruko|ruk jao|chup|bas karo|band karo|mat bolo)\b|रुको|रुक जाओ|चुप|बंद करो|बस करो|मत बोलो/i.test(
      text || ''
    )
  }

  public stopSpeaking(notifyInterrupt: boolean = true): boolean {
    const wasActive =
      this.isSpeaking() || this.activeAudioCleanup !== null || this.pendingWaitResolve !== null
    this.speakId++

    if (this.synth?.speaking || this.synth?.pending) {
      try {
        this.synth.cancel()
      } catch {}
    }
    this.isSpeechSynthesisActive = false

    if (this.currentAudio) {
      try {
        this.currentAudio.pause()
        this.currentAudio.currentTime = 0
      } catch {}
      this.currentAudio = null
    }

    if (this.activeAudioCleanup) {
      const cleanup = this.activeAudioCleanup
      this.activeAudioCleanup = null
      cleanup()
    } else if (wasActive) {
      this.callbacks.onAudioLevel?.(0)
      this.callbacks.onSpeakEnd?.(this.currentSpeaker)
    }

    if (this.pendingWaitResolve) {
      const resolve = this.pendingWaitResolve
      this.pendingWaitResolve = null
      resolve(false)
    }

    this.currentSpeaker = undefined
    this.lastSpeakEndTime = Date.now()
    if (notifyInterrupt) {
      this.callbacks.onSpeechInterrupted?.()
    }
    return wasActive
  }
  private synth: SpeechSynthesis | null = null
  private cachedVoices: SpeechSynthesisVoice[] = []
  private _isListening = false
  private callbacks: VoiceCallbacks = {}
  private voiceEnabled = true
  private currentAssistantVoice: string = 'senpai.mp3'
  private currentAudio: HTMLAudioElement | null = null
  private ultronWarp: boolean = (() => {
    try { return localStorage.getItem('annie_ultron_warp') === 'true' } catch { return false }
  })()
  private ultronWarpIntensity: number = (() => {
    try { return parseFloat(localStorage.getItem('annie_ultron_warp_intensity') || '0.55') } catch { return 0.55 }
  })()
  private edgeVoice: string = (() => {
    try { return localStorage.getItem('annie_edge_voice') || 'en-US-AriaNeural' } catch { return 'en-US-AriaNeural' }
  })()
  private preferredLanguage: 'auto' | 'en' | 'hi' = (() => {
    try {
      const v = localStorage.getItem('annie_language')
      return v === 'hi' || v === 'en' ? v : 'auto'
    } catch {
      return 'auto'
    }
  })()

  public setLanguage(lang: 'auto' | 'en' | 'hi') {
    this.preferredLanguage = lang
    try { localStorage.setItem('annie_language', lang) } catch {}
    if (this.recognition) {
      this.recognition.lang = lang === 'hi' ? 'hi-IN' : lang === 'en' ? 'en-US' : 'en-IN'
    }
  }

  public getLanguage(): 'auto' | 'en' | 'hi' {
    return this.preferredLanguage
  }

  public setUltronVoiceConfig(warp: boolean, intensity?: number, edgeVoice?: string) {
    this.ultronWarp = warp
    if (typeof intensity === 'number' && !Number.isNaN(intensity)) {
      this.ultronWarpIntensity = Math.max(0, Math.min(1, intensity))
    }
    if (edgeVoice) {
      this.edgeVoice = edgeVoice
    }
    try {
      localStorage.setItem('annie_ultron_warp', String(this.ultronWarp))
      localStorage.setItem('annie_ultron_warp_intensity', String(this.ultronWarpIntensity))
      localStorage.setItem('annie_edge_voice', this.edgeVoice)
    } catch {}
  }

  public getUltronVoiceConfig() {
    return {
      warp: this.ultronWarp,
      intensity: this.ultronWarpIntensity,
      edgeVoice: this.edgeVoice,
    }
  }

  public setAssistantVoice(clipName: string) {
    this.currentAssistantVoice = clipName
  }

  public getAssistantVoice(): string {
    return this.currentAssistantVoice
  }

  public listAvailableVoices(): string[] {
    return ['senpai.mp3', 'custom-voice.mp3', 'ara-ara.mp3', 'nyaa.mp3', 'tuturu.mp3', 'nico-nico-nii.mp3', 'wow.mp3', 'kyaa.mp3', 'onii-chan.mp3', 'yamete.mp3', 'bark.mp3']
  }

  constructor() {
    this.initSpeechRecognition()
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.synth = window.speechSynthesis
      const loadVoices = () => {
        try {
          const list = this.synth?.getVoices() || []
          if (list.length > 0) this.cachedVoices = list
        } catch {}
      }
      loadVoices()
      if (typeof this.synth.addEventListener === 'function') {
        this.synth.addEventListener('voiceschanged', loadVoices)
      }
    }
  }

  public setCallbacks(cb: VoiceCallbacks) {
    this.callbacks = cb
  }

  public setVoiceEnabled(enabled: boolean) {
    this.voiceEnabled = enabled
    if (!enabled && this.synth?.speaking) {
      this.synth.cancel()
    }
  }

  private initSpeechRecognition() {
    if (typeof window === 'undefined') return

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) {
      console.warn('SpeechRecognition API not supported in this environment.')
      return
    }

    this.recognition = new SpeechRecognition()
    this.recognition.continuous = true // Changed for continuous listening
    this.recognition.interimResults = true
    this.recognition.lang = this.preferredLanguage === 'hi' ? 'hi-IN' : this.preferredLanguage === 'en' ? 'en-US' : 'en-IN'

    this.recognition.onstart = () => {
      this._isListening = true
      this.callbacks.onStartListening?.()
    }

    this.recognition.onresult = (event: any) => {
      let transcript = ''
      let isFinal = false

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        transcript += event.results[i][0].transcript
        if (event.results[i].isFinal) {
          isFinal = true
        }
      }

      // Voice Interruption (Barge-In) - Stop speaking immediately on "stop" or speech
      if (this.isSpeaking()) {
        if (this.hasBargeInStopPhrase(transcript)) {
          this.stopSpeaking(true)
          return
        }
        if (transcript.trim().length > 3 && this.synth?.speaking) {
          this.stopSpeaking(true)
        }
      }

      if (isFinal) {
        if (this.isStopSpeakingCommand(transcript)) {
          this.stopSpeaking(true)
          return
        }
        if (this.continuousMode && this.wakeWordRequired) {
          if (this.hasStrictWakeWord(transcript)) {
            const command = transcript
              .replace(/(?:^|\s)(?:hey|ok|hi|wake up|सुनो|उठो)[,.:!?।]*/gi, ' ')
              .trim()
            this.callbacks.onResult?.(command || transcript.trim(), true)
          }
        } else {
          this.callbacks.onResult?.(transcript.trim(), true)
        }
      }
    }

    this.recognition.onerror = (event: any) => {
      console.error('Speech recognition error:', event.error)
      this._isListening = false
      // Don't spam errors in continuous mode if no speech is detected
      if (this.continuousMode && (event.error === 'no-speech' || event.error === 'network')) {
        return
      }
      let msg = event.error
      if (msg === 'network' || msg === 'service-not-allowed') {
        msg = 'Microphone API offline. Ensure you have internet or local speech enabled.'
      }
      this.callbacks.onError?.(msg)
      this.callbacks.onEndListening?.()
    }

    this.recognition.onend = () => {
      this._isListening = false
      if (this.continuousMode) {
        // Auto-restart if continuous mode is enabled
        try { this.recognition.start() } catch (e) {}
      } else {
        this.callbacks.onEndListening?.()
      }
    }
  }

  private mediaRecorder: MediaRecorder | null = null
  private mediaStream: MediaStream | null = null
  private audioCtx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private vadInterval: any = null
  private audioChunks: Blob[] = []
  private wakeWordRequired: boolean = (() => {
    try {
      const v = localStorage.getItem('annie_wake_word_only')
      return v === null ? true : v === 'true'
    } catch {
      return true
    }
  })()
  private discardNextStop = false

  private async transcribeAudioChunk(audioBlob: Blob): Promise<string | null> {
    if (audioBlob.size < 850) return null // Ignore tiny empty noise blobs
    const formData = new FormData()
    formData.append('file', audioBlob, 'chunk.webm')
    formData.append('model_name', 'whisper-1')
    formData.append('language', this.preferredLanguage)

    const sttUrl = 'http://127.0.0.1:8055/v1/audio/transcriptions'
    try {
      const res = await fetch(sttUrl, {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(12000),
      })
      if (res.ok) {
        const data = await res.json()
        return data.text || ''
      }
    } catch (e: any) {
      console.error('Whisper STT Error:', e)
    }
    return null
  }

  private stopVadLoop() {
    if (this.vadInterval) {
      clearInterval(this.vadInterval)
      this.vadInterval = null
    }
    this.callbacks.onAudioLevel?.(0)
  }

  private async startWhisperRecording(wakeWordRequired: boolean) {
    this.wakeWordRequired = wakeWordRequired
    try {
      if (!this.mediaStream) {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
      }

      if (!this.audioCtx) {
        this.audioCtx = new AudioContext()
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {})
      }
      if (!this.analyser) {
        const src = this.audioCtx.createMediaStreamSource(this.mediaStream)
        this.analyser = this.audioCtx.createAnalyser()
        this.analyser.fftSize = 1024
        src.connect(this.analyser)
      }

      if (!this.mediaRecorder) {
        const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm'
        this.mediaRecorder = new MediaRecorder(this.mediaStream, { mimeType: mime })

        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) this.audioChunks.push(e.data)
        }

        this.mediaRecorder.onstop = async () => {
          const chunks = this.audioChunks
          const wasBargeIn = this.recordedDuringTTS
          const shouldDiscard = this.discardNextStop
          this.audioChunks = []
          this.recordedDuringTTS = false
          this.discardNextStop = false
          if (shouldDiscard || chunks.length === 0) return

          const blob = new Blob(chunks, { type: this.mediaRecorder?.mimeType || 'audio/webm' })
          if (blob.size < 850) return

          const isSpeakingNow = this.isSpeaking()
          const timeSinceLastSpeech = Date.now() - (this.lastSpeakEndTime || 0)

          // While speaking (or during brief echo cooldown), transcribe short bursts ONLY to catch "stop" barge-in
          if (isSpeakingNow || wasBargeIn || timeSinceLastSpeech < 450) {
            const bargeText = await this.transcribeAudioChunk(blob)
            if (bargeText && (this.hasBargeInStopPhrase(bargeText) || this.isStopSpeakingCommand(bargeText))) {
              this.stopSpeaking(true)
            }
            return
          }

          this.callbacks.onResult?.('Transcribing...', false)
          const text = await this.transcribeAudioChunk(blob)
          if (!text || !text.trim()) {
            if (this._isListening) {
              this.callbacks.onResult?.('Listening...', false)
            }
            return
          }

          const raw = text.trim()

          // Always honor "stop" / "stop speaking" even when wakeWordRequired is enabled
          if (this.isStopSpeakingCommand(raw)) {
            this.stopSpeaking(true)
            return
          }

          if (this.wakeWordRequired) {
            if (!this.hasStrictWakeWord(raw)) {
              // Quietly ignore background/friend conversation when not addressed to Annie or Ultron
              if (this._isListening) {
                this.callbacks.onResult?.('Listening (say "Annie" or "Ultron")...', false)
              }
              return
            }
            // Keep "Annie" / "Ultron" in the forwarded command so downstream target routing knows which character was addressed!
            const cleaned = raw
              .replace(/(?:^|\s)(?:hey|ok|hi|wake up|सुनो|उठो)[,.:!?।]*/gi, ' ')
              .trim()
            this.callbacks.onResult?.(cleaned || (this.preferredLanguage === 'hi' ? 'नमस्ते' : 'hello'), true)
          } else {
            this.callbacks.onResult?.(raw, true)
          }
        }
      }

      // Real-time RMS Voice Activity Detection (VAD) with Barge-In Stop Support
      this.stopVadLoop()
      const dataBuf = new Float32Array(this.analyser.fftSize)
      let lastSpeechAt = 0
      let recordStartedAt = 0
      const SPEECH_START_RMS = 0.010
      const SPEECH_KEEP_RMS = 0.0065
      const BARGE_IN_START_RMS = 0.022
      const BARGE_IN_KEEP_RMS = 0.015
      const SILENCE_HANG_MS = 580
      const BARGE_IN_SILENCE_MS = 380
      const MAX_UTTERANCE_MS = 14000
      const MAX_BARGE_IN_MS = 2000

      this.vadInterval = setInterval(() => {
        if (!this._isListening || !this.analyser || !this.mediaRecorder) return
        if (this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {})
        }

        const assistantSpeaking = this.isSpeaking()
        const timeSinceStart = Date.now() - (this.lastSpeakStartTime || 0)
        const inEchoCooldown = !assistantSpeaking && Date.now() - (this.lastSpeakEndTime || 0) < 450

        // Skip brief initial playback transient & post-speech cooldown
        if ((assistantSpeaking && timeSinceStart < 350) || inEchoCooldown) {
          if (this.mediaRecorder.state === 'recording' && !this.recordedDuringTTS) {
            this.discardNextStop = true
            try { this.mediaRecorder.stop() } catch {}
          }
          this.callbacks.onAudioLevel?.(0)
          return
        }

        this.analyser.getFloatTimeDomainData(dataBuf)
        let sumSq = 0
        for (let i = 0; i < dataBuf.length; i++) {
          sumSq += dataBuf[i] * dataBuf[i]
        }
        const rms = Math.sqrt(sumSq / dataBuf.length)
        const level = Math.min(1, rms * 14)
        this.callbacks.onAudioLevel?.(level)

        const startThreshold = assistantSpeaking ? BARGE_IN_START_RMS : SPEECH_START_RMS
        const keepThreshold = assistantSpeaking ? BARGE_IN_KEEP_RMS : SPEECH_KEEP_RMS
        const silenceLimit = assistantSpeaking || this.recordedDuringTTS ? BARGE_IN_SILENCE_MS : SILENCE_HANG_MS
        const maxDuration = assistantSpeaking || this.recordedDuringTTS ? MAX_BARGE_IN_MS : MAX_UTTERANCE_MS

        const now = Date.now()
        if (this.mediaRecorder.state === 'inactive') {
          if (rms >= startThreshold) {
            this.audioChunks = []
            this.discardNextStop = false
            this.recordedDuringTTS = assistantSpeaking
            lastSpeechAt = now
            recordStartedAt = now
            try {
              // Start without timeslice so every recorded clip contains a complete self-contained WebM EBML header
              this.mediaRecorder.start()
              if (!assistantSpeaking) {
                this.callbacks.onResult?.('Hearing speech...', false)
              }
            } catch {}
          }
        } else if (this.mediaRecorder.state === 'recording') {
          if (rms >= keepThreshold) {
            lastSpeechAt = now
          }
          const silenceElapsed = now - lastSpeechAt
          const totalElapsed = now - recordStartedAt
          if (silenceElapsed >= silenceLimit || totalElapsed >= maxDuration) {
            try { this.mediaRecorder.stop() } catch {}
          }
        }
      }, 60)
    } catch (e: any) {
      console.error('Microphone access denied:', e)
      this._isListening = false
      this.stopVadLoop()
      this.callbacks.onError?.(`Microphone error: ${e?.message || 'Permission denied'}`)
      this.callbacks.onEndListening?.()
    }
  }

  public toggleListening(continuous: boolean = true, wakeWordRequired?: boolean): boolean {
    this.continuousMode = continuous
    const useWakeWord = wakeWordRequired !== undefined ? wakeWordRequired : this.wakeWordRequired

    if (this._isListening) {
      this._isListening = false
      this.continuousMode = false
      this.stopVadLoop()

      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        try { this.mediaRecorder.stop() } catch {}
      }
      if (this.recognition) {
        try { this.recognition.stop() } catch {}
      }
      this.callbacks.onEndListening?.()
      return false
    }

    this._isListening = true
    this.callbacks.onStartListening?.()

    // Use local VAD + Faster-Whisper STT when available in Electron or browser with mic
    if (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function') {
      this.startWhisperRecording(useWakeWord)
      return true
    }

    if (!this.recognition) {
      this.callbacks.onError?.('Speech recognition is not supported in this browser.')
      this._isListening = false
      this.callbacks.onEndListening?.()
      return false
    }

    try {
      this.recognition.start()
      return true
    } catch (e: any) {
      console.error('Failed to start recognition', e)
      this._isListening = false
      this.callbacks.onEndListening?.()
      return false
    }
  }

  /**
   * Synthesizes voice audio with a higher pitch to create a cute anime-style voice,
   * automatically triggering lip-sync start/end animations.
   */
  public async speak(
    text: string,
    options?: { speaker?: 'annie' | 'ultron'; waitForEnd?: boolean }
  ): Promise<boolean> {
    if (!text || !this.voiceEnabled) return false

    const speaker = options?.speaker
    const waitForEnd = Boolean(options?.waitForEnd)

    const cleanMathForVoice = (expr: string) =>
      expr
        .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 over $2')
        .replace(/\\le\b/g, ' less than or equal to ')
        .replace(/\\ge\b/g, ' greater than or equal to ')
        .replace(/\\neq\b/g, ' not equal to ')
        .replace(/\\times\b/g, ' times ')
        .replace(/\\div\b/g, ' divided by ')
        .replace(/\\pm\b/g, ' plus or minus ')
        .replace(/\\sqrt\{([^}]+)\}/g, 'square root of $1')
        .replace(/[_^{}\\]/g, ' ')

    let speechText = text
      .replace(/\[emotion:\s*[a-zA-Z]+\]\s*/gi, '')
      .replace(/\[(image|video):\s*[^\]]+\]/gi, '')
      .replace(/```[\s\S]*?```/g, ' Code snippet shown on screen. ')
      .replace(/\$\$([\s\S]*?)\$\$/g, (_, expr) => ` ${cleanMathForVoice(expr)} `)
      .replace(/\$([^$\n]+)\$/g, (_, expr) => cleanMathForVoice(expr))
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr) => ` ${cleanMathForVoice(expr)} `)
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, expr) => cleanMathForVoice(expr))
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/[*_`#>~|]/g, '')
      .replace(/(\*[^*]+\*|[\uD83C-\uDBFF\uDC00-\uDFFF]+)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!speechText) return false

    // Cancel any ongoing speech without treating replacement as user interrupt
    this.stopSpeaking(false)

    const currentSpeakId = ++this.speakId
    this.currentSpeaker = speaker
    this.lastSpeakStartTime = Date.now()

    try {
      this.callbacks.onSpeakStart?.(speaker)
      const formData = new FormData()
      formData.append('text', speechText)
      const hasDevanagari = /[\u0900-\u097F]/.test(speechText)
      const isHinglish =
        /\b(namaste|kaise|kya|haal|theek|thik|accha|acha|bahut|shukriya|dhanyawad|batao|karo|bhai|yaar|boss ji|samajh|samjhao|bolo|chalo|haan|nahi|mujhe|mera|meri|hum|tum|aap|kaisa|kaisi|kaun|kahan|kyun|kab|kitna|raha|rahi|rahe|hoon|hain|madad|kaam|mausam|dost|suno|dekho|sunao)\b/i.test(
          speechText
        )
      const isHindi = hasDevanagari || this.preferredLanguage === 'hi' || (this.preferredLanguage === 'auto' && isHinglish)

      let useWarp = this.ultronWarp
      let warpInt = this.ultronWarpIntensity
      let activeVoice = this.edgeVoice

      if (speaker === 'annie') {
        useWarp = false
        activeVoice = isHindi ? 'hi-IN-SwaraNeural' : 'en-US-AriaNeural'
      } else if (speaker === 'ultron') {
        useWarp = true
        warpInt = Math.max(0.45, this.ultronWarpIntensity || 0.55)
        activeVoice = isHindi ? 'hi-IN-MadhurNeural' : 'en-US-GuyNeural'
      } else {
        activeVoice = isHindi
          ? (this.edgeVoice.startsWith('hi-IN-')
              ? this.edgeVoice
              : (this.ultronWarp ? 'hi-IN-MadhurNeural' : 'hi-IN-SwaraNeural'))
          : (this.ultronWarp && this.edgeVoice === 'en-US-AriaNeural' ? 'en-US-GuyNeural' : this.edgeVoice)
      }

      formData.append('voice', activeVoice)
      formData.append('warp', String(useWarp))
      formData.append('intensity', String(warpInt))

      const res = await fetch('http://127.0.0.1:8055/v1/audio/speech', {
        method: 'POST',
        body: formData,
        signal: AbortSignal.timeout(10000),
      })

      if (res.ok) {
        if (currentSpeakId !== this.speakId) return false

        const blob = await res.blob()
        if (blob.size < 128) {
          throw new Error('TTS returned empty audio payload')
        }
        if (currentSpeakId !== this.speakId) return false
        const url = URL.createObjectURL(blob)
        const audio = new Audio(url)
        this.currentAudio = audio
        let levelTimer: any = null
        levelTimer = setInterval(() => {
          if (!this.currentAudio || this.currentAudio.paused) {
            this.callbacks.onAudioLevel?.(0)
            return
          }
          this.callbacks.onAudioLevel?.(0.35 + Math.random() * 0.55)
        }, 60)

        let finished = false
        const finishAudio = () => {
          if (finished) return
          finished = true
          if (levelTimer) clearInterval(levelTimer)
          this.activeAudioCleanup = null
          this.callbacks.onAudioLevel?.(0)
          this.callbacks.onSpeakEnd?.(speaker)
          try {
            URL.revokeObjectURL(url)
          } catch {}
          if (this.currentAudio === audio) {
            this.currentAudio = null
          }
          this.lastSpeakEndTime = Date.now()
        }
        this.activeAudioCleanup = finishAudio

        if (waitForEnd) {
          return await new Promise<boolean>((resolve) => {
            this.pendingWaitResolve = resolve
            audio.onended = () => {
              this.pendingWaitResolve = null
              finishAudio()
              resolve(currentSpeakId === this.speakId)
            }
            audio.onerror = () => {
              this.pendingWaitResolve = null
              finishAudio()
              resolve(false)
            }
            audio.play().catch((playErr) => {
              console.error('Audio Playback Error:', playErr)
              this.pendingWaitResolve = null
              finishAudio()
              resolve(false)
            })
          })
        }

        audio.onended = finishAudio
        try {
          await audio.play()
        } catch (playErr) {
          console.error('Audio Playback Error:', playErr)
          finishAudio()
        }
        return currentSpeakId === this.speakId
      }
    } catch (e) {
      console.error('Edge TTS Error:', e)
      this.currentAudio = null
      this.activeAudioCleanup = null
      this.callbacks.onSpeakEnd?.(speaker)
    }

    if (currentSpeakId !== this.speakId) return false

    // Use fast offline Browser TTS fallback
    if (!this.synth) return false

    // 2. Phonetic Japanese/Anime replacements so English TTS never spells out "A - R - A" or stutters!
    speechText = speechText
      .replace(/\bara\s+ara\b/gi, 'Ah-ra, ah-ra,')
      .replace(/\bara\b/gi, 'ah-ra')
      .replace(/\bnyaaa+\b/gi, 'nyah,')
      .replace(/\bnya\b/gi, 'nyah')
      .replace(/\bnyan\b/gi, 'nyan')
      .replace(/\behehe+\b/gi, 'eh-heh-heh,')
      .replace(/\bkyaaa+\b/gi, 'k-yah!')
      .replace(/\bpurrrrr+\b/gi, 'purr,')
      .replace(/\bonee-chan\b/gi, 'oh-nay-chan')
      .replace(/\bwaifu\b/gi, 'why-foo')
      .replace(/\bwan\s+wan\b/gi, 'wahn, wahn,')
      .replace(/\bnnn\.\.\.\b/gi, 'mmm...')
      .replace(/\bahh+\b/gi, 'ah,')
      .replace(/\s+/g, ' ')
      .trim()

    const utterance = new SpeechSynthesisUtterance(speechText)

    // Dynamic Vocal Sound Effects & Speaker-Strict Pitch/Voice Matching
    if (speaker === 'ultron') {
      utterance.pitch = 0.76
      utterance.rate = 0.96
    } else if (/\b(meow|nyah|nya|nyan|purr|k-yah|eh-heh-heh|squeak|kitty)\b/i.test(speechText)) {
      utterance.pitch = 1.75 // Extra high, super adorable kitten/anime girl pitch!
      utterance.rate = 1.25 // Fast bubbly delivery!
    } else if (/\b(ah-ra|mmm|moan|sigh|seduce|master~)\b/i.test(speechText)) {
      utterance.pitch = 1.35 // Soft, sensual anime waifu tone, still very feminine!
      utterance.rate = 1.10 // Smooth, slightly fast delivery!
    } else if (/\b(wahn|woof|bark|growl|rawr|puppy)\b/i.test(speechText)) {
      utterance.pitch = 1.60 // Playful puppy anime tone!
      utterance.rate = 1.20
    } else {
      utterance.pitch = 1.52 // Full feminine anime girl persona!
      utterance.rate = 1.16 // Crisp and energetic!
    }

    // Detect language script to select native multilingual voices
    const liveVoices = this.synth.getVoices()
    const voices = liveVoices.length > 0 ? liveVoices : this.cachedVoices
    let targetLang = 'en'
    if (/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(speechText)) {
      targetLang = 'ja' // Japanese / CJK
    } else if (/[\u0900-\u097F]/.test(speechText)) {
      targetLang = 'hi' // Hindi
    } else if (/[\u0400-\u04FF]/.test(speechText)) {
      targetLang = 'ru' // Russian
    } else if (/[\u0600-\u06FF]/.test(speechText)) {
      targetLang = 'ar' // Arabic
    } else if (/\b(hola|gracias|por favor|buenos|amigo|como estas)\b/i.test(speechText)) {
      targetLang = 'es' // Spanish
    } else if (/\b(bonjour|merci|s'il vous plaît|oui|comment allez)\b/i.test(speechText)) {
      targetLang = 'fr' // French
    }

    const isMaleVoiceName = (name: string) =>
      /(david|mark|guy|madhur|prabhat|george|daniel|james|richard|ravi|hemant|male\b)/i.test(name)
    const isFemaleVoiceName = (name: string) =>
      /(aria|swara|zira|hazel|jenny|ana|haruka|nanami|kalpana|heera|susan|helen|female|woman|girl)/i.test(name)

    const matchedVoice =
      speaker === 'ultron'
        ? voices.find((v) => v.lang.toLowerCase().startsWith(targetLang) && isMaleVoiceName(v.name)) ||
          voices.find((v) => isMaleVoiceName(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang))
        : voices.find(
            (v) =>
              v.lang.toLowerCase().startsWith(targetLang) &&
              (v.name.includes('Natural') || v.name.includes('Neural') || v.name.includes('Online')) &&
              !isMaleVoiceName(v.name)
          ) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang) && isFemaleVoiceName(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang) && !isMaleVoiceName(v.name)) ||
          voices.find((v) => isFemaleVoiceName(v.name)) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(targetLang))

    if (matchedVoice) {
      utterance.voice = matchedVoice
      utterance.lang = matchedVoice.lang
    }

    utterance.onstart = () => {
      this.isSpeechSynthesisActive = true
      this.lastSpeakStartTime = Date.now()
      this.callbacks.onSpeakStart?.(speaker)
    }

    utterance.onend = () => {
      this.isSpeechSynthesisActive = false
      this.lastSpeakEndTime = Date.now()
      this.callbacks.onSpeakEnd?.(speaker)
      if (this.pendingWaitResolve) {
        const resolve = this.pendingWaitResolve
        this.pendingWaitResolve = null
        resolve(currentSpeakId === this.speakId)
      }
    }

    utterance.onerror = () => {
      this.isSpeechSynthesisActive = false
      this.lastSpeakEndTime = Date.now()
      this.callbacks.onSpeakEnd?.(speaker)
      if (this.pendingWaitResolve) {
        const resolve = this.pendingWaitResolve
        this.pendingWaitResolve = null
        resolve(false)
      }
    }

    // 0. Play REAL Authentic Anime Voice Actress & Animal Audio Recordings!
    const playRealClip = (filename: string, durationMs: number = 2200) => {
      this.callbacks.onSpeakStart?.(speaker)
      const audio1 = new Audio(`sounds/${filename}`)
      this.currentAudio = audio1
      audio1.play().then(() => {
        setTimeout(() => {
          if (this.currentAudio === audio1) this.currentAudio = null
          this.callbacks.onSpeakEnd?.(speaker)
        }, durationMs)
      }).catch(() => {
        const audio2 = new Audio(`/sounds/${filename}`)
        this.currentAudio = audio2
        audio2.play().then(() => {
          setTimeout(() => {
            if (this.currentAudio === audio2) this.currentAudio = null
            this.callbacks.onSpeakEnd?.(speaker)
          }, durationMs)
        }).catch(() => {
          this.currentAudio = null
          // If BOTH mp3 paths fail to play, speak via phonetic computer TTS so she NEVER stays silent!
          this.synth?.speak(utterance)
        })
      })
    }

    const getClipDuration = (clip: string) => {
      if (clip === 'custom-voice.mp3') return 7200
      if (clip === 'senpai.mp3') return 1800
      return 2200
    }

    const lower = text.toLowerCase()
    if (/\b(change sound to senpai|use senpai sound|use senpai voice|change voice to senpai|set voice to senpai|senpai!|notice me senpai|voicy)\b/i.test(lower)) {
      this.currentAssistantVoice = 'senpai.mp3'
      playRealClip('senpai.mp3', 1800)
      return true
    } else if (/\b(change sound to custom|use custom sound|use custom voice|change voice to custom|set voice to custom|1784901441291)\b/i.test(lower)) {
      this.currentAssistantVoice = 'custom-voice.mp3'
      playRealClip('custom-voice.mp3', 7200)
      return true
    } else if (/\b(change sound to ara|use ara ara sound|use ara ara voice|change voice to ara)\b/i.test(lower)) {
      this.currentAssistantVoice = 'ara-ara.mp3'
      playRealClip('ara-ara.mp3', 2200)
      return true
    } else if (/\b(change sound to nya|use nya sound|use nya voice|change voice to nya)\b/i.test(lower)) {
      this.currentAssistantVoice = 'nyaa.mp3'
      playRealClip('nyaa.mp3', 2200)
      return true
    } else if (/\b(senpai)\b/i.test(lower)) {
      playRealClip('senpai.mp3', 1800)
      return true
    } else if (/\b(custom-voice)\b/i.test(lower)) {
      playRealClip('custom-voice.mp3', 7200)
      return true
    } else if (/\b(assistant voice|your voice|my new vocal|talk to me|speak to me|i want to talk|say something|my voice|hello master|hi master|hey master|who are you|greeting|new voice|assistant sound|default voice|current voice|change sound|different sound|option to change|switch sound|switch voice|change voice)\b/i.test(lower)) {
      const clip = this.currentAssistantVoice
      playRealClip(clip, getClipDuration(clip))
      return true
    } else if (/\b(ara|araa|araa ara|arrow arrow|are all|big sister|onee-chan|mommy sound|seduce sound|sensual sound)\b/i.test(lower)) {
      playRealClip('ara-ara.mp3')
      return true
    } else if (/\b(nya|nyaa|nyaaa|nyan|meow|mewo|mew|miao|purr|cat|kitty|kitten)\b/i.test(lower)) {
      playRealClip('nyaa.mp3')
      return true
    } else if (/\b(tuturu|mayuri|to do to do|two two two)\b/i.test(lower)) {
      playRealClip('tuturu.mp3')
      return true
    } else if (/\b(nico|nii|nickel nickel)\b/i.test(lower)) {
      playRealClip('nico-nico-nii.mp3')
      return true
    } else if (/\b(wow|anime wow)\b/i.test(lower)) {
      playRealClip('wow.mp3')
      return true
    } else if (/\b(kyaa|kya|ehehehe|giggle|laugh|cute sound|make a sound|make different sounds|make sounds|sound effect|animal sound|multi-sound|sound library)\b/i.test(lower)) {
      const cuteClips = ['custom-voice.mp3', 'kyaa.mp3', 'nyaa.mp3', 'tuturu.mp3', 'wow.mp3']
      const picked = cuteClips[Math.floor(Math.random() * cuteClips.length)]
      playRealClip(picked, picked === 'custom-voice.mp3' ? 7200 : 2200)
      return true
    } else if (/\b(onii-chan)\b/i.test(lower)) {
      playRealClip('onii-chan.mp3')
      return true
    } else if (/\b(yamete|yamete kudasai|yummy day)\b/i.test(lower)) {
      playRealClip('yamete.mp3')
      return true
    } else if (/\b(wan wan|woof|bark|puppy|dog)\b/i.test(lower)) {
      playRealClip('bark.mp3')
      return true
    }

    // Standard speech synthesis for normal replies
    if (waitForEnd) {
      return await new Promise<boolean>((resolve) => {
        this.pendingWaitResolve = resolve
        this.synth!.speak(utterance)
      })
    }
    this.synth.speak(utterance)
    return true
  }
}

export const voiceEngine = new VoiceEngine()
