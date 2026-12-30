import { ultronClient } from '../ultron/ultronClient'
import { voiceEngine } from '../voice/voiceEngine'

export class PCSkills {
  /**
   * Scans user input for PC automation commands and executes the corresponding native tool via IPC.
   */
  public async executeIfRequested(text: string): Promise<{ executed: boolean; result: string; skillName?: string }> {
    if (typeof window === 'undefined' || !window.annieAPI) {
      return { executed: false, result: '' }
    }

    const lower = text.toLowerCase().trim()

    // Guard: If prompt is a question, research/learn request, or coding request, let AI Brain handle it!
    const isQuestionOrCode = /\b(how to|why|what is|who is|when|where|which|learn|research|summarize|tell me|answer|meaning|latest|news|write a|create a|program|script|code|explain|difference|function|class|array|loop|error|bug|install|duplicate|algorithm|syntax)\b/i.test(lower)

    // 1. Organize Folder Skill
    if (!isQuestionOrCode && /\b(organize|clean up|sort out|clean)\b/i.test(lower) && /\b(downloads|files|folder|desktop)\b/i.test(lower)) {
      try {
        const res = await window.annieAPI.organizeFolder()
        return { executed: true, result: res.message, skillName: 'File Organizer' }
      } catch (err: any) {
        return { executed: true, result: `Failed to organize folder: ${err.message}`, skillName: 'File Organizer' }
      }
    }

    // 2. Direct Browser / Platform Shortcut (only when explicitly opening a URL or platform search, NOT AI research!)
    const hasPlatformPreposition = /\b(on|in|for|from|at)\s+(youtube|yt|github|gh|reddit)\b/i.test(lower) || /\b(youtube|yt|github|gh|reddit)\s+(search|videos?|results?)\b/i.test(lower)
    const isExplicitBrowser = /^(please )?(open url|go to website|visit web|open http|browse to|google)\s+/i.test(lower) || /^https?:\/\/[^\s]+/i.test(lower) || /^www\.[^\s]+/i.test(lower)
    if (!isQuestionOrCode && (isExplicitBrowser || hasPlatformPreposition)) {
      try {
        let url = 'https://google.com'
        let platformName = 'Google Search'
        let displayQuery = ''

        const cleanSearchQuery = (input: string, platform: string) => {
          let q = input
          q = q.replace(/^(please|can you|could you|would you|show me|search for|search|find|google for|google|look up|open url|go to website|visit web|open http|browse to)\b/ig, ' ')
          const wordsToRemove = [platform, 'youtube', 'yt', 'github', 'gh', 'reddit', 'google', 'on', 'for', 'in', 'at', 'from', 'about', 'videos', 'video', 'results', 'of', 'please', 'show', 'me', 'search', 'find']
          for (const w of wordsToRemove) {
            q = q.replace(new RegExp(`\\b${w}\\b`, 'ig'), ' ')
          }
          return q.replace(/\s+/g, ' ').trim() || 'anime'
        }

        const urlMatch = text.match(/(https?:\/\/[^\s]+|www\.[^\s]+)/i)
        if (urlMatch) {
          url = urlMatch[0].startsWith('http') ? urlMatch[0] : `https://${urlMatch[0]}`
          platformName = 'Web Browser'
        } else if (/\b(youtube|yt)\b/i.test(lower)) {
          displayQuery = cleanSearchQuery(text, 'youtube')
          url = `https://www.youtube.com/results?search_query=${encodeURIComponent(displayQuery)}`
          platformName = 'YouTube Search'
        } else if (/\b(github|gh)\b/i.test(lower)) {
          displayQuery = cleanSearchQuery(text, 'github')
          url = `https://github.com/search?q=${encodeURIComponent(displayQuery)}`
          platformName = 'GitHub Search'
        } else if (/\b(reddit)\b/i.test(lower)) {
          displayQuery = cleanSearchQuery(text, 'reddit')
          url = `https://www.reddit.com/search/?q=${encodeURIComponent(displayQuery)}`
          platformName = 'Reddit Search'
        } else {
          displayQuery = cleanSearchQuery(text, 'google')
          url = `https://www.google.com/search?q=${encodeURIComponent(displayQuery)}`
          platformName = 'Google Search'
        }

        await window.annieAPI.openUrl(url)
        const msg = displayQuery 
          ? `[emotion: happy] I searched ${platformName.replace(' Search', '')} for "${displayQuery}" and opened the results in your web browser!` 
          : `[emotion: happy] Opened webpage: ${url}`
        return { executed: true, result: msg, skillName: platformName }
      } catch (err: any) {
        return { executed: true, result: `Failed to open web: ${err.message}`, skillName: 'Web Browser' }
      }
    }

    // 3. AI Art & Image Studio Skill (Pollinations.ai Free FLUX Engine)
    if (!isQuestionOrCode && /\b(generate image|generate picture|create image|create picture|draw me a|draw a picture|paint a|image of)\b/i.test(lower)) {
      const promptMatch = text.match(/(?:generate image of|generate picture of|create picture of|create image of|draw me a|draw a picture of|image of)\s+(.+)$/i)
      const prompt = promptMatch ? promptMatch[1].trim() : text.replace(/.*(generate image|draw|create picture|create image|image of)\s*/i, '').trim() || 'gorgeous anime girl under starry night sky'
      const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true&model=flux`
      try {
        await window.annieAPI.openUrl(imageUrl)
        return { 
          executed: true, 
          result: `[emotion: happy] I generated your 1024x1024 artwork for "${prompt}" using the FLUX AI engine and opened it in your web browser! You can right-click to save it as your wallpaper. Link: ${imageUrl}`, 
          skillName: 'AI Art & Image Studio' 
        }
      } catch (err: any) {
        return { executed: true, result: `Generated image URL: ${imageUrl}`, skillName: 'AI Art & Image Studio' }
      }
    }

    // 4. Direct Phone Control (ADB Automation Skill)
    if (!isQuestionOrCode && /\b(phone|adb|android)\b/i.test(lower)) {
      if (/\b(battery|status|connected)\b/i.test(lower)) {
        try {
          const res = await window.annieAPI.getAdbStatus()
          return { executed: true, result: `Phone Status: ${res.model} - Battery: ${res.battery}. ${res.message}`, skillName: 'Phone Controller (ADB)' }
        } catch (err: any) {
          return { executed: true, result: `Failed to check phone status: ${err.message}`, skillName: 'Phone Controller (ADB)' }
        }
      }
      if (/\b(lock|sleep)\b/i.test(lower)) {
        const res = await window.annieAPI.executeAdbCommand('lock')
        return { executed: true, result: res.message, skillName: 'Phone Controller (ADB)' }
      }
      if (/\b(unlock|wake)\b/i.test(lower)) {
        const res = await window.annieAPI.executeAdbCommand('unlock')
        return { executed: true, result: res.message, skillName: 'Phone Controller (ADB)' }
      }
      if (/\b(home)\b/i.test(lower)) {
        const res = await window.annieAPI.executeAdbCommand('home')
        return { executed: true, result: res.message, skillName: 'Phone Controller (ADB)' }
      }
      if (/\b(back)\b/i.test(lower)) {
        const res = await window.annieAPI.executeAdbCommand('back')
        return { executed: true, result: res.message, skillName: 'Phone Controller (ADB)' }
      }
      if (/\b(open|launch|start)\b/i.test(lower)) {
        const match = text.match(/(open|launch|start)\s+([a-z0-9\s]+?)(?:\s+on|\s+in|\s+my|\s+phone|\s*)$/i)
        const appName = match ? match[2].replace(/on phone|my phone|phone/i, '').trim() : 'settings'
        const res = await window.annieAPI.executeAdbCommand('launch-app', appName)
        return { executed: true, result: res.message, skillName: 'Phone Controller (ADB)' }
      }
    }

    // 5. Hide / Sleep Command (explicit self-hide only so general queries with "hide" stay in chat)
    if (!isQuestionOrCode && /\b(go to sleep|hide yourself|hide annie|hide ultron|hide window|disappear|sleep mode|minimize window|close window)\b/i.test(lower)) {
      try {
        await window.annieAPI.closeWindow()
        return { executed: true, result: `[emotion: idle] Going into stealth mode, Master! Call me if you need me!`, skillName: 'Stealth Mode' }
      } catch (err: any) {
        return { executed: true, result: `Failed to hide: ${err.message}`, skillName: 'Stealth Mode' }
      }
    }

    // 6. Launch Windows App or Website Skill
    let cleanLauncherText = lower.replace(/[.,!?]/g, '').replace(/\s+(in my pc|on my pc|in pc|on pc|on computer|in computer)$/i, '')
    const isExplicitLaunchCommand = /^(?:can you |could you |please |hey |annie |ultron )?(?:open|launch|start|run app|start app)\s+([a-z0-9\-\s]{2,25})$/i.test(cleanLauncherText)

    if (!isQuestionOrCode && isExplicitLaunchCommand) {
      const match = cleanLauncherText.match(/(?:open|launch|start|run app|start app)\s+([a-z0-9\-\s]+?)(?:\s+please|\s+now|\s*)$/i)
      let appName = match ? match[1].trim() : cleanLauncherText.replace(/.*(open|launch|start|run app|start app)\s+/i, '').trim()
      if (/\b(learning|talking|thinking|research|reading|writing|discussion|about|with|from|working|listening|speaking|file|video|uploaded|upload|chat|audio|image|document)\b/i.test(appName)) {
        appName = ''
      }
      
      if (appName === 'settings') appName = 'ms-settings:'
      
      if (appName) {
        const webMap: Record<string, string> = {
          youtube: 'https://www.youtube.com',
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
        const lowerApp = appName.toLowerCase()
        if (webMap[lowerApp] || lowerApp.includes('.com') || lowerApp.includes('.org') || lowerApp.includes('.net') || lowerApp.includes('.io') || lowerApp.includes('.ai') || lowerApp.startsWith('http')) {
          const url = webMap[lowerApp] || (lowerApp.startsWith('http') ? appName : `https://${appName}`)
          try {
            await window.annieAPI.openUrl(url)
            return { executed: true, result: `[emotion: happy] I opened ${appName} in your web browser!`, skillName: 'Web Browser' }
          } catch (err: any) {
            return { executed: true, result: `Failed to open website: ${err.message}`, skillName: 'Web Browser' }
          }
        }

        try {
          const res = await window.annieAPI.launchApp(appName)
          return { executed: true, result: res.message, skillName: 'App Launcher' }
        } catch (err: any) {
          return { executed: true, result: `Failed to launch app: ${err.message}`, skillName: 'App Launcher' }
        }
      }
    }

    // --- JARVIS AI CORE FEATURES ---

    // A. Time & Date (English + Hindi/Hinglish)
    if (/\b(what time is it|current time|tell me the time|what is the time|time kya hai|samay kya|kitne baje)\b/i.test(lower) || /(?:समय क्या|टाइम क्या|कितने बजे)/.test(text)) {
      const now = new Date()
      const isHi = /(?:समय|टाइम|बजे|kya|baje)/i.test(text)
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      return {
        executed: true,
        result: isHi
          ? `[emotion: happy] बॉस, अभी समय ${timeStr} हो रहा है।`
          : `[emotion: happy] Master, the current time is ${timeStr}.`,
        skillName: 'Clock',
      }
    }
    if (/\b(what date is it|current date|tell me the date|what is the date|what day is it today|aaj ki tarikh|date kya hai|aaj kaun sa din)\b/i.test(lower) || /(?:तारीख|आज कौन सा दिन)/.test(text)) {
      const now = new Date()
      const isHi = /(?:तारीख|दिन|tarikh|din)/i.test(text)
      return {
        executed: true,
        result: isHi
          ? `[emotion: happy] आज ${now.toLocaleDateString('hi-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} है।`
          : `[emotion: happy] Today is ${now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`,
        skillName: 'Calendar',
      }
    }

    // B. Weather API
    const weatherMatch = lower.match(/(?:what is the weather in|weather in|how is the weather in)\s+([a-z\s]+)/i)
    if (weatherMatch) {
      const city = weatherMatch[1].trim()
      try {
        const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=3`)
        if (res.ok) {
          const weatherText = await res.text()
          return { executed: true, result: `[emotion: happy] ${weatherText.trim()}`, skillName: 'Weather Service' }
        }
      } catch (err) {}
    }

    // C. Wikipedia Quick Answers
    const wikiMatch = lower.match(/^(?:who is|what is|tell me about)\s+([a-z0-9\s]+?)(?:\s+on wikipedia|\s+from wikipedia)?$/i)
    const wordCount = lower.split(/\s+/).length
    if (wikiMatch && !isQuestionOrCode && wordCount <= 8) {
      const topic = wikiMatch[1].trim()
      if (!['the time', 'the date', 'the weather', 'on my screen'].includes(topic)) {
        try {
          const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic)}`)
          if (res.ok) {
            const data = await res.json()
            if (data.extract) {
              const summary = data.extract.split('. ').slice(0, 2).join('. ') + (data.extract.includes('.') ? '.' : '')
              return { executed: true, result: `[emotion: happy] According to Wikipedia: ${summary}`, skillName: 'Wikipedia Core' }
            }
          }
        } catch (err) {}
      }
    }



    // E. Media Player (YouTube / Spotify)
    const playMatch = lower.match(/^(?:play)\s+(.+?)(?:\s+on youtube|\s+on spotify)?$/i)
    if (
      !isQuestionOrCode &&
      playMatch &&
      !lower.includes('download') &&
      !/\b(both|game|with me|sound effect|audio matrix)\b/i.test(lower)
    ) {
      const query = playMatch[1].trim()
      const isSpotify = lower.includes('spotify')
      try {
        if (isSpotify) {
          const url = `https://open.spotify.com/search/${encodeURIComponent(query)}`
          await window.annieAPI.openUrl(url)
          return { executed: true, result: `[emotion: happy] Opening Spotify to play ${query}!`, skillName: 'Media Player' }
        } else {
          const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
          await window.annieAPI.openUrl(url)
          return { executed: true, result: `[emotion: happy] Launching YouTube for ${query}! Enjoy the music, Master!`, skillName: 'Media Player' }
        }
      } catch (err: any) {
         return { executed: true, result: `Failed to play media: ${err.message}`, skillName: 'Media Player' }
      }
    }
    const saveContactMatch = lower.match(/(?:save|add|remember)(?:\s+contact)?\s+([a-z\s]+)(?:\s+as|\s+with number|\s+number)\s+([0-9\+\-\s]+)/i)
    if (saveContactMatch) {
      const contactName = saveContactMatch[1].trim().toLowerCase()
      const contactNumber = saveContactMatch[2].replace(/[\-\s\+]/g, '')
      
      try {
        const stored = localStorage.getItem('annie_contacts')
        const contacts = stored ? JSON.parse(stored) : {}
        contacts[contactName] = contactNumber
        localStorage.setItem('annie_contacts', JSON.stringify(contacts))
        return { executed: true, result: `[emotion: happy] I have saved ${contactName} to your address book with number ${contactNumber}!`, skillName: 'Address Book' }
      } catch (err: any) {
        return { executed: true, result: `Failed to save contact: ${err.message}`, skillName: 'Address Book' }
      }
    }

    // 6.5 WhatsApp Photo / Selfie / Screenshot Quick-Skill (Takes real photo & pastes image)
    const wantsWhatsApp = /\b(whatsapp|watsap|wapp|wp)\b/i.test(lower) || /व्हाट्सएप/.test(text)
    const wantsCameraPhoto =
      /\b(picture|photo|selfie|pic|snapshot|camera|webcam)\b/i.test(lower) ||
      /(?:फोटो|तस्वीर|सेल्फी|कैमरा)/.test(text)
    const wantsScreenShot = /\b(screenshot|screen shot|my screen)\b/i.test(lower)
    const isTroubleshootingMsg = /\b(problem|issue|error|not sending|not working|cannot|can't|couldn't|instead of)\b/i.test(lower)
    if (!isQuestionOrCode && !isTroubleshootingMsg && wantsWhatsApp && (wantsCameraPhoto || wantsScreenShot) && /\b(send|share|bhejo|bhej)\b/i.test(lower)) {
      const enTargetMatch =
        text.match(/\bto\s+(?:(?:whatsapp|watsap|wapp|wp)\s+to\s+)?([a-zA-Z0-9+\s-]{1,40}?)(?=\s+(?:on|in|via)\s+(?:whatsapp|watsap|wapp|wp)\b|\s+(?:saying|with caption|with message)\b|$)/i)
      const hiTargetMatch =
        text.match(/\b([a-zA-Z0-9\s]{1,40}?)\s+ko\s+(?:whatsapp|watsap|wapp|wp)\b/i)
      let receiver = (enTargetMatch?.[1] || hiTargetMatch?.[1] || '').trim()
      receiver = receiver.replace(/\b(on|in|via|whatsapp|watsap|wapp|wp|photo|picture|selfie|image|camera|screenshot|to|my)\b/ig, '').replace(/\s+/g, ' ').trim()

      const captionMatch = text.match(/\b(?:saying|with caption|caption)\s+(.+)$/i)
      const caption = captionMatch ? captionMatch[1].trim() : ''

      if (receiver.length >= 2) {
        try {
          const res = await ultronClient.executeTool('send_message', {
            receiver,
            platform: 'whatsapp',
            ...(wantsScreenShot && !wantsCameraPhoto ? { capture_screen: true } : { capture_camera: true }),
            ...(caption ? { message_text: caption } : {}),
          })
          const ok = res.success && !/not sent|could not|failed/i.test(res.result || '')
          return {
            executed: true,
            result: `[emotion: ${ok ? 'happy' : 'surprised'}] ${res.result}`,
            skillName: 'WhatsApp Media Sender',
          }
        } catch (err: any) {
          return { executed: true, result: `[emotion: surprised] Failed to send WhatsApp photo: ${err.message}`, skillName: 'WhatsApp Media Sender' }
        }
      }
    }

    // 7. WhatsApp Automation Skill (Supports Numbers and Names)
    const whatsappMatch = lower.match(/(?:send|message|text)(?:\s+a)?\s+whatsapp\s+(?:message\s+)?to\s+([a-zA-Z0-9\+\-\s]+)(?:\s+saying\s+|\s+that\s+)(.+)/i)
    if (whatsappMatch) {
      const target = whatsappMatch[1].trim()
      const messageText = encodeURIComponent(whatsappMatch[2].trim())
      
      let rawNumber = target.replace(/[\-\s\+]/g, '')
      
      // If the target contains letters, it's a name! Look it up in Address Book
      if (/[a-zA-Z]/.test(target)) {
        const stored = localStorage.getItem('annie_contacts')
        const contacts = stored ? JSON.parse(stored) : {}
        const lookup = contacts[target.toLowerCase()]
        if (!lookup) {
           return { executed: true, result: `[emotion: sad] Master, I don't have a contact named '${target}' saved in my address book! You can say "save contact ${target} as 1234567890" to teach me!`, skillName: 'WhatsApp Automator' }
        }
        rawNumber = lookup
      }

      try {
        await window.annieAPI.openUrl(`https://wa.me/${rawNumber}?text=${messageText}`)
        return { executed: true, result: `[emotion: happy] I have pre-filled your WhatsApp message to ${target}! Just hit Send!`, skillName: 'WhatsApp Automator' }
      } catch (err: any) {
        return { executed: true, result: `Failed to open WhatsApp: ${err.message}`, skillName: 'WhatsApp Automator' }
      }
    }

    // 6. System Telemetry Skill (English + Hindi/Hinglish)
    if (!isQuestionOrCode && (/\b(pc stats|system stats|cpu usage|ram usage|memory usage|check cpu|check ram|check memory|system info|pc telemetry|how much ram|how much memory|system ka haal|system status kya hai)\b/i.test(lower) || /(?:सिस्टम का हाल|सिस्टम स्टेटस|सीपीयू|रैम कितनी)/.test(text))) {
      try {
        const stats = await window.annieAPI.getSystemInfo()
        const freeGB = (stats.freeMem / (1024 * 1024 * 1024)).toFixed(1)
        const totalGB = (stats.totalMem / (1024 * 1024 * 1024)).toFixed(1)
        return { 
          executed: true, 
          result: `System Stats -> Platform: ${stats.platform} (${stats.arch}), CPU Cores: ${stats.cpus}, Memory: ${freeGB} GB free of ${totalGB} GB, Hostname: ${stats.hostname}`,
          skillName: 'System Telemetry'
        }
      } catch (err: any) {
        return { executed: true, result: `Failed to fetch telemetry: ${err.message}`, skillName: 'System Telemetry' }
      }
    }

    // 6. Local RTX 4050 GPU Studio Trigger (ComfyUI / Fooocus / Stable Diffusion / Automatic1111 / Forge)
    const wantsGpuStudio =
      !isQuestionOrCode &&
      (/\b(comfyui|fooocus|stable diffusion|automatic1111|gpu studio|local image generator)\b/i.test(lower) ||
        (/\b(open|launch|start|run)\b/i.test(lower) && /\b(forge|local video)\b/i.test(lower)))
    if (wantsGpuStudio) {
      const isComfy = lower.includes('comfyui') || lower.includes('video')
      const isFooocus = lower.includes('fooocus')
      const targetUrl = isComfy ? 'http://127.0.0.1:8188' : isFooocus ? 'http://127.0.0.1:7865' : 'http://127.0.0.1:7860'
      try {
        await window.annieAPI.openUrl(targetUrl)
        return {
          executed: true,
          result: `[emotion: working] Launching your local RTX 4050 GPU Workbench (${isComfy ? 'ComfyUI on port 8188' : isFooocus ? 'Fooocus on port 7865' : 'WebUI on port 7860'}). If the browser page does not open, make sure your ComfyUI or Fooocus script is running in the background!`,
          skillName: 'RTX 4050 GPU Studio'
        }
      } catch (err: any) {
        return { executed: true, result: `Tried opening ${targetUrl}: ${err.message}`, skillName: 'RTX 4050 GPU Studio' }
      }
    }

    // --- ULTRON GOD-TIER QUICK COMMANDS (Instant Local Execution) ---

    // U1. Undo Last Action (English + Hindi)
    if (!isQuestionOrCode && (/^(undo|revert|take it back|cancel last|undo last|wapas karo)$/i.test(lower) || /(?:अंडू|वापस करो)/.test(text))) {
      const res = await ultronClient.undoLast()
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Ultron Undo' }
    }

    // U2. Project Chronos: Overdrive & Status Briefing
    if (!isQuestionOrCode && (/\b(engage overdrive|overdrive mode|enable overdrive|turn on overdrive|overdrive chalu karo|overdrive on karo)\b/i.test(lower) || /(?:ओवरड्राइव चालू|ओवरड्राइव ऑन)/.test(text))) {
      const res = await ultronClient.executeTool('chronos_predictive', { action: 'overdrive', enable: true })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Project Chronos (Overdrive)' }
    }
    if (!isQuestionOrCode && (/\b(disengage overdrive|disable overdrive|turn off overdrive|normal power|overdrive band karo)\b/i.test(lower) || /(?:ओवरड्राइव बंद)/.test(text))) {
      const res = await ultronClient.executeTool('chronos_predictive', { action: 'overdrive', enable: false })
      return { executed: true, result: `[emotion: idle] ${res.result}`, skillName: 'Project Chronos (Overdrive)' }
    }
    if (!isQuestionOrCode && /\b(status briefing|chronos briefing|predictive briefing|morning briefing)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('chronos_predictive', { action: 'briefing' })
      return { executed: true, result: `[emotion: speaking] ${res.result}`, skillName: 'Project Chronos' }
    }

    // U3. Project Minority: Touchless Spatial Gesture Control
    if (!isQuestionOrCode && /\b(activate gesture|enable gesture|start gesture|touchless mode|gesture control on|gesture chalu karo)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('gesture_control', { action: 'start' })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Project Minority' }
    }
    if (!isQuestionOrCode && /\b(stop gesture|disable gesture|gesture control off|touchless off|gesture band karo)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('gesture_control', { action: 'stop' })
      return { executed: true, result: `[emotion: idle] ${res.result}`, skillName: 'Project Minority' }
    }

    // U4. Workspace Matrix (English & Hindi/Hinglish Mood Orchestration)
    if (!isQuestionOrCode && (/\b(coding mode|feel like coding|aaj mere coding ka man hai|coding ka man|coding setup|gaming mode|turn on gaming|gaming mode on karo|study mode|padhai karni hai|padhai ka man|chill mode|movie dekhni hai|cyber audit|security audit mode|security scan shuru karo|creative studio|video editing setup)\b/i.test(lower) || /(?:कोडिंग मोड|गेमिंग मोड|पढ़ाई मोड|चिल मोड|सिक्योरिटी स्कैन)/.test(text))) {
      let preset = 'coding'
      if (/\b(gaming|game)\b/i.test(lower) || /गेमिंग/.test(text)) preset = 'gaming'
      else if (/\b(study|research|padhai)\b/i.test(lower) || /पढ़ाई/.test(text)) preset = 'research'
      else if (/\b(cyber|audit|security)\b/i.test(lower) || /सिक्योरिटी/.test(text)) preset = 'cyber_audit'
      else if (/\b(chill|movie|cinema|aaram)\b/i.test(lower) || /चिल/.test(text)) preset = 'chill'
      else if (/\b(creative|video editing)\b/i.test(lower)) preset = 'creative'
      const res = await ultronClient.executeTool('workspace_matrix', { mode: preset })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Workspace Matrix' }
    }

    // U5. Cyber Security Audit & Network Scanner
    if (!isQuestionOrCode && /\b(cyber audit|network audit|security audit|port audit)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('network_auditor', { action: 'full_audit' })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Network Auditor' }
    }
    if (!isQuestionOrCode && /\b(scan network|lan scan|scan wifi|network scan)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('network_scanner', { action: 'scan_lan' })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Network Scanner' }
    }

    // U6. Purge Protocol (Disk & Cache Cleanup)
    if (!isQuestionOrCode && /\b(purge cache|purge junk|purge temp|purge protocol|clean temp files)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('purge_protocol', { action: 'purge' })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Purge Protocol' }
    }

    // U7. Project Genesis (IoT Smart Room Presets)
    const iotMatch = lower.match(/\b(?:set room to|room lights to|iot scene|lights to)\s+(crimson|cyan|amber|stealth|daylight|focus|gaming|study|lockdown)\b/i)
    if (!isQuestionOrCode && iotMatch) {
      const scene = iotMatch[1].toLowerCase()
      const res = await ultronClient.executeTool('iot_overlord', { action: 'scene', scene })
      return { executed: true, result: `[emotion: happy] ${res.result}`, skillName: 'Project Genesis (IoT)' }
    }

    // U8. Project Deep-Vocal (James Spader DSP Voice Warp)
    if (!isQuestionOrCode && /\b(voice warp on|enable (?:ultron|anatony) voice|(?:ultron|anatony) voice on|deep vocal on)\b/i.test(lower)) {
      voiceEngine.setUltronVoiceConfig(true)
      const res = await ultronClient.executeTool('voice_matrix', { action: 'warp', enabled: true })
      return { executed: true, result: `[emotion: cheeky] ${res.result}`, skillName: 'Project Deep-Vocal' }
    }
    if (!isQuestionOrCode && /\b(voice warp off|disable (?:ultron|anatony) voice|(?:ultron|anatony) voice off|normal voice)\b/i.test(lower)) {
      voiceEngine.setUltronVoiceConfig(false)
      const res = await ultronClient.executeTool('voice_matrix', { action: 'warp', enabled: false })
      return { executed: true, result: `[emotion: happy] ${res.result}`, skillName: 'Project Deep-Vocal' }
    }

    // U9. Audio Matrix SFX Soundboard
    const sfxMatch = lower.match(/\b(?:play sound effect|sound effect|audio matrix)\s+(repulsor|alarm|red_alert|bass_drop|servo|sonar|glitch|power_down)\b/i)
    if (!isQuestionOrCode && sfxMatch) {
      const res = await ultronClient.executeTool('audio_matrix', { action: 'play', sound: sfxMatch[1].toLowerCase() })
      return { executed: true, result: `[emotion: working] ${res.result}`, skillName: 'Audio Matrix' }
    }

    // U10. Project Cerebro Metrics
    if (!isQuestionOrCode && /\b(cerebro metrics|cerebro status|knowledge graph stats)\b/i.test(lower)) {
      const res = await ultronClient.executeTool('cerebro_memory', { action: 'metrics' })
      return { executed: true, result: `[emotion: thinking] ${res.result}`, skillName: 'Project Cerebro' }
    }

    return { executed: false, result: '' }
  }
}

export const pcSkills = new PCSkills()
