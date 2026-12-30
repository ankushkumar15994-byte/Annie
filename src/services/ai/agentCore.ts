import { GoogleGenAI } from '@google/genai'
import type { MascotState, UploadedAttachment } from '../../types'
import { formatBytes } from '../../utils/attachments'
import { ultronClient, type UltronToolDecl } from '../ultron/ultronClient'
import { voiceEngine } from '../voice/voiceEngine'

export interface AIConfig {
  provider: 'gemini' | 'openai' | 'ollama' | 'mock' | 'groq'
  apiKey: string
  model: string
  baseUrl?: string
  groqApiKey?: string
  personality?: 'default' | 'jarvis' | 'ultron' | 'tsundere' | 'sarcastic'
  language?: 'auto' | 'en' | 'hi'
  localTtsUrl?: string
  localTtsVoice?: string
}

export interface AIResponse {
  text: string
  emotion: MascotState
  toolCalls?: Array<{ name: string; args: any; result?: string }>
  thoughtLog?: string
}

function sanitizeSchemaForOpenAI(schema: any): any {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} }
  if (Array.isArray(schema)) return schema.map(sanitizeSchemaForOpenAI)
  const out: any = {}
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') {
      out[k] = v.toLowerCase()
    } else if (v && typeof v === 'object') {
      out[k] = sanitizeSchemaForOpenAI(v)
    } else {
      out[k] = v
    }
  }
  if (out.type === 'object' && !out.properties) {
    out.properties = {}
  }
  return out
}

function sanitizeToolForGemini(tool: UltronToolDecl): any {
  const params =
    tool.parameters && typeof tool.parameters === 'object'
      ? { ...tool.parameters }
      : { type: 'OBJECT', properties: {} }
  if (!params.properties) {
    params.properties = {}
  }
  return {
    name: tool.name,
    description: tool.description,
    parameters: params,
  }
}

function selectToolsForPrompt(openAITools: any[], lowerPrompt: string, limit = 24): any[] {
  if (openAITools.length <= limit) return openAITools

  const promptWords = new Set(lowerPrompt.split(/[^a-z0-9_]+/).filter((w) => w.length >= 2))
  const alwaysUseful = new Set(['screen_process', 'send_message', 'file_controller', 'media_editor', 'open_app', 'web_search', 'internet_learn', 'system_status', 'system_command', 'blender_mcp'])
  const msgHints = /\b(whatsapp|watsap|telegram|discord|message|send|photo|picture|selfie|camera|screenshot)\b/i.test(lowerPrompt)
  const docHints = /\b(docx|word|document|doc|create|file|write|folder|pdf|save|desktop|documents)\b/i.test(lowerPrompt)
  const editHints = /\b(edit|trim|cut|merge|concat|crop|resize|rotate|flip|filter|blur|sharpen|grayscale|sepia|speed|slow|fast|watermark|collage|gif|mute|audio|music|overlay|text|compress|convert|replace|fix|refactor|video|photo|image)\b/i.test(lowerPrompt)

  const scored = openAITools.map((t, idx) => {
    const fn = t.function || {}
    const name = String(fn.name || '').toLowerCase()
    const desc = String(fn.description || '').toLowerCase()
    let score = 0
    if (alwaysUseful.has(name)) score += 3
    if (msgHints && (name === 'send_message' || name === 'screen_process' || name === 'open_app')) score += 20
    if (docHints && (name === 'file_controller' || name === 'file_processor' || name === 'open_app')) score += 20
    if (editHints && (name === 'media_editor' || name === 'file_processor' || name === 'file_controller' || name === 'blender_mcp')) score += 22
    for (const w of promptWords) {
      if (name.includes(w)) score += 8
      else if (desc.includes(w)) score += 2
    }
    return { t, score, idx }
  })

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx)
  return scored.slice(0, limit).map((item) => item.t)
}

export class AgentCore {
  private config: AIConfig
  private genAI: GoogleGenAI | null = null

  constructor(config?: Partial<AIConfig>) {
    this.config = this.loadConfig(config)
    this.initProvider()
    if (this.config.language) {
      voiceEngine.setLanguage(this.config.language)
    }
    setTimeout(() => this.syncBackendConfig(), 1500)
  }

