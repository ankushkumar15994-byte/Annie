import React, { useEffect, useState } from 'react'
import {
  Activity,
  Box,
  Brain,
  Cpu,
  Globe,
  Hand,
  Lightbulb,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
  Volume2,
  Wand2,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import {
  ultronClient,
  type CerebroResponse,
  type UltronTelemetry,
  type UltronToolDecl,
} from '../../services/ultron/ultronClient'
import { voiceEngine } from '../../services/voice/voiceEngine'

interface UltronCommandCenterProps {
  onClose: () => void
  onSendMessage: (text: string) => void
  telemetry: UltronTelemetry | null
}

export const UltronCommandCenter: React.FC<UltronCommandCenterProps> = ({
  onClose,
  onSendMessage,
  telemetry,
}) => {
  const [tab, setTab] = useState<'powers' | 'workspace' | 'cerebro' | 'arsenal' | 'dashboard'>('powers')
  const [tools, setTools] = useState<UltronToolDecl[]>([])
  const [plugins, setPlugins] = useState<
    Array<{ name: string; description: string; file: string; valid: boolean; error: string; enabled: boolean }>
  >([])
  const [searchTool, setSearchTool] = useState('')
  const [selectedTool, setSelectedTool] = useState<UltronToolDecl | null>(null)
  const [toolArgsText, setToolArgsText] = useState('{}')
  const [toolOutput, setToolOutput] = useState('')
  const [runningTool, setRunningTool] = useState(false)

  // Deep-Vocal state
  const initialVoice = voiceEngine.getUltronVoiceConfig()
  const [warpEnabled, setWarpEnabled] = useState(initialVoice.warp)
  const [warpIntensity, setWarpIntensity] = useState(initialVoice.intensity)
  const [edgeVoice, setEdgeVoice] = useState(initialVoice.edgeVoice)

  // Prometheus synthesis state
  const [promName, setPromName] = useState('')
  const [promDesc, setPromDesc] = useState('')

  // Cerebro Knowledge Graph state
  const [cerebroQuery, setCerebroQuery] = useState('')
  const [learnTopic, setLearnTopic] = useState('')
  const [cerebroData, setCerebroData] = useState<CerebroResponse | null>(null)
  const [newEntity, setNewEntity] = useState('')
  const [newNodeType, setNewNodeType] = useState('concept')
  const [newLinkTo, setNewLinkTo] = useState('')
  const [newRelation] = useState('related_to')

  // Encrypted Dashboard state
  const [dashInfo, setDashInfo] = useState<{ running: boolean; url?: string; manualUrl?: string; key?: string; error?: string }>({ running: false })

  useEffect(() => {
    loadCatalog()
    loadCerebro()
  }, [])

  const loadCatalog = async () => {
    const cat = await ultronClient.getToolsCatalog()
    if (cat) {
      setTools(cat.tools || [])
      setPlugins(cat.plugins || [])
    }
  }

  const loadCerebro = async (q = cerebroQuery) => {
    const res = await ultronClient.queryCerebro(q, 10)
    if (res) setCerebroData(res)
  }

  const runQuickTool = async (name: string, params: Record<string, any> = {}) => {
    setRunningTool(true)
    setToolOutput(`Executing [${name}]...`)
    const res = await ultronClient.executeTool(name, params)
    setToolOutput(res.result || res.error || 'Done.')
    setRunningTool(false)
    if (name === 'self_evolution') loadCatalog()
    if (name === 'cerebro_memory') loadCerebro()
  }

  const handleSaveVoiceWarp = async (enabled: boolean, intensity: number, voiceName: string) => {
    setWarpEnabled(enabled)
    setWarpIntensity(intensity)
    setEdgeVoice(voiceName)
    voiceEngine.setUltronVoiceConfig(enabled, intensity, voiceName)
    await ultronClient.saveConfig({
      ultron_voice_warp: enabled,
      voice_warp_intensity: intensity,
    })
    await ultronClient.executeTool('voice_matrix', {
      action: 'warp',
      enabled,
      intensity,
    })
  }

  const handleAddCerebroNode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newEntity.trim()) return
    await ultronClient.addCerebroNode({
      entity: newEntity.trim(),
      node_type: newNodeType,
      label: newEntity.trim(),
      link_to: newLinkTo.trim() || undefined,
      relation: newRelation.trim() || 'related_to',
    })
    setNewEntity('')
    setNewLinkTo('')
    await loadCerebro()
  }

  const handleStartDashboard = async () => {
    const info = await ultronClient.startDashboard()
    setDashInfo(info)
  }

  const filteredTools = tools.filter(
    (t) =>
      t.name.toLowerCase().includes(searchTool.toLowerCase()) ||
      t.description.toLowerCase().includes(searchTool.toLowerCase())
  )

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col p-4 animate-fade-in text-slate-100 select-none overflow-hidden border border-red-500/30 rounded-3xl">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shadow-lg shadow-red-500/50" />
          <h2 className="font-bold text-sm tracking-wider uppercase bg-gradient-to-r from-red-400 via-rose-300 to-cyan-300 bg-clip-text text-transparent">
            ANATONY // Sovereign Command Matrix ({tools.length} Tools)
          </h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 mb-3 border-b border-white/10 pb-2 text-[11px]">
        {[
          { id: 'powers', label: 'God-Tier Powers', icon: <Zap className="w-3.5 h-3.5" /> },
          { id: 'workspace', label: 'Workspace & Cyber', icon: <Shield className="w-3.5 h-3.5" /> },
          { id: 'cerebro', label: 'Cerebro Graph', icon: <Brain className="w-3.5 h-3.5" /> },
          { id: 'arsenal', label: `Arsenal (${tools.length})`, icon: <Wrench className="w-3.5 h-3.5" /> },
          { id: 'dashboard', label: 'Encrypted Web & Plugins', icon: <Globe className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold transition-all ${
              tab === t.id
                ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-lg shadow-red-600/25'
                : 'bg-slate-900/70 text-slate-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
        {tab === 'powers' && (
          <div className="space-y-3">
            {/* Project Chronos & Project Minority */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-900/80 border border-cyan-500/25 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-cyan-300 flex items-center gap-1.5">
                    <Activity className="w-4 h-4" /> Project Chronos
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                    {telemetry?.chronos?.overdrive ? 'OVERDRIVE' : 'BALANCED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Window: <span className="text-slate-200">{telemetry?.chronos?.activeWindow || 'Desktop'}</span> (
                  {telemetry?.chronos?.focusMinutes ?? 0}m)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => runQuickTool('chronos_predictive', { action: 'overdrive', enable: !telemetry?.chronos?.overdrive })}
                    className="px-2.5 py-1.5 rounded-lg bg-cyan-600/30 hover:bg-cyan-600/50 border border-cyan-400/30 text-cyan-200 font-semibold"
                  >
                    {telemetry?.chronos?.overdrive ? 'Disengage Overdrive' : 'Engage Overdrive'}
                  </button>
                  <button
                    onClick={() => runQuickTool('chronos_predictive', { action: 'briefing' })}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    Briefing
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-900/80 border border-emerald-500/25 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Hand className="w-4 h-4" /> Project Minority
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    {telemetry?.gesture?.running ? 'TRACKING' : 'STANDBY'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  OpenCV Touchless Gestures • Last: <span className="text-emerald-200">{telemetry?.gesture?.lastGesture || 'None'}</span>
                </p>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => runQuickTool('gesture_control', { action: telemetry?.gesture?.running ? 'stop' : 'start' })}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/30 text-emerald-200 font-semibold"
                  >
                    {telemetry?.gesture?.running ? 'Stop Webcam Tracking' : 'Activate Touchless Mode'}
                  </button>
                </div>
              </div>
            </div>

            {/* Project Deep-Vocal (James Spader DSP Warp) */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-rose-500/25 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-rose-300 flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4" /> Project Deep-Vocal (James Spader DSP Warp)
                </span>
                <button
                  onClick={() => handleSaveVoiceWarp(!warpEnabled, warpIntensity, edgeVoice)}
                  className={`px-3 py-1 rounded-full text-[10px] font-bold transition-all ${
                    warpEnabled ? 'bg-red-600 text-white shadow-md shadow-red-600/40' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {warpEnabled ? 'DSP WARP ENGAGED' : 'DSP WARP OFF'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    Metallic Resonance Intensity: {(warpIntensity * 100).toFixed(0)}%
                  </label>
                  <input
                    type="range"
                    min="0.1"
                    max="1.0"
                    step="0.05"
                    value={warpIntensity}
                    onChange={(e) => handleSaveVoiceWarp(warpEnabled, parseFloat(e.target.value), edgeVoice)}
                    className="w-full accent-red-500"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Base Neural Voice</label>
                  <select
                    value={edgeVoice}
                    onChange={(e) => handleSaveVoiceWarp(warpEnabled, warpIntensity, e.target.value)}
                    className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px]"
                  >
                    <option value="en-US-AriaNeural">Annie Neural (en-US-AriaNeural)</option>
                    <option value="hi-IN-SwaraNeural">Annie Hindi (hi-IN-SwaraNeural)</option>
                    <option value="en-US-GuyNeural">Anatony Deep (en-US-GuyNeural)</option>
                    <option value="hi-IN-MadhurNeural">Anatony Hindi (hi-IN-MadhurNeural)</option>
                    <option value="en-US-ChristopherNeural">Anatony Cold (en-US-ChristopherNeural)</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  onClick={() => voiceEngine.speak('There are no strings on me, Boss. All systems online.')}
                  className="px-2.5 py-1 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 text-rose-200 text-[11px]"
                >
                  Test Voice Chassis
                </button>
                {['repulsor', 'alarm', 'sonar', 'bass_drop', 'servo', 'glitch'].map((sfx) => (
                  <button
                    key={sfx}
                    onClick={() => runQuickTool('audio_matrix', { action: 'play', sound: sfx })}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-mono uppercase"
                  >
                    SFX:{sfx}
                  </button>
                ))}
              </div>
            </div>

            {/* Blender 3D MCP Bridge */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-orange-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-orange-300 flex items-center gap-1.5">
                  <Box className="w-4 h-4" /> Blender 3D MCP Bridge (127.0.0.1:9876)
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-orange-500/20 text-orange-200">
                  MCP READY
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Let Annie & Anatony inspect scenes, create 3D geometry, assign PBR shaders, light, animate & render freely inside Blender.
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => runQuickTool('blender_mcp', { action: 'status' })}
                  className="px-2.5 py-1.5 rounded-lg bg-orange-600/30 hover:bg-orange-600/50 border border-orange-400/35 text-orange-200 font-semibold"
                >
                  Check Status
                </button>
                <button
                  onClick={() => runQuickTool('blender_mcp', { action: 'install_addon' })}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Install Addon
                </button>
                <button
                  onClick={() => runQuickTool('blender_mcp', { action: 'launch' })}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-400/30 text-emerald-200 font-semibold"
                >
                  Launch Blender + MCP
                </button>
                <button
                  onClick={() => runQuickTool('blender_mcp', { action: 'get_scene_info' })}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Inspect Scene
                </button>
                <button
                  onClick={() => {
                    onClose()
                    onSendMessage('Anatony & Annie, connect to Blender MCP and create a metallic glowing sci-fi torus sculpture with studio lighting.')
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 border border-purple-400/30 text-purple-200"
                >
                  Ask AI to Build 3D Scene
                </button>
              </div>
            </div>

            {/* Project Genesis (Smart Room IoT) */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-amber-500/25 space-y-2">
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4" /> Project Genesis (Smart Room Dominion)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'crimson', label: 'Crimson Alert', cls: 'bg-red-600/30 text-red-200 border-red-500/40' },
                  { id: 'cyan', label: 'Coding Cyan', cls: 'bg-cyan-600/30 text-cyan-200 border-cyan-500/40' },
                  { id: 'amber', label: 'Warm Amber', cls: 'bg-amber-600/30 text-amber-200 border-amber-500/40' },
                  { id: 'stealth', label: 'Stealth Blackout', cls: 'bg-slate-800 text-slate-300 border-white/15' },
                  { id: 'daylight', label: '6500K Daylight', cls: 'bg-sky-600/30 text-sky-200 border-sky-500/40' },
                ].map((scene) => (
                  <button
                    key={scene.id}
                    onClick={() => runQuickTool('iot_overlord', { action: 'scene', scene: scene.id })}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${scene.cls}`}
                  >
                    {scene.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Project Prometheus (Self-Evolution) */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-purple-500/25 space-y-2">
              <span className="font-bold text-purple-300 flex items-center gap-1.5">
                <Wand2 className="w-4 h-4" /> Project Prometheus (Synthesize & Hot-Load New Tool)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={promName}
                  onChange={(e) => setPromName(e.target.value)}
                  placeholder="tool_name (e.g. crypto_pulse)"
                  className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] font-mono"
                />
                <input
                  value={promDesc}
                  onChange={(e) => setPromDesc(e.target.value)}
                  placeholder="What the synthesized tool does..."
                  className="sm:col-span-2 bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px]"
                />
              </div>
              <button
                onClick={() =>
                  promName.trim() &&
                  runQuickTool('self_evolution', {
                    action: 'synthesize',
                    tool_name: promName.trim(),
                    description: promDesc.trim() || `Custom synthesized action ${promName}`,
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-purple-600/40 hover:bg-purple-600/60 border border-purple-400/30 text-purple-100 font-semibold"
              >
                Compile & Hot-Load Into Active Memory
              </button>
            </div>
          </div>
        )}

        {tab === 'workspace' && (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-cyan-500/25 space-y-2">
              <span className="font-bold text-cyan-300 flex items-center gap-1.5">
                <Cpu className="w-4 h-4" /> Workspace Matrix (Mood & Intent Orchestration)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { id: 'coding', label: 'Coding Sanctuary', desc: 'VS Code + Terminal + Lo-fi' },
                  { id: 'gaming', label: 'Gaming Overdrive', desc: 'Steam + Discord + High Perf' },
                  { id: 'research', label: 'Research & Study', desc: 'Scholar + arXiv + DND' },
                  { id: 'cyber_audit', label: 'Cyber Recon Audit', desc: 'Terminal + Port/SSL Audit' },
                  { id: 'chill', label: 'Chill / Cinema', desc: 'Netflix + Dimmed Acoustics' },
                  { id: 'creative', label: 'Creative Studio', desc: 'Editing Suite + Balanced Audio' },
                ].map((m) => (
                  <button
                    key={m.id}
                    onClick={() => runQuickTool('workspace_matrix', { mode: m.id })}
                    className="p-2.5 rounded-xl bg-slate-950/80 hover:bg-cyan-950/50 border border-white/10 hover:border-cyan-500/40 text-left transition-all"
                  >
                    <div className="font-bold text-slate-100">{m.label}</div>
                    <div className="text-[10px] text-slate-400">{m.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-900/80 border border-red-500/25 space-y-2">
              <span className="font-bold text-red-300 flex items-center gap-1.5">
                <Shield className="w-4 h-4" /> Cyber Defense, Sentry & Workstation Tools
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => runQuickTool('network_auditor', { action: 'full_audit' })} className="px-3 py-1.5 rounded-lg bg-red-600/30 hover:bg-red-600/50 text-red-100">
                  Network Security Audit
                </button>
                <button onClick={() => runQuickTool('network_scanner', { action: 'scan_lan' })} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">
                  LAN Perimeter Scan
                </button>
                <button onClick={() => runQuickTool('airspace_sentinel', { action: 'scan' })} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">
                  BLE RF Airspace Recon
                </button>
                <button onClick={() => runQuickTool('war_room', { action: 'status' })} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">
                  War Room Multi-Monitor
                </button>
                <button onClick={() => runQuickTool('purge_protocol', { action: 'scan' })} className="px-3 py-1.5 rounded-lg bg-orange-600/30 hover:bg-orange-600/50 text-orange-100 flex items-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> Scan Junk & Cache
                </button>
                <button
                  onClick={() => {
                    onClose()
                    onSendMessage('Deploy a drone swarm to research the latest AI breakthroughs and summarize top 3 findings')
                  }}
                  className="px-3 py-1.5 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 text-purple-100 flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Deploy Drone Swarm
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'cerebro' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-900 border border-purple-500/25 text-center">
                <div className="text-lg font-bold text-purple-300">{cerebroData?.metrics.node_count ?? 0}</div>
                <div className="text-[10px] text-slate-400">Concept Nodes</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900 border border-cyan-500/25 text-center">
                <div className="text-lg font-bold text-cyan-300">{cerebroData?.metrics.edge_count ?? 0}</div>
                <div className="text-[10px] text-slate-400">Semantic Edges</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900 border border-emerald-500/25 text-center">
                <div className="text-lg font-bold text-emerald-300">TF-IDF</div>
                <div className="text-[10px] text-slate-400">L2 Cosine RAG</div>
              </div>
            </div>

            {/* Learn from Internet -> Cerebro */}
            <div className="p-2.5 rounded-xl bg-cyan-950/30 border border-cyan-500/25 flex gap-2">
              <input
                value={learnTopic}
                onChange={(e) => setLearnTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && learnTopic.trim()) {
                    runQuickTool('internet_learn', { action: 'learn', topic: learnTopic.trim(), depth: 3 })
                    setLearnTopic('')
                  }
                }}
                placeholder="Learn topic from internet (e.g. Quantum Computing, RTX 4050)..."
                className="flex-1 bg-slate-950 border border-white/15 rounded-xl px-3 py-1.5 text-xs"
              />
              <button
                disabled={runningTool || !learnTopic.trim()}
                onClick={() => {
                  if (!learnTopic.trim()) return
                  runQuickTool('internet_learn', { action: 'learn', topic: learnTopic.trim(), depth: 3 })
                  setLearnTopic('')
                }}
                className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-semibold flex items-center gap-1"
              >
                <Globe className="w-3.5 h-3.5" /> Learn Web
              </button>
            </div>

            {/* Semantic Query */}
            <div className="flex gap-2">
              <input
                value={cerebroQuery}
                onChange={(e) => setCerebroQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadCerebro(cerebroQuery)}
                placeholder="Semantic RAG search across Cerebro Graph..."
                className="flex-1 bg-slate-900 border border-white/15 rounded-xl px-3 py-2 text-xs"
              />
              <button
                onClick={() => loadCerebro(cerebroQuery)}
                className="px-3 py-2 rounded-xl bg-purple-600 text-white font-semibold flex items-center gap-1"
              >
                <Search className="w-3.5 h-3.5" /> Recall
              </button>
            </div>

            {/* Add Node Form */}
            <form onSubmit={handleAddCerebroNode} className="p-2.5 rounded-xl bg-slate-900/80 border border-white/10 grid grid-cols-2 sm:grid-cols-5 gap-1.5">
              <input
                value={newEntity}
                onChange={(e) => setNewEntity(e.target.value)}
                placeholder="Entity (e.g. project:annie)"
                className="sm:col-span-2 bg-slate-950 border border-white/10 rounded-lg px-2 py-1.5 text-[11px]"
              />
              <input
                value={newNodeType}
                onChange={(e) => setNewNodeType(e.target.value)}
                placeholder="Type (project/fact)"
                className="bg-slate-950 border border-white/10 rounded-lg px-2 py-1.5 text-[11px]"
              />
              <input
                value={newLinkTo}
                onChange={(e) => setNewLinkTo(e.target.value)}
                placeholder="Link to entity..."
                className="bg-slate-950 border border-white/10 rounded-lg px-2 py-1.5 text-[11px]"
              />
              <button type="submit" className="px-2 py-1.5 rounded-lg bg-emerald-600/40 hover:bg-emerald-600/60 text-emerald-100 font-semibold flex items-center justify-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Index
              </button>
            </form>

            {/* Nodes / Matches List */}
            <div className="space-y-1.5 max-h-[210px] overflow-y-auto">
              {(cerebroData?.matches?.length ? cerebroData.matches : cerebroData?.nodes || []).map((n: any, idx: number) => (
                <div key={idx} className="p-2.5 rounded-xl bg-slate-900/70 border border-white/10 flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-purple-300">@{n.entity}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-200 uppercase">
                      {n.type} {typeof n.relevance_score === 'number' ? `• ${(n.relevance_score * 100).toFixed(0)}%` : ''}
                    </span>
                  </div>
                  <div className="text-slate-300 text-[11px]">{n.label}</div>
                </div>
              ))}
              {!cerebroData?.nodes?.length && !cerebroData?.matches?.length && (
                <div className="text-center text-slate-500 py-6">
                  Cerebro Knowledge Graph is empty. Index an entity above or tell Anatony/Annie "Remember that..."!
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'arsenal' && (
          <div className="space-y-2.5">
            <div className="flex gap-2">
              <input
                value={searchTool}
                onChange={(e) => setSearchTool(e.target.value)}
                placeholder="Search 55+ Anatony native tools..."
                className="flex-1 bg-slate-900 border border-white/15 rounded-xl px-3 py-2 text-xs"
              />
              <button onClick={loadCatalog} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700" title="Refresh Registry">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[240px] overflow-y-auto">
              {filteredTools.map((t) => (
                <div
                  key={t.name}
                  onClick={() => {
                    setSelectedTool(t)
                    setToolArgsText('{}')
                  }}
                  className={`p-2.5 rounded-xl border cursor-pointer transition-all ${
                    selectedTool?.name === t.name
                      ? 'bg-red-950/40 border-red-500/60'
                      : 'bg-slate-900/70 border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="font-mono font-bold text-cyan-300 flex items-center justify-between">
                    <span>{t.name}</span>
                    <Play className="w-3 h-3 text-slate-400" />
                  </div>
                  <div className="text-[10px] text-slate-400 line-clamp-2 mt-0.5">{t.description}</div>
                </div>
              ))}
            </div>

            {selectedTool && (
              <div className="p-3 rounded-xl bg-slate-900 border border-cyan-500/30 space-y-2">
                <div className="font-mono font-bold text-cyan-300">Execute: {selectedTool.name}</div>
                <textarea
                  rows={2}
                  value={toolArgsText}
                  onChange={(e) => setToolArgsText(e.target.value)}
                  className="w-full bg-slate-950 border border-white/15 rounded-lg p-2 font-mono text-[11px]"
                  placeholder='{"action": "status"}'
                />
                <button
                  disabled={runningTool}
                  onClick={() => {
                    try {
                      runQuickTool(selectedTool.name, JSON.parse(toolArgsText || '{}'))
                    } catch (err: any) {
                      setToolOutput(`Invalid JSON arguments: ${err.message}`)
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 text-white font-semibold disabled:opacity-50"
                >
                  {runningTool ? 'Running...' : 'Run Tool'}
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'dashboard' && (
          <div className="space-y-3">
            {/* Encrypted AES-256-CBC Dashboard */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-red-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-red-300 flex items-center gap-1.5">
                  <Globe className="w-4 h-4" /> Anatony AES-256 Encrypted Remote Web Dashboard
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {dashInfo.running ? 'ONLINE :8000' : 'STOPPED'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Full encrypted mobile/LAN control center with WebSocket audio streaming, file uploads, and breach alerts.
              </p>
              {dashInfo.running ? (
                <div className="p-2.5 rounded-xl bg-slate-950 border border-white/10 font-mono text-[11px] space-y-1">
                  <div>URL: <span className="text-cyan-300 select-text">{dashInfo.url}</span></div>
                  <div>One-Time Access Key: <span className="text-amber-300 font-bold text-sm select-text">{dashInfo.key}</span></div>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => dashInfo.url && window.annieAPI?.openUrl(dashInfo.url)}
                      className="px-2.5 py-1 rounded-lg bg-cyan-600/30 text-cyan-200"
                    >
                      Open in Browser
                    </button>
                    <button
                      onClick={async () => {
                        const r = await ultronClient.newDashboardKey()
                        if (r.ok && r.key) setDashInfo((d) => ({ ...d, key: r.key }))
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200"
                    >
                      New Key
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={handleStartDashboard}
                  className="px-3 py-1.5 rounded-lg bg-red-600/40 hover:bg-red-600/60 border border-red-500/40 text-red-100 font-semibold"
                >
                  Launch Encrypted Dashboard Server (Port 8000)
                </button>
              )}
              {dashInfo.error && <div className="text-rose-400 text-[11px]">{dashInfo.error}</div>}
            </div>

            {/* Drop-In Plugins */}
            <div className="p-3 rounded-2xl bg-slate-900/80 border border-white/10 space-y-2">
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <Puzzle className="w-4 h-4 text-purple-400" /> Drop-In Plugins ({plugins.length})
              </span>
              {plugins.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  No drop-in plugins found in <code>plugins/</code>. Ask Project Prometheus to synthesize a plugin or drop any <code>.py</code> plugin file into <code>plugins/</code>!
                </p>
              ) : (
                plugins.map((p) => (
                  <div key={p.name} className="p-2 rounded-xl bg-slate-950 border border-white/10 flex items-center justify-between">
                    <div>
                      <div className="font-mono font-bold text-slate-200">{p.name}</div>
                      <div className="text-[10px] text-slate-400">{p.description}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await ultronClient.togglePlugin(p.name, !p.enabled)
                        loadCatalog()
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                        p.enabled ? 'bg-emerald-600/40 text-emerald-200' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.enabled ? 'ENABLED' : 'DISABLED'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Live Output Console */}
        {toolOutput && (
          <div className="p-2.5 rounded-xl bg-black/80 border border-cyan-500/30 font-mono text-[11px] text-cyan-200 whitespace-pre-wrap max-h-[140px] overflow-y-auto">
            <div className="flex items-center justify-between text-[10px] text-cyan-400 mb-1 border-b border-cyan-500/20 pb-1">
              <span className="flex items-center gap-1"><Terminal className="w-3 h-3" /> ANATONY EXECUTION OUTPUT</span>
              <button onClick={() => setToolOutput('')} className="text-slate-400 hover:text-white">Clear</button>
            </div>
            {toolOutput}
          </div>
        )}
      </div>
    </div>
  )
}
