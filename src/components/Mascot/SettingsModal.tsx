import React, { useState, useEffect } from 'react'
import { agentCore, type AIConfig } from '../../services/ai/agentCore'
import { memoryStore, type MemoryItem } from '../../services/memory/memoryStore'
import { ultronClient } from '../../services/ultron/ultronClient'
import { X, Key, Cpu, Trash2, Brain, Check, ShieldAlert, RefreshCw, Play } from 'lucide-react'

interface SettingsModalProps {
  onClose: () => void
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const [config, setConfig] = useState<AIConfig>(agentCore.getConfig())
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [activeTab, setActiveTab] = useState<'ai' | 'memory'>('ai')
  const [savedSuccess, setSavedSuccess] = useState(false)
  const [ollamaInfo, setOllamaInfo] = useState<{ running: boolean; models: Array<{ name: string; capabilities: string[] }> }>({ running: false, models: [] })
  const [startingOllama, setStartingOllama] = useState(false)

  useEffect(() => {
    setMemories(memoryStore.getAllMemories())
    ultronClient.getOllamaModels().then((res) => setOllamaInfo({ running: res.running, models: res.models || [] }))
  }, [])

  const handleEnsureOllama = async () => {
    setStartingOllama(true)
    const res = await ultronClient.ensureOllama()
    setOllamaInfo({ running: res.running, models: res.models || [] })
    setStartingOllama(false)
  }

  const handleSaveAI = (e: React.FormEvent) => {
    e.preventDefault()
    agentCore.saveConfig(config)
    setSavedSuccess(true)
    setTimeout(() => setSavedSuccess(false), 2500)
  }

  const handleSelectProvider = (prov: AIConfig['provider']) => {
    let newModel = 'gemini-3.5-flash-lite'
    if (prov === 'ollama') newModel = 'dolphin-llama3'
    if (prov === 'groq') newModel = 'qwen/qwen3.8-27b'
    
    const newCfg: AIConfig = { ...config, provider: prov, model: newModel }
    setConfig(newCfg)
    agentCore.saveConfig(newCfg)
    setSavedSuccess(true)
    setTimeout(() => setSavedSuccess(false), 2000)
  }

