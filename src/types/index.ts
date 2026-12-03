export type MascotState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'working' | 'happy' | 'surprised' | 'cheeky'
export type SpeakerId = 'annie' | 'ultron'
export type AttachmentKind = 'image' | 'video' | 'audio' | 'text' | 'document'

export interface UploadedAttachment {
  id: string
  name: string
  mimeType: string
  size: number
  kind: AttachmentKind
  previewUrl?: string
  localPath?: string
  base64Data?: string
  textContent?: string
  videoFrames?: string[]
  durationSec?: number
}

export interface ChatMessage {
  id: string
  sender: 'user' | 'annie' | 'system'
  speaker?: SpeakerId
  text: string
  attachments?: UploadedAttachment[]
  emotion?: MascotState
  timestamp: string
  taskResult?: any
}

export interface SystemStats {
  platform: string
  release: string
  arch: string
  totalMem: number
  freeMem: number
  cpus: number
  hostname: string
}

declare global {
  interface Window {
    annieAPI: {
      resizeWindow: (width: number, height: number) => Promise<void>
      setAlwaysOnTop: (flag: boolean) => Promise<void>
      minimizeWindow: () => Promise<void>
      closeWindow: () => Promise<void>
      getSystemInfo: () => Promise<SystemStats>
      executeCommand: (cmd: string) => Promise<any>
      listenVoice?: (timeoutSeconds?: number) => Promise<{ success: boolean; text: string; error?: string }>
      readFile: (filePath: string) => Promise<{ success: boolean; data?: string; error?: string }>
      writeFile: (filePath: string, content: string) => Promise<{ success: boolean; message?: string; error?: string }>
      takeScreenshot: () => Promise<{ success: boolean; base64?: string; error?: string }>
      copyText?: (text: string) => Promise<{ success: boolean; error?: string }>
      organizeFolder: (targetFolder?: string) => Promise<{ success: boolean; message: string; movedCount?: number }>
      launchApp: (appName: string) => Promise<{ success: boolean; message: string }>
      openUrl: (url: string) => Promise<{ success: boolean; message: string }>
      startPhoneGateway: (port?: number) => Promise<{ running: boolean; url: string; port: number; ip: string }>
      stopPhoneGateway: () => Promise<{ running: boolean }>
      getGatewayStatus: () => Promise<{ running: boolean; url: string; port: number; ip: string }>
      checkFolderClutter: (targetFolder?: string) => Promise<{ count: number; cluttered: boolean; folder: string }>
      getAdbStatus: () => Promise<{ connected: boolean; model: string; battery: string; message: string }>
      executeAdbCommand: (action: string, param?: string) => Promise<{ success: boolean; message: string }>
      onPhoneCommand: (callback: (cmd: string) => void) => void
      offPhoneCommand: () => void
    }
  }
}

