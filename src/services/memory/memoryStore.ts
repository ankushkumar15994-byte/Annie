export interface MemoryItem {
  id: string
  category: 'preference' | 'routine' | 'fact' | 'workflow'
  key: string
  value: string
  timestamp: string
}

export class MemoryStore {
  private memories: MemoryItem[] = []
  private readonly STORAGE_KEY = 'annie_long_term_memories'

  constructor() {
    this.loadMemories()
    if (this.memories.length === 0) {
      // Seed with default initial learning rules
      this.addMemory('preference', 'name', 'Master')
      this.addMemory('fact', 'os', 'Windows PC & Mobile Phone')
    }
  }

  private loadMemories() {
    const saved = localStorage.getItem(this.STORAGE_KEY)
    if (saved) {
      try {
        this.memories = JSON.parse(saved)
      } catch (e) {
        this.memories = []
      }
    }
  }

  private saveMemories() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.memories))
  }

  public addMemory(category: MemoryItem['category'], key: string, value: string): MemoryItem {
    // Check if key already exists, update it if so
    const existingIdx = this.memories.findIndex(m => m.key.toLowerCase() === key.toLowerCase() && m.category === category)
    const now = new Date().toISOString().split('T')[0]

    if (existingIdx !== -1) {
      this.memories[existingIdx].value = value
      this.memories[existingIdx].timestamp = now
      this.saveMemories()
      return this.memories[existingIdx]
    }

    const newItem: MemoryItem = {
      id: `mem-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      category,
      key,
      value,
      timestamp: now,
    }

    this.memories.push(newItem)
    this.saveMemories()
    return newItem
  }

  public deleteMemory(id: string) {
    this.memories = this.memories.filter(m => m.id !== id)
    this.saveMemories()
  }

  public getAllMemories(): MemoryItem[] {
    return [...this.memories]
  }

  /**
   * Evaluates user input and automatically extracts facts or preferences to learn over time.
   */
  public autoLearnFromInput(userInput: string): string | null {
    const lower = userInput.toLowerCase()
    
    if (lower.startsWith('my name is ') || lower.startsWith('call me ')) {
      const name = userInput.replace(/my name is |call me /i, '').trim()
      if (name) {
        this.addMemory('preference', 'name', name)
        return `Learned master's name: ${name}`
      }
    }

    if (lower.includes('i like ') || lower.includes('my favorite ')) {
      const parts = userInput.split(/i like |my favorite /i)
      if (parts[1]) {
        const val = parts[1].trim()
        this.addMemory('preference', `favorite-${val.split(' ')[0]}`, val)
        return `Learned preference: ${val}`
      }
    }

    if (lower.includes('remember that ') || lower.includes('learn that ')) {
      const fact = userInput.replace(/.*(?:remember that|learn that)\s+/i, '').trim()
      if (fact) {
        this.addMemory('fact', `custom-${Date.now().toString().slice(-4)}`, fact)
        return `Memorized fact: ${fact}`
      }
    }

    return null
  }

  /**
   * Generates a context string of learned memories to inject into LLM prompts.
   */
  public getPromptContext(): string {
    if (this.memories.length === 0) return ''
    const lines = this.memories.map(m => `- [${m.category.toUpperCase()}] ${m.key}: ${m.value}`)
    return `\n\nLEARNED LONG-TERM MEMORIES ABOUT MASTER:\n${lines.join('\n')}`
  }
}

export const memoryStore = new MemoryStore()