  const handleDeleteMem = (id: string) => {
    memoryStore.deleteMemory(id)
    setMemories(memoryStore.getAllMemories())
  }

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col p-6 animate-fade-in text-slate-100 select-none overflow-hidden">
      
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
        <div className="flex items-center gap-2.5">
          <Brain className="w-5 h-5 text-pink-400" />
          <h2 className="font-bold text-base tracking-wide bg-gradient-to-r from-pink-400 to-purple-400 bg-clip-text text-transparent">
            ANNIE // Neural Settings & Memory
          </h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 border-b border-white/10 pb-2">
        <button
          onClick={() => setActiveTab('ai')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'ai'
              ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-lg shadow-pink-500/20'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Cpu className="w-4 h-4" /> AI Brain Provider
        </button>
        <button
          onClick={() => setActiveTab('memory')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'memory'
              ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-lg shadow-pink-500/20'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Brain className="w-4 h-4" /> Learned Memories ({memories.length})
        </button>
      </div>

      {/* Tab 1: AI Brain Provider Config */}
      {activeTab === 'ai' && (
        <form onSubmit={handleSaveAI} className="flex-1 overflow-y-auto space-y-4 pr-1 font-sans text-xs">
          <div className="p-3 rounded-2xl bg-indigo-950/30 border border-indigo-500/20 flex items-start gap-2.5 text-indigo-200">
            <ShieldAlert className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Select your preferred intelligence engine. Clicking an option automatically saves and connects instantly!
            </p>
          </div>

          <div className="space-y-3">
            <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block">
              1. Select AI Intelligence Engine
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectProvider('gemini')}
                className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col ${
                  config.provider === 'gemini'
                    ? 'bg-gradient-to-br from-pink-500/20 to-purple-500/20 border-pink-500 text-pink-300 font-bold shadow-lg scale-[1.02]'
                    : 'bg-slate-900/60 border-white/10 text-slate-400 hover:border-white/25 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1">
                  <span className="font-bold text-xs flex items-center gap-1.5">✨ Google Gemini API</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded font-mono bg-pink-500/30 text-pink-300">CLOUD / FAST</span>
                </div>
                <span className="text-[10px] opacity-75 font-normal">Massive multilingual reasoning & advanced agentic tool use</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectProvider('ollama')}
                className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col ${
                  config.provider === 'ollama'
                    ? 'bg-gradient-to-br from-cyan-500/20 to-blue-500/20 border-cyan-500 text-cyan-300 font-bold shadow-lg scale-[1.02]'
                    : 'bg-slate-900/60 border-white/10 text-slate-400 hover:border-white/25 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1">
                  <span className="font-bold text-xs flex items-center gap-1.5">🦙 Ollama Local AI</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded font-mono bg-cyan-500/30 text-cyan-300">100% PRIVATE</span>
                </div>
                <span className="text-[10px] opacity-75 font-normal">Runs 100% locally & offline on your Windows PC without API keys</span>
              </button>


              <button
                type="button"
                onClick={() => handleSelectProvider('groq')}
                className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col ${
                  config.provider === 'groq'
                    ? 'bg-gradient-to-br from-rose-500/20 to-red-500/20 border-rose-500 text-rose-300 font-bold shadow-lg scale-[1.02]'
                    : 'bg-slate-900/60 border-white/10 text-slate-400 hover:border-white/25 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1">
                  <span className="font-bold text-xs flex items-center gap-1.5">⚡ Groq LPU</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded font-mono bg-rose-500/30 text-rose-300">CLOUD / INSTANT</span>
                </div>
                <span className="text-[10px] opacity-75 font-normal">Lightning fast inference on Mixtral & Llama 3</span>
              </button>
            </div>
            <div className="p-2.5 rounded-xl bg-purple-950/40 border border-purple-500/30 text-purple-200 text-[11px] flex items-center gap-2">
              <span className="text-sm">⚡</span>
              <span><strong>Smart Auto-Routing Active:</strong> Annie dynamically switches between lightweight fast models for greetings/commands and heavy reasoning models for coding/complex tasks!</span>
            </div>
          </div>

          {/* Gemini Configuration */}
          {config.provider === 'gemini' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-900/50 border border-pink-500/20 animate-fade-in">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 flex items-center gap-1.5 text-xs">
                  <Key className="w-3.5 h-3.5 text-pink-400" /> Google Gemini API Key
                </label>
                <input
                  type="password"
                  value={config.apiKey}
                  onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
                  placeholder="Paste your Google Gemini API key (AQ.Ab...)"
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2.5 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pink-500/50 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block text-xs">Model Name</label>
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => setConfig({ ...config, model: e.target.value })}
                  placeholder="gemini-3.5-flash-lite"
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-pink-500/50 font-mono text-xs"
                />
              </div>
            </div>
          )}

          {/* Ollama Local AI Configuration */}
          {config.provider === 'ollama' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-900/50 border border-cyan-500/20 animate-fade-in">
              <div className="p-2.5 rounded-xl bg-cyan-950/40 border border-cyan-500/20 text-cyan-200 text-[11px] leading-relaxed flex items-center justify-between gap-2">
                <div>
                  <strong>Ollama Local Status:</strong>{' '}
                  <span className={ollamaInfo.running ? 'text-emerald-300 font-bold' : 'text-amber-300 font-bold'}>
                    {ollamaInfo.running ? `ONLINE (${ollamaInfo.models.length} models ready)` : 'OFFLINE (Auto-starts when you chat)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleEnsureOllama}
                  disabled={startingOllama}
                  className="px-2.5 py-1 rounded-lg bg-cyan-600/40 hover:bg-cyan-600/60 text-cyan-100 text-[10px] font-bold flex items-center gap-1 shrink-0"
                >
                  {ollamaInfo.running ? <RefreshCw className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {startingOllama ? 'Starting...' : ollamaInfo.running ? 'Refresh' : 'Start Ollama'}
                </button>
              </div>

              {ollamaInfo.models.length > 0 && (
                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-300 block text-xs">Installed Local Models (Click to Select)</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ollamaInfo.models.map((m) => (
                      <button
                        key={m.name}
                        type="button"
                        onClick={() => setConfig({ ...config, model: m.name })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-all ${
                          config.model === m.name || config.model.split(':')[0] === m.name.split(':')[0]
                            ? 'bg-cyan-500/30 border-cyan-400 text-cyan-100 font-bold'
                            : 'bg-slate-950 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {m.name} {m.capabilities?.includes('tools') ? '⚡' : ''} {m.capabilities?.includes('vision') ? '👁' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block text-xs">Ollama Model Name</label>
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => setConfig({ ...config, model: e.target.value })}
                  placeholder="e.g. dolphin-llama3:latest, llama3.2:3b, gemma3:4b"
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block text-xs">Ollama Server Base URL</label>
                <input
                  type="text"
                  value={config.baseUrl || 'http://localhost:11434/api/chat'}
                  onChange={(e) => setConfig({ ...config, baseUrl: e.target.value })}
                  placeholder="http://localhost:11434/api/chat"
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 font-mono text-xs"
                />
              </div>
            </div>
          )}


          {/* Groq Configuration */}
          {config.provider === 'groq' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-slate-900/50 border border-rose-500/20 animate-fade-in">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 flex items-center gap-1.5 text-xs">
                  <Key className="w-3.5 h-3.5 text-rose-400" /> Groq API Key
                </label>
                <input
                  type="password"
                  value={config.groqApiKey || ''}
                  onChange={(e) => setConfig({ ...config, groqApiKey: e.target.value })}
                  placeholder="gsk_..."
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2.5 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-rose-500/50 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-300 block text-xs">Model Name</label>
                <input
                  type="text"
                  value={config.model}
                  onChange={(e) => setConfig({ ...config, model: e.target.value })}
                  placeholder="qwen/qwen3.8-27b"
                  className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-rose-500/50 font-mono text-xs"
                />
              </div>
            </div>
          )}

          {/* Personality Configuration */}
          <div className="space-y-3 pt-2">
            <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block">
              2. Agentic Personality Mode & Language (भाषा)
            </label>
            <select
              value={config.personality || 'default'}
              onChange={(e) => setConfig({ ...config, personality: e.target.value as any })}
              className="w-full bg-slate-900 border border-white/10 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:border-pink-500/50 text-xs cursor-pointer"
            >
              <option value="default">Devoted Assistant (Friendly, Loving, Helpful)</option>
              <option value="ultron">Ultron MCU (James Spader, Boss, Bilingual)</option>
              <option value="jarvis">Jarvis Protocol (Cold, Logical, Professional)</option>
              <option value="tsundere">Tsundere (Anime Archetype, Bossy but Caring)</option>
              <option value="sarcastic">Sarcastic (Witty, Dry Humor, Roasts you)</option>
            </select>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-300 block text-xs">
                Response & Voice Language (भाषा चुनें)
              </label>
              <select
                value={config.language || 'auto'}
                onChange={(e) => {
                  const lang = e.target.value as 'auto' | 'en' | 'hi'
                  const next = { ...config, language: lang }
                  setConfig(next)
                  agentCore.saveConfig(next)
                }}
                className="w-full bg-slate-900 border border-white/10 rounded-xl px-3.5 py-2.5 text-slate-200 focus:outline-none focus:border-pink-500/50 text-xs cursor-pointer"
              >
                <option value="auto">Auto Bilingual (English + हिंदी / Hinglish)</option>
                <option value="hi">हिंदी (Hindi — शुद्ध देवनागरी व आवाज़)</option>
                <option value="en">English Only</option>
              </select>
            </div>
          </div>

          {/* Local TTS Configuration */}
          <div className="space-y-3 pt-2 border-t border-white/10 mt-4">
            <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block text-green-400">
              3. Voice Cloning & Emotion (Local TTS)
            </label>
            <p className="text-[10px] text-slate-400">Leave blank to use offline Windows voices. Connect a free local Kokoro, XTTS, or Piper OpenAI-compatible TTS server for ultra-realistic voices.</p>
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-300 flex items-center gap-1.5 text-xs">
                Local TTS Server API URL
              </label>
              <input
                type="text"
                value={config.localTtsUrl || ''}
                onChange={(e) => setConfig({ ...config, localTtsUrl: e.target.value })}
                placeholder="http://127.0.0.1:8000/v1/audio/speech"
                className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2.5 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-green-500/50 font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="font-semibold text-slate-300 block text-xs">Voice Model Name</label>
              <input
                type="text"
                value={config.localTtsVoice || ''}
                onChange={(e) => setConfig({ ...config, localTtsVoice: e.target.value })}
                placeholder="kokoro-v1.0 (or leave blank for default)"
                className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-green-500/50 font-mono text-xs"
              />
            </div>
          </div>

          <div className="pt-4 flex items-center gap-3">
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-pink-500/25 hover:opacity-90 transition-opacity"
            >
              Save Configuration
            </button>
            {savedSuccess && (
              <span className="flex items-center gap-1.5 text-emerald-400 font-semibold animate-fade-in text-xs">
                <Check className="w-4 h-4" /> AI Brain Saved!
              </span>
            )}
          </div>
        </form>
      )}

      {/* Tab 2: Long Term Memory Inspector */}
      {activeTab === 'memory' && (
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 font-sans">
          {memories.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-slate-500 gap-2">
              <Brain className="w-8 h-8 text-slate-700 animate-pulse" />
              <p className="text-xs">Annie hasn't memorized any custom facts yet! Tell her things like "My favorite language is Rust" or "Remember that my downloads are in C:/Users/Downloads".</p>
            </div>
          ) : (
            memories.map((mem) => (
              <div
                key={mem.id}
                className="p-3 rounded-2xl bg-slate-900/80 border border-white/10 flex items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 text-[10px] font-bold uppercase font-mono">
                      {mem.category}
                    </span>
                    <span className="font-semibold text-slate-200 font-mono truncate">{mem.key}</span>
                  </div>
                  <p className="text-slate-300 truncate font-sans">{mem.value}</p>
                  <span className="text-[10px] text-slate-500 block">Learned on: {mem.timestamp}</span>
                </div>
                <button
                  onClick={() => handleDeleteMem(mem.id)}
                  className="p-2 rounded-xl hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors shrink-0"
                  title="Forget this memory"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