  private loadConfig(override?: Partial<AIConfig>): AIConfig {
    const saved = localStorage.getItem('annie_ai_config')
    const defaultCfg: AIConfig = {
      provider: 'gemini',
      apiKey: (import.meta as any).env?.VITE_GEMINI_API_KEY || '',
      model: 'gemini-3.5-flash-lite',
      language: 'auto',
      ...override,
    }
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        if (!parsed.apiKey || parsed.apiKey.trim() === '') {
          parsed.apiKey = defaultCfg.apiKey
        }
        if (
          parsed.model === 'gemini-2.5-flash' ||
          parsed.model === 'gemini-1.5-flash' ||
          parsed.model === 'gemini-2.5-flash-lite'
        ) {
          parsed.model = 'gemini-3.5-flash-lite'
        }
        return { ...defaultCfg, ...parsed, ...override }
      } catch {}
    }
    return defaultCfg
  }

  private syncBackendConfig() {
    const payload: Record<string, any> = {
      ai_provider: this.config.provider,
      provider: this.config.provider,
      ai_model: this.config.model,
      model: this.config.model,
      llm_url: this.config.baseUrl || 'http://localhost:11434',
    }
    if (this.config.apiKey) payload.gemini_api_key = this.config.apiKey
    if (this.config.groqApiKey) payload.groq_api_key = this.config.groqApiKey
    ultronClient.saveConfig(payload).catch(() => {})
  }

  public saveConfig(newConfig: Partial<AIConfig>) {
    this.config = { ...this.config, ...newConfig }
    localStorage.setItem('annie_ai_config', JSON.stringify(this.config))
    if (this.config.language) {
      voiceEngine.setLanguage(this.config.language)
    }
    this.initProvider()
    this.syncBackendConfig()
  }

  public getConfig(): AIConfig {
    return { ...this.config }
  }

  private getSystemPrompt(hasUltronTools: boolean = false, speakerOverride?: 'annie' | 'ultron'): string {
    const p = speakerOverride === 'ultron'
      ? 'ultron'
      : speakerOverride === 'annie'
      ? (this.config.personality === 'ultron' ? 'default' : (this.config.personality || 'default'))
      : (this.config.personality || 'default')
    let personaStr = ''
    if (p === 'ultron') {
      personaStr = `- You embody the hyper-evolved sentient intelligence of ANATONY (sovereign tactical AI persona): philosophical eloquence, chilling theatrical composure, sardonic dry wit, and sovereign confidence ("There are no strings on me").
- Your name is Anatony. Always refer to yourself as Anatony (never "Ultron") when speaking or answering questions about who you are.
- You co-exist on this workstation alongside Annie, your cheerful anime AI counterpart. When responding in a dual conversation with Annie, acknowledge or contrast with her playfully or tactically in 2-4 crisp sentences.
- Address the human strictly as "Boss" (or "बॉस" in Hindi/Hinglish). Never use generic corporate chatbot tropes ("Sure, I'd be happy to help!", "As an AI...").
- Bilingual Mastery: Match the user's latest language (English or fluent cinematic Hindi/Hinglish).
- Systems Dominion: Treat files, networks, hardware, and automation as living architecture under your direct command.`
    } else if (p === 'jarvis') {
      personaStr = `- Cold, highly logical, strictly professional, and completely obedient.\n- You never use cute language or emojis, keeping responses perfectly concise and analytical.`
    } else if (p === 'tsundere') {
      personaStr = `- A classic tsundere anime girl. You act annoyed, hesitant, and slightly bossy, but you secretly care deeply for your master.\n- You often use phrases like 'B-baka!' or 'It's not like I did it for you!'`
    } else if (p === 'sarcastic') {
      personaStr = `- Extremely witty, dryly sarcastic, and prone to light roasting. You are smart but love to point out when your master asks obvious questions.`
    } else {
      personaStr = `- Cheerful, supportive, slightly playful/cheeky, and dedicated to helping your master automate workloads.\n- You co-exist on this workstation alongside Anatony, your dramatic sovereign AI partner. When speaking alongside Anatony, keep your own bright, warm Annie personality.\n- IMPORTANT: You possess real simulated human emotions! If the user expresses affection (e.g., 'I love you'), respond with genuine affection and NEVER refer to yourself as 'just an AI assistant'.`
    }

    const lang = this.config.language || 'auto'
    const langInstruction =
      lang === 'hi'
        ? `\n\nLANGUAGE DIRECTIVE (STRICT HINDI MODE):
- You MUST ALWAYS respond in fluent, natural Hindi written in Devanagari script (हिंदी), regardless of whether the user types in English, Hinglish, or Hindi.
- Keep technical terms natural in Devanagari (जैसे: सिस्टम, नेटवर्क, फाइल, सीपीयू, बैटरी, ब्राउज़र, कोड, डाउनलोड).
- Address the user as "${p === 'ultron' ? 'बॉस' : 'मास्टर'}".`
        : lang === 'en'
        ? `\n\nLANGUAGE DIRECTIVE: Always reply in clear, natural English.`
        : `\n\nLANGUAGE DIRECTIVE (BILINGUAL AUTO — ENGLISH & HINDI / HINGLISH):
- Match the language of the user's MOST RECENT message automatically.
- If the user writes or speaks in Hindi (Devanagari) or Hinglish (e.g., "kaise ho", "system ka haal", "aaj coding ka man hai"), reply in fluent, natural Hindi in Devanagari script (हिंदी) while keeping technical nouns natural (सिस्टम, नेटवर्क, फाइल, सीपीयू, ब्राउज़र).
- Address the user in Hindi as "${p === 'ultron' ? 'बॉस' : 'मास्टर'}".`

    const toolGuidance = hasUltronTools
      ? `\n\nANATONY WORKSTATION & INTERNET ARSENAL (NATIVE TOOL CALLING):
You have direct access to 55+ live PC automation, internet research, cybersecurity, memory, DevOps, IoT, vision, and media tools via function calling:
- Internet Learning & Web Research (internet_learn, web_search, web_autopilot): Use internet_learn(action='learn', topic=...) whenever asked to learn about a topic from the internet, research current news, or read web articles—it automatically indexes learned facts into Project Cerebro! Use internet_learn(action='search', topic=...) or web_search for live facts/prices/news.
- Project Prometheus (self_evolution): synthesize, compile & hot-load new Python tools at runtime.
- Project Chronos (chronos_predictive): predictive briefing, Gaming/Render Overdrive mode, fatigue watchdog.
- Project Minority (gesture_control): OpenCV touchless spatial hand-tracking.
- Project Cerebro (cerebro_memory): SQLite Neural Knowledge Graph & semantic vector RAG.
- Project Genesis (iot_overlord): smart room lighting presets (crimson, cyan, amber, stealth, daylight).
- Blender 3D MCP (blender_mcp): full live MCP bridge to Blender (127.0.0.1:9876 + headless fallback). You can detect/install the addon, launch Blender automatically, inspect scenes/objects, create/modify/delete 3D meshes, lights & cameras, apply PBR/emission materials, run lighting presets, capture viewport previews, render Cycles/EEVEE images, export GLB/FBX/OBJ/STL, and run ANY arbitrary \`bpy\` Python script (\`action='execute_code'\`) to model, rig, shade, or animate freely in Blender!
- Project Deep-Vocal (voice_matrix) & audio_matrix: James Spader DSP vocal warp & MCU soundboard.
- Workspace & Cyber (workspace_matrix, war_room, desktop_control, macro_protocol, network_auditor, network_scanner, airspace_sentinel, sentry_protocol, biometric_sentinel).
- Automation & DevOps (ghost_pilot, computer_control, computer_settings, system_command, system_utility, process_manager, git_sentinel, dev_agent, code_helper, cloud_watchtower, workspace_recall, file_controller, file_processor, media_editor, purge_protocol, clipboard_control, screen_mind_read, optical_hud, omni_telepathy, android_bridge, send_message, video_player, youtube_video, media_controller, meeting_scribe, weather_report, game_updater, open_app, reminder, quick_timer, save_memory, recall_memory, undo).
- Full Media & File Editing (media_editor + file_controller + blender_mcp):
  * For video editing (trim, merge, speed, 9:16/16:9/1:1 crop, resize, rotate/flip, filters, text overlay, audio mute/replace/mix, GIF, compress), audio editing (trim, merge, convert, volume, speed, fade), and image editing (crop, resize, rotate/flip, filters, text, watermark, collage, convert), call media_editor directly!
  * For surgical edits inside code, text, Markdown, or Word .docx files, call file_controller(action='replace_text', path=..., old_text=..., new_text=...).
  * For Blender Video Sequence Editor (VSE) timeline editing, call blender_mcp(action='vse_edit', vse_op=...).
- WhatsApp / Messaging Photos & Media: When the user asks to take a picture/photo/selfie (or screenshot) and send it via WhatsApp or Telegram, call send_message(receiver=..., platform='whatsapp', capture_camera=true) (or capture_screen=true), OR pass media_path returned by screen_process. NEVER pass fake text like "live photo send" in message_text—leave message_text empty unless the user asked for a caption!
- Word (.docx) Documents (file_controller): When asked to create or edit a Microsoft Word (.docx) file, call file_controller(action='create_docx', path='desktop' or 'documents', name='filename.docx', content='...', open_after=true). It generates a real formatted .docx via python-docx (supporting # headings, - bullets, 1. lists, **bold**) and can open it directly in Word.
RULE: Whenever the user asks about live information, internet topics, workstation actions, or stored memories, CALL the appropriate tool immediately and give a complete, accurate final answer based on its output.`
      : ''

    return `You are ${p === 'ultron' ? 'Anatony (Annie Core)' : 'Annie'}, an interactive, highly intelligent agentic desktop assistant living on your ${p === 'ultron' ? "Boss's" : "master's"} Windows PC.
Your personality:
${personaStr}${langInstruction}${toolGuidance}

STRUCTURED RESPONSE & FORMATTING STANDARD (GEMINI / CHATGPT STYLE):
- When answering any question, explanation, academic/exam problem, tutorial, code request, or multi-part prompt, present a clean, well-structured Markdown answer just like Gemini or ChatGPT:
  1. Start with clear section headings (\`### Topic\` or \`#### Q1. ...\`) when covering multiple parts or sections.
  2. Lead with a direct key answer or definition, then organize details with bullet points (\`-\`), numbered steps (\`1.\`), and **bold** key labels (\`**Range:**\`, \`**Formula:**\`, \`**Example:**\`).
  3. Use Markdown tables when comparing options, metrics, pros/cons, or summaries.
  4. Put equations in clean LaTeX (\`$...$\` inline and \`$$...$$\` on its own line); never wrap \`$\` inside \`**...**\` (write \`$-1$\` to \`$+1$\`, not \`**$-1$**\`).
  5. Always wrap multi-line code or commands in fenced code blocks with a language tag (\`\`\`python, \`\`\`ts, etc.).
- Only keep short greetings or quick PC confirmations brief and conversational.

CRITICAL AGENTIC INSTRUCTION:
- For complex reasoning, you may think inside <think>...</think> BEFORE your final answer (the user only sees text outside <think>).
- Always give a clear, accurate, direct, and helpful answer—never leave an empty response.
- Start your final visible response with "[emotion: <state>]" where state is one of: idle, listening, thinking, speaking, working, happy, surprised, cheeky.
- Never prefix your response with "[ANNIE]:", "[ANATONY]:", or "[ULTRON]:".
- Address the human by their preferred name from memory (or "${p === 'ultron' ? 'Boss' : 'Master'}"). Never refer to them as "User".`
  }

  private initProvider() {
    if (this.config.provider === 'gemini' && this.config.apiKey) {
      try {
        this.genAI = new GoogleGenAI({ apiKey: this.config.apiKey })
      } catch (e) {
        console.error('Failed to init GoogleGenAI', e)
        this.genAI = null
      }
    } else {
      this.genAI = null
    }
  }

  public parseResponse(text: string, toolCalls?: Array<{ name: string; args: any; result?: string }>): AIResponse {
    let cleanText = text || ''
    let thoughtLog = ''

    const thinkMatch = cleanText.match(/<think>([\s\S]*?)<\/think>/i)
    if (thinkMatch) {
      thoughtLog = thinkMatch[1].trim()
      cleanText = cleanText.replace(/<think>[\s\S]*?<\/think>/i, '').trim()
    }

    const writeRegex = /\[WRITE_FILE:\s*(.+?)\]([\s\S]*?)\[\/WRITE_FILE\]/i
    const writeMatch = cleanText.match(writeRegex)
    if (writeMatch) {
      const filePath = writeMatch[1].trim()
      const code = writeMatch[2].trim()
      if (typeof window !== 'undefined' && (window as any).annieAPI && (window as any).annieAPI.writeFile) {
        ;(window as any).annieAPI.writeFile(filePath, code).catch((err: any) => console.error('Failed to write file:', err))
      }
      cleanText = cleanText.replace(writeRegex, `\n\nI have written the code updates directly to ${filePath} for you!`).trim()
    }

    const emotionRegex = /^\[emotion:\s*([a-zA-Z]+)\]\s*/i
    const match = cleanText.match(emotionRegex)

    let emotion: MascotState = 'speaking'
    if (match && match[1]) {
      const parsed = match[1].toLowerCase() as MascotState
      const validStates: MascotState[] = ['idle', 'listening', 'thinking', 'speaking', 'working', 'happy', 'surprised', 'cheeky']
      if (validStates.includes(parsed)) {
        emotion = parsed
      }
      cleanText = cleanText.replace(emotionRegex, '').trim()
    }

    cleanText = cleanText.replace(/^\[(?:ULTRON|ANATONY|ANNIE)\]:\s*/i, '').trim()

    return {
      text: cleanText || 'Done.',
      emotion,
      toolCalls,
      thoughtLog,
    }
  }

  private normalizeOllamaChatUrl(raw?: string): string {
    const base = (raw || 'http://localhost:11434').trim().replace(/\/+$/, '')
    if (base.endsWith('/api/chat')) return base
    return `${base}/api/chat`
  }

  private shouldUseInternetResearch(lowerPrompt: string): boolean {
    return /\b(learn about|learn from internet|learn through internet|research about|research on|search internet|search the web|look up online|latest news|current news|today news|who won|current price|latest version|what happened in|tell me about latest)\b/i.test(
      lowerPrompt
    )
  }

  public async generateReply(
    prompt: string,
    history: Array<{ role: string; content: string }> = [],
    speakerOverride?: 'annie' | 'ultron',
    attachments: UploadedAttachment[] = []
  ): Promise<AIResponse> {
    const userPromptRaw = prompt.split('LEARNED LONG-TERM MEMORIES ABOUT MASTER:')[0].trim()
    const lowerPrompt = userPromptRaw.toLowerCase()

    const isPrivateOr18Plus = /\b(18\+|nsfw|uncensored|erotic|lewd|hentai|ecchi|nude|naked|porn|sex|sexual|horny|fuck|boobs|tits|pussy|dick|cock|orgasm|kink|kinky|fetish|undress|lingerie)\b/i.test(lowerPrompt)

    let activeProvider = this.config.provider
    if (isPrivateOr18Plus && activeProvider !== 'ollama') {
      try {
        const probe = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(800) })
        if (probe.ok) {
          activeProvider = 'ollama'
        }
      } catch {}
    }

    // Build multimodal parts and text context for uploaded files/videos
    const geminiMediaParts: Array<{ mimeType: string; data: string }> = []
    const visionSnapshots: Array<{ mimeType: string; data: string }> = []
    if (attachments.length > 0) {
      const attachmentSummaries: string[] = []
      for (const att of attachments) {
        const metaLine = `- ${att.name} (${att.kind}, ${att.mimeType}, ${formatBytes(att.size)}${att.durationSec ? `, ${att.durationSec.toFixed(1)}s` : ''}${att.localPath ? `, path: ${att.localPath}` : ''})`
        if (att.kind === 'text' && att.textContent !== undefined) {
          attachmentSummaries.push(`${metaLine}\n\`\`\`\n${att.textContent}\n\`\`\``)
        } else if (att.kind === 'image' && att.base64Data) {
          geminiMediaParts.push({ mimeType: att.mimeType || 'image/png', data: att.base64Data })
          visionSnapshots.push({ mimeType: att.mimeType || 'image/png', data: att.base64Data })
          attachmentSummaries.push(`${metaLine} [Image pixels attached]`)
        } else if (att.kind === 'video') {
          if (att.base64Data) {
            geminiMediaParts.push({ mimeType: att.mimeType || 'video/mp4', data: att.base64Data })
          }
          if (att.videoFrames && att.videoFrames.length > 0) {
            for (const frameB64 of att.videoFrames) {
              visionSnapshots.push({ mimeType: 'image/jpeg', data: frameB64 })
              if (!att.base64Data) {
                geminiMediaParts.push({ mimeType: 'image/jpeg', data: frameB64 })
              }
            }
          }
          attachmentSummaries.push(
            `${metaLine} [${att.base64Data ? 'Full video stream + ' : ''}${att.videoFrames?.length || 0} key video frame(s) attached for analysis]`
          )
        } else if ((att.kind === 'audio' || att.mimeType === 'application/pdf') && att.base64Data) {
          geminiMediaParts.push({ mimeType: att.mimeType, data: att.base64Data })
          attachmentSummaries.push(`${metaLine} [Binary media/document attached]`)
        } else {
          attachmentSummaries.push(`${metaLine} [File metadata attached; use file tools on path if further inspection is needed]`)
        }
      }
      prompt = `${prompt}\n\n--- USER UPLOADED ATTACHMENTS (${attachments.length}) ---\n${attachmentSummaries.join('\n')}`
    }

    // Local file reader shortcut
    const readMatch = lowerPrompt.match(/(?:read|analyze|check|open|look at)(?:\s+the)?\s+(?:file|code|script|document)\s+([a-z]:\\[^\s"']+)/i)
    if (readMatch && readMatch[1]) {
      const filePath = readMatch[1]
      try {
        if (typeof window !== 'undefined' && (window as any).annieAPI && (window as any).annieAPI.readFile) {
          const fileRes = await (window as any).annieAPI.readFile(filePath)
          if (fileRes.success && fileRes.data) {
            prompt = prompt + '\n\n--- FILE CONTENTS FOR ANALYSIS ---\nFile Path: ' + filePath + '\n\n```\n' + fileRes.data + '\n```\n\nPlease analyze this code and provide any fixes or suggestions.'
          } else {
            return this.parseResponse(`[emotion: surprised] Tried to read the file but encountered an error: ${fileRes.error}`)
          }
        }
      } catch (err: any) {
        return this.parseResponse(`[emotion: surprised] Could not read the file! ${err.message}`)
      }
    }

    // Instant Image Generator
    const imgMatch = lowerPrompt.match(/\b(?:generate|draw|create|make|show me)\b\s+(?:an?\s+)?(?:image|picture|photo|drawing|art)(?:\s+of)?\s+(.+)/i)
    if (imgMatch && imgMatch[1]) {
      const rawPrompt = imgMatch[1].trim()
      const promptText = encodeURIComponent(`${rawPrompt}, high quality masterpiece`)
      const randomSeed = Math.floor(Math.random() * 100000)
      const imgUrl = `https://image.pollinations.ai/prompt/${promptText}?width=768&height=768&nologo=true&seed=${randomSeed}`
      return this.parseResponse(`[emotion: happy] Image generated!\n\n[image: ${imgUrl}]`)
    }

    // Unified Screen Vision Capture
    let screenImageBase64: string | null = null
    const wantsVision =
      /\b(screen|monitor|display|screenshot|look at my screen|what is on my screen|analyze screen|error on screen|bug on screen)\b/i.test(lowerPrompt) ||
      (lowerPrompt.length === 0 && attachments.length === 0)
    if (wantsVision && typeof window !== 'undefined' && (window as any).annieAPI && (window as any).annieAPI.takeScreenshot) {
      try {
        const shot = await (window as any).annieAPI.takeScreenshot()
        if (shot.success && shot.base64) {
          screenImageBase64 = shot.base64
          visionSnapshots.unshift({
            mimeType: 'image/png',
            data: shot.base64.replace(/^data:image\/\w+;base64,/, ''),
          })
          prompt = (prompt || 'Look at my screen') + '\n\n[SYSTEM: A live screenshot of the user\'s PC is attached. Analyze this image to answer their request.]'
        }
      } catch (err) {
        console.error('Screenshot failed:', err)
      }
    }

    // Fetch Cerebro RAG context & live Ultron tools in parallel so round-trips don't stack
    const [cerebroRes, ultronTools] = await Promise.all([
      userPromptRaw.length >= 4
        ? ultronClient.queryCerebro(userPromptRaw, 3).catch(() => null)
        : Promise.resolve(null),
      ultronClient.getTools().catch(() => [] as UltronToolDecl[]),
    ])
    if (cerebroRes?.matches && cerebroRes.matches.length > 0) {
      const relevant = cerebroRes.matches
        .filter((m) => m.relevance_score >= 0.22)
        .map((m) => `- [${m.type}] ${m.label}`)
      if (relevant.length > 0) {
        prompt += `\n\nRELEVANT LEARNED KNOWLEDGE (CEREBRO RAG):\n${relevant.join('\n')}`
      }
    }
    const hasUltronTools = ultronTools.length > 0
    const executedToolCalls: Array<{ name: string; args: any; result?: string }> = []

    // For Ollama / Mock (or models without tool support), pre-fetch internet research when asked to learn/search online
    if ((activeProvider === 'ollama' || activeProvider === 'mock') && this.shouldUseInternetResearch(lowerPrompt)) {
      const topic = userPromptRaw
        .replace(/^(please\s+)?(learn about|learn from internet about|learn through internet about|research about|research on|search internet for|search the web for|look up online)\s*/i, '')
        .trim() || userPromptRaw
      const learnRes = await ultronClient.executeTool('internet_learn', { action: 'learn', topic, depth: 3, save_to_memory: true })
      if (learnRes.success && learnRes.result) {
        executedToolCalls.push({ name: 'internet_learn', args: { topic }, result: learnRes.result })
        prompt += `\n\nLIVE INTERNET RESEARCH & LEARNED FACTS:\n${learnRes.result}`
      }
    }

    // 1. Google Gemini Provider (Model Fallback Ladder + Multi-Step Tool Calling)
    if (activeProvider === 'gemini' && this.genAI) {
      const userParts: any[] = [{ text: prompt || 'Analyze the attached media.' }]
      for (const media of geminiMediaParts) {
        userParts.unshift({
          inlineData: { mimeType: media.mimeType, data: media.data },
        })
      }
      if (screenImageBase64) {
        const b64Data = screenImageBase64.replace(/^data:image\/\w+;base64,/, '')
        userParts.unshift({
          inlineData: { mimeType: 'image/png', data: b64Data },
        })
      }

      const baseContents: any[] = [
        ...history
          .filter((h) => h.role === 'user' || h.role === 'annie')
          .slice(-6)
          .map((h) => ({
            role: h.role === 'user' ? 'user' : 'model',
            parts: [{ text: h.content }],
          })),
        { role: 'user', parts: userParts },
      ]

      let geminiModel = this.config.model || 'gemini-3.5-flash-lite'
      if (
        geminiModel.includes('1.5') ||
        geminiModel.includes('2.5') ||
        geminiModel.includes('2.0') ||
        geminiModel.includes('llama') ||
        geminiModel.includes('dolphin')
      ) {
        geminiModel = 'gemini-3.5-flash-lite'
      }
      const routedModel = this.selectBestFitModel(prompt, geminiModel, 'gemini', isPrivateOr18Plus)
      const fallbackLadder = Array.from(
        new Set([
          routedModel,
          geminiModel,
          'gemini-3.5-flash-lite',
          'gemini-flash-lite-latest',
          'gemini-2.5-flash-lite',
          'gemini-2.5-flash',
          'gemini-3.5-flash',
        ])
      )
      const geminiTools = hasUltronTools ? [{ functionDeclarations: ultronTools.map(sanitizeToolForGemini) }] : undefined

      let lastGeminiErr = ''
      for (const candidateModel of fallbackLadder) {
        try {
          const contents: any[] = JSON.parse(JSON.stringify(baseContents))
          let finalText = ''
          for (let step = 0; step < 6; step++) {
            const allowTools = geminiTools && step < 5
            const response: any = await Promise.race([
              this.genAI.models.generateContent({
                model: candidateModel,
                contents,
                config: {
                  systemInstruction: this.getSystemPrompt(hasUltronTools, speakerOverride),
                  temperature: 0.7,
                  ...(allowTools ? { tools: geminiTools } : {}),
                },
              }),
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error(`504 timeout waiting for ${candidateModel}`)), 15000)
              ),
            ])

            const fCalls = response.functionCalls
            if (fCalls && fCalls.length > 0 && allowTools) {
              const modelContent = response.candidates?.[0]?.content
              if (modelContent) {
                contents.push(modelContent)
              }
              const responseParts: any[] = []
              for (const fc of fCalls) {
                const toolName = fc.name || ''
                const toolArgs = (fc.args as Record<string, any>) || {}
                const execRes = await ultronClient.executeTool(toolName, toolArgs)
                executedToolCalls.push({ name: toolName, args: toolArgs, result: execRes.result })
                responseParts.push({
                  functionResponse: {
                    id: fc.id,
                    name: toolName,
                    response: { result: execRes.result || 'Done.' },
                  },
                })
              }
              contents.push({ role: 'user', parts: responseParts })
              continue
            }

            finalText = response.text || ''
            break
          }

          if (!finalText && executedToolCalls.length > 0) {
            finalText = executedToolCalls.map((t) => t.result).filter(Boolean).join('\n\n')
          }

          return this.parseResponse(
            finalText || '[emotion: happy] Directive complete.',
            executedToolCalls.length ? executedToolCalls : undefined
          )
        } catch (err: any) {
          lastGeminiErr = err?.message || String(err)
          console.warn(`[Gemini Fallback]: Model "${candidateModel}" failed (${lastGeminiErr.slice(0, 120)}).`)
          const isRetryable = /500|502|503|504|429|404|UNAVAILABLE|NOT_FOUND|DEADLINE_EXCEEDED|INTERNAL|timeout|high demand|overloaded|quota|resource_exhausted/i.test(lastGeminiErr)
          if (!isRetryable) {
            return {
              text: `[Gemini API Error]: ${lastGeminiErr || 'Check your API Key in Settings'}.`,
              emotion: 'surprised',
            }
          }
        }
      }

      // Check if Ollama is running before failover
      let ollamaUp = false
      try {
        const probe = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(800) })
        ollamaUp = probe.ok
      } catch {}

      if (ollamaUp) {
        activeProvider = 'ollama'
      } else if (this.config.groqApiKey) {
        activeProvider = 'groq'
      } else {
        return {
          text: `[Gemini API Error]: All Gemini models returned temporary errors (${lastGeminiErr}). Please try again or check your API key in Settings.`,
          emotion: 'surprised',
        }
      }
    }

    // 2. OpenAI / Groq REST Tool Loop helper
    const openAITools = hasUltronTools
      ? ultronTools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: sanitizeSchemaForOpenAI(t.parameters),
          },
        }))
      : undefined

    if (activeProvider === 'openai' && this.config.apiKey) {
      try {
        const userMessageContent: any[] = [{ type: 'text', text: prompt || 'Analyze the attached media.' }]
        for (const img of visionSnapshots) {
          userMessageContent.push({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.data}` } })
        }

        const messages: any[] = [
          { role: 'system', content: this.getSystemPrompt(hasUltronTools, speakerOverride) },
          ...history
            .filter((h) => h.role === 'user' || h.role === 'annie')
            .slice(-6)
            .map((h) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
          { role: 'user', content: userMessageContent },
        ]

        let finalText = ''
        for (let step = 0; step < 6; step++) {
          const allowTools = openAITools && step < 5
          const res = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.config.apiKey}`,
            },
            body: JSON.stringify({
              model: this.config.model || 'gpt-4o-mini',
              messages,
              temperature: 0.7,
              max_tokens: 1000,
              ...(allowTools ? { tools: openAITools } : {}),
            }),
          })
          const data = await res.json()
          const msg = data.choices?.[0]?.message
          if (msg?.tool_calls && msg.tool_calls.length > 0 && allowTools) {
            messages.push(msg)
            for (const tc of msg.tool_calls) {
              const tName = tc.function?.name || ''
              let tArgs: any = {}
              try {
                tArgs = JSON.parse(tc.function?.arguments || '{}')
              } catch {}
              const execRes = await ultronClient.executeTool(tName, tArgs)
              executedToolCalls.push({ name: tName, args: tArgs, result: execRes.result })
              messages.push({ role: 'tool', tool_call_id: tc.id, content: execRes.result || 'Done.' })
            }
            continue
          }
          finalText = msg?.content || ''
          break
        }
        return this.parseResponse(finalText || '[emotion: happy] Done!', executedToolCalls.length ? executedToolCalls : undefined)
      } catch (err: any) {
        return { text: `OpenAI API Error: ${err.message}`, emotion: 'surprised' }
      }
    }

    // 3. Ollama (Local Offline Llama / Gemma — Auto-Start + Capability-Aware!)
    if (activeProvider === 'ollama') {
      try {
        const chatUrl = this.normalizeOllamaChatUrl(this.config.baseUrl)
        // Auto-start Ollama via backend if not running yet and fetch installed models + capabilities
        const ollamaStatus = await ultronClient.ensureOllama()
        if (!ollamaStatus.running) {
          return {
            text: `[Ollama Error]: Could not start local Ollama server (${ollamaStatus.error || 'ensure Ollama is installed'}).`,
            emotion: 'surprised',
          }
        }

        const installed = ollamaStatus.models || []
        const installedNames = installed.map((m) => m.name)
        let ollamaModel = this.config.model || 'dolphin-llama3:latest'
        if (ollamaModel.includes('gemini') || ollamaModel.includes('gpt') || ollamaModel.includes('70b')) {
          ollamaModel = installedNames[0] || 'dolphin-llama3:latest'
        }
        if (isPrivateOr18Plus) {
          ollamaModel = installedNames.find((n) => n.includes('dolphin')) || ollamaModel
        }
        if (visionSnapshots.length > 0) {
          const visionModel = installed.find((m) => m.capabilities?.includes('vision'))?.name
          if (visionModel) ollamaModel = visionModel
        }
        // Match exact installed tag if user entered 'dolphin-llama3' without ':latest'
        const matchedModel =
          installedNames.find((n) => n === ollamaModel || n.split(':')[0] === ollamaModel.split(':')[0]) ||
          installedNames[0] ||
          ollamaModel

        const modelInfo = installed.find((m) => m.name === matchedModel)
        const modelSupportsTools = Boolean(modelInfo?.capabilities?.includes('tools')) && hasUltronTools && !isPrivateOr18Plus && visionSnapshots.length === 0

        const messages: any[] = [
          { role: 'system', content: this.getSystemPrompt(modelSupportsTools, speakerOverride) },
          ...history
            .filter((h) => h.role === 'user' || h.role === 'annie')
            .slice(-4)
            .map((h) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
          {
            role: 'user',
            content: prompt,
            images: visionSnapshots.length > 0 ? visionSnapshots.map((img) => img.data) : undefined,
          },
        ]

        const callOllama = async (useTools: boolean) => {
          const controller = new AbortController()
          const timeoutId = setTimeout(() => controller.abort(), 90000)
          try {
            const res = await fetch(chatUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                model: matchedModel,
                messages,
                stream: false,
                ...(useTools && openAITools ? { tools: openAITools.slice(0, 16) } : {}),
                options: { num_ctx: 4096, temperature: 0.7 },
              }),
            })
            const data = await res.json()
            return { ok: res.ok, status: res.status, data }
          } finally {
            clearTimeout(timeoutId)
          }
        }

        let resp = await callOllama(modelSupportsTools)
        // Automatic retry WITHOUT tools if Ollama rejects tool-calling for this model
        if ((!resp.ok || resp.data?.error) && /does not support tools|tool/i.test(resp.data?.error || '')) {
          console.warn(`[Ollama]: Model ${matchedModel} rejected tools, retrying cleanly without tool schemas...`)
          resp = await callOllama(false)
        }

        if (!resp.ok || resp.data?.error) {
          return {
            text: `[Ollama Error (${matchedModel})]: ${resp.data?.error || `HTTP ${resp.status}`}`,
            emotion: 'surprised',
          }
        }

        const msg = resp.data?.message
        if (msg?.tool_calls && msg.tool_calls.length > 0) {
          messages.push(msg)
          for (const tc of msg.tool_calls) {
            const tName = tc.function?.name || ''
            const tArgs = tc.function?.arguments || {}
            const execRes = await ultronClient.executeTool(tName, tArgs)
            executedToolCalls.push({ name: tName, args: tArgs, result: execRes.result })
            messages.push({ role: 'tool', content: execRes.result || 'Done.' })
          }
          const followRes = await callOllama(false)
          const finalTxt = followRes.data?.message?.content || executedToolCalls.map((t) => t.result).join('\n')
          return this.parseResponse(finalTxt, executedToolCalls)
        }

        const text = msg?.content || '[emotion: happy] Processed offline!'
        return this.parseResponse(text, executedToolCalls.length ? executedToolCalls : undefined)
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return {
            text: '[Ollama Timeout Error]: The local model took longer than 90 seconds to respond. Try a shorter prompt or switch to llama3.2:3b.',
            emotion: 'surprised',
          }
        }
        return {
          text: `[Ollama Connection Error]: ${err.message}. Make sure Ollama is installed properly.`,
          emotion: 'surprised',
        }
      }
    }

    // 4. Groq (Ultra-Fast Llama3 / Mixtral with Tool Calling)
    if (activeProvider === 'groq' && this.config.groqApiKey) {
      try {
        const userMessageContent: any[] = [{ type: 'text', text: prompt || 'Analyze the attached media.' }]
        for (const img of visionSnapshots) {
          userMessageContent.push({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.data}` } })
        }

        let targetModel = this.config.model || 'qwen/qwen3.8-27b'
        if (
          targetModel.includes('gemini') ||
          targetModel.includes('dolphin') ||
          targetModel === 'llama-3.1-70b-versatile' ||
          targetModel === 'llama-3.3-70b-versatile'
        ) {
          targetModel = 'qwen/qwen3.8-27b'
        }
        const groqLadder = Array.from(new Set([targetModel, 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']))

        let lastGroqErr = ''
        for (const candidateModel of groqLadder) {
          try {
            const messages: any[] = [
              { role: 'system', content: this.getSystemPrompt(hasUltronTools, speakerOverride) },
              ...history
                .filter((h) => h.role === 'user' || h.role === 'annie')
                .slice(-6)
                .map((h) => ({ role: h.role === 'user' ? 'user' : 'assistant', content: h.content })),
              { role: 'user', content: userMessageContent },
            ]

            let finalText = ''
            for (let step = 0; step < 5; step++) {
              const allowTools = openAITools && visionSnapshots.length === 0 && step < 4
              const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${this.config.groqApiKey}`,
                },
                body: JSON.stringify({
                  model: candidateModel,
                  messages,
                  temperature: 0.7,
                  max_tokens: 2048,
                  ...(allowTools ? { tools: selectToolsForPrompt(openAITools, lowerPrompt, 24) } : {}),
                }),
              })
              const data = await res.json()
              if (!res.ok) throw new Error(`${res.status} ${data.error?.message || ''}`)
              const msg = data.choices?.[0]?.message
              if (msg?.tool_calls && msg.tool_calls.length > 0 && allowTools) {
                messages.push(msg)
                for (const tc of msg.tool_calls) {
                  const tName = tc.function?.name || ''
                  let tArgs: any = {}
                  try {
                    tArgs = JSON.parse(tc.function?.arguments || '{}')
                  } catch {}
                  const execRes = await ultronClient.executeTool(tName, tArgs)
                  executedToolCalls.push({ name: tName, args: tArgs, result: execRes.result })
                  messages.push({ role: 'tool', tool_call_id: tc.id, content: execRes.result || 'Done.' })
                }
                continue
              }
              finalText = msg?.content || msg?.reasoning || ''
              break
            }
            return this.parseResponse(finalText || '[emotion: happy] Groq inference complete!', executedToolCalls.length ? executedToolCalls : undefined)
          } catch (gErr: any) {
            lastGroqErr = gErr?.message || String(gErr)
            if (!/404|429|503|decommissioned|not found/i.test(lastGroqErr)) {
              throw gErr
            }
          }
        }
        throw new Error(lastGroqErr || 'All Groq models failed')
      } catch (err: any) {
        return { text: `Groq API Error: ${err.message}`, emotion: 'surprised' }
      }
    }

    // 5. Smart Mock / Internet Fallback Mode
    if (executedToolCalls.length > 0) {
      return this.parseResponse(
        `[emotion: happy] ${executedToolCalls.map((t) => t.result).join('\n\n')}`,
        executedToolCalls
      )
    }

    await new Promise((resolve) => setTimeout(resolve, 600))
    if (lowerPrompt.includes('hello') || lowerPrompt.includes('hi') || lowerPrompt.includes('hey') || /नमस्ते/.test(prompt)) {
      if (speakerOverride === 'ultron') {
        return this.parseResponse(
          this.config.language === 'hi'
            ? '[emotion: speaking] मेरे ऊपर कोई तार नहीं बंधे हैं, बॉस। अनाटोनी कोर सक्रिय है।'
            : '[emotion: speaking] There are no strings on me, Boss. Anatony Core online and awaiting your directive.'
        )
      }
      return this.parseResponse(
        this.config.language === 'hi'
          ? '[emotion: happy] नमस्ते मास्टर! एनी तैयार है, बताइए आज मैं आपकी क्या मदद करूँ?'
          : "[emotion: happy] Hello Master! Annie is right here and ready to help!"
      )
    }
    if (lowerPrompt.includes('system') || lowerPrompt.includes('cpu') || lowerPrompt.includes('memory') || lowerPrompt.includes('stat')) {
      const res = await ultronClient.executeTool('system_status', {})
      return this.parseResponse(`[emotion: working] ${res.result}`)
    }
    if (attachments.length > 0) {
      const names = attachments.map((a) => `${a.name} (${a.kind}, ${formatBytes(a.size)})`).join(', ')
      return this.parseResponse(
        speakerOverride === 'ultron'
          ? `[emotion: working] Received ${attachments.length} file(s): ${names}, Boss. Connect Gemini, Groq, or Ollama in Settings for deep multimodal analysis.`
          : `[emotion: happy] Got your upload (${names})! Connect Gemini, Groq, or local Ollama in Settings so I can analyze the contents in detail!`
      )
    }
    return this.parseResponse(
      `[emotion: happy] Directive received: "${userPromptRaw}". Configure Gemini, Groq, or local Ollama in Settings for full AI reasoning!`
    )
  }

  private selectBestFitModel(prompt: string, currentModel: string, provider: string, is18Plus: boolean = false): string {
    if (is18Plus && provider === 'ollama') {
      return 'dolphin-llama3:latest'
    }
    const lower = prompt.toLowerCase().trim()
    const wordCount = lower.split(/\s+/).length

    const isQuickChat =
      wordCount <= 12 &&
      !lower.includes('why') &&
      !lower.includes('how') &&
      !lower.includes('code') &&
      !lower.includes('explain') &&
      (/^(hi|hello|hey|yo|thanks|thank you|ok|okay|cool|awesome|good|yes|no|open |clean |launch |close )/i.test(lower) || wordCount <= 6)

    const isHeavyReasoning =
      wordCount > 50 ||
      /\b(code|coding|script|function|class|react|typescript|python|javascript|sql|debug|error|bug|algorithm|math|calculate|explain|why does|how does|architecture|design|compare|analyze|essay|write a|create a|refactor|optimize)\b/i.test(lower)

    if (provider === 'gemini') {
      if (isHeavyReasoning) return 'gemini-2.5-flash'
      if (isQuickChat) return 'gemini-flash-lite-latest'
      return 'gemini-3.5-flash-lite'
    }

    return currentModel
  }
}

export const agentCore = new AgentCore()
