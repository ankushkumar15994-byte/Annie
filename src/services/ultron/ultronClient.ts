export const ULTRON_BASE_URL = 'http://127.0.0.1:8055'

export interface UltronToolDecl {
  name: string
  description: string
  parameters?: Record<string, any>
  behavior?: string
}

export interface UltronActiveTask {
  name: string
  category:
    | 'IDLE'
    | 'SEARCH'
    | 'PURGE'
    | 'GHOST'
    | 'SWARM'
    | 'SENTRY'
    | 'MATRIX'
    | 'CODE'
    | 'SONIC'
    | 'WORKSPACE'
    | 'COGNITION'
  label: string
  details: string
  updatedAt: number
}

export interface UltronConfirmRequest {
  title: string
  detail: string
  at: number
}

export interface UltronTelemetry {
  cpu: number
  ramPercent: number
  ramUsedGB: number
  ramTotalGB: number
  batteryPercent: number | null
  batteryPlugged: boolean | null
  gpuName: string
  gpuLoad: number
  gpuTemp: number
  gpuVramUsed: number
  gpuVramTotal: number
  chronos?: {
    activeWindow?: string
    category?: string
    overdrive?: boolean
    watchdogActive?: boolean
    focusMinutes?: number
  }
  gesture?: {
    running?: boolean
    lastGesture?: string
  }
  voiceWarp?: boolean
  voiceWarpIntensity?: number
  activeTask?: UltronActiveTask
}

export interface UltronEvent {
  id?: number
  type: string
  timestamp?: number
  payload: any
}

export interface CerebroResponse {
  metrics: {
    node_count: number
    edge_count: number
    density: number
    node_types: Record<string, number>
    storage_path: string
  }
  matches: Array<{
    entity: string
    type: string
    label: string
    relevance_score: number
    properties: Record<string, any>
    connections: Array<{
      direction: string
      relation: string
      target?: string
      source?: string
      label: string
    }>
  }>
  nodes: Array<{
    id: number
    entity: string
    type: string
    label: string
    properties: Record<string, any>
  }>
  edges: Array<{
    source: number
    target: number
    relation: string
    weight: number
  }>
}

class UltronClient {
  private cachedTools: UltronToolDecl[] = []
  private lastToolFetch = 0

  public async getHealth(): Promise<any | null> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/health`)
      if (!res.ok) return null
      return await res.json()
    } catch {
      return null
    }
  }

  public async getTools(force = false): Promise<UltronToolDecl[]> {
    const now = Date.now()
    if (!force && this.cachedTools.length > 0 && now - this.lastToolFetch < 15000) {
      return this.cachedTools
    }
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/tools`)
      if (!res.ok) return this.cachedTools
      const data = await res.json()
      if (Array.isArray(data.tools)) {
        this.cachedTools = data.tools
        this.lastToolFetch = now
      }
      return this.cachedTools
    } catch {
      return this.cachedTools
    }
  }

  public async getToolsCatalog(): Promise<{
    count: number
    tools: UltronToolDecl[]
    actionNames: string[]
    inlineNames: string[]
    plugins: Array<{ name: string; description: string; file: string; valid: boolean; error: string; enabled: boolean }>
  } | null> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/tools`)
      if (!res.ok) return null
      const data = await res.json()
      if (Array.isArray(data.tools)) {
        this.cachedTools = data.tools
        this.lastToolFetch = Date.now()
      }
      return data
    } catch {
      return null
    }
  }

  public async executeTool(
    name: string,
    parameters: Record<string, any> = {}
  ): Promise<{ success: boolean; result: string; scheduling?: string; undoHistory?: string[]; error?: string }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, parameters }),
      })
      const data = await res.json()
      if (name === 'self_evolution') {
        this.lastToolFetch = 0 // Refresh tools list if Project Prometheus created a new action!
      }
      return data
    } catch (e: any) {
      return { success: false, result: `Backend offline: ${e.message}`, error: e.message }
    }
  }

  public async getTelemetry(): Promise<UltronTelemetry | null> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/telemetry`)
      if (!res.ok) return null
      return await res.json()
    } catch {
      return null
    }
  }

  public async confirmAction(accepted: boolean): Promise<boolean> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  public async getUndoHistory(): Promise<string[]> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/undo`)
      if (!res.ok) return []
      const data = await res.json()
      return Array.isArray(data.history) ? data.history : []
    } catch {
      return []
    }
  }

  public async undoLast(): Promise<{ result: string; history: string[] }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/undo`, { method: 'POST' })
      return await res.json()
    } catch (e: any) {
      return { result: `Undo failed: ${e.message}`, history: [] }
    }
  }

  public async queryCerebro(q = '', topK = 10): Promise<CerebroResponse | null> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/cerebro?q=${encodeURIComponent(q)}&top_k=${topK}`)
      if (!res.ok) return null
      return await res.json()
    } catch {
      return null
    }
  }

  public async addCerebroNode(payload: {
    entity: string
    node_type?: string
    label?: string
    properties?: Record<string, any>
    link_to?: string
    relation?: string
  }): Promise<boolean> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/cerebro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return res.ok
    } catch {
      return false
    }
  }

  public async togglePlugin(name: string, enabled: boolean): Promise<boolean> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/plugins/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, enabled }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  public async saveConfig(cfg: Record<string, any>): Promise<boolean> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      })
      return res.ok
    } catch {
      return false
    }
  }

  public async getOllamaModels(): Promise<{ running: boolean; url?: string; models: Array<{ name: string; size: number; capabilities: string[] }> }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/ollama/models`)
      if (!res.ok) return { running: false, models: [] }
      return await res.json()
    } catch {
      return { running: false, models: [] }
    }
  }

  public async ensureOllama(): Promise<{ running: boolean; url?: string; error?: string; models: Array<{ name: string; size: number; capabilities: string[] }> }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/ollama/ensure`, { method: 'POST' })
      if (!res.ok) return { running: false, models: [] }
      return await res.json()
    } catch (e: any) {
      return { running: false, error: e?.message, models: [] }
    }
  }

  public async startDashboard(): Promise<{ running: boolean; url?: string; manualUrl?: string; key?: string; error?: string }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/dashboard/start`, { method: 'POST' })
      return await res.json()
    } catch (e: any) {
      return { running: false, error: e.message }
    }
  }

  public async newDashboardKey(): Promise<{ ok: boolean; key?: string; url?: string }> {
    try {
      const res = await fetch(`${ULTRON_BASE_URL}/api/ultron/dashboard/new-key`, { method: 'POST' })
      return await res.json()
    } catch {
      return { ok: false }
    }
  }

  public subscribeEvents(onEvent: (evt: UltronEvent) => void): () => void {
    let es: EventSource | null = null
    let closed = false

    const connect = () => {
      if (closed) return
      try {
        es = new EventSource(`${ULTRON_BASE_URL}/api/ultron/events`)
        es.onmessage = (msg) => {
          try {
            const parsed = JSON.parse(msg.data)
            onEvent(parsed)
          } catch {}
        }
        es.onerror = () => {
          es?.close()
          es = null
          if (!closed) {
            setTimeout(connect, 3000)
          }
        }
      } catch {
        if (!closed) setTimeout(connect, 3000)
      }
    }

    connect()
    return () => {
      closed = true
      es?.close()
    }
  }
}

export const ultronClient = new UltronClient()
