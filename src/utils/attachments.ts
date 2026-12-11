import type { AttachmentKind, UploadedAttachment } from '../types'

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'py', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'json', 'csv', 'tsv', 'log', 'yaml', 'yml', 'xml', 'html', 'htm', 'css',
  'scss', 'less', 'sh', 'bash', 'bat', 'cmd', 'ps1', 'sql', 'env', 'ini',
  'cfg', 'conf', 'toml', 'java', 'c', 'cpp', 'cc', 'h', 'hpp', 'cs', 'go',
  'rs', 'rb', 'php', 'swift', 'kt', 'r', 'gitignore',
])

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'flv', 'wmv', 'mpeg', 'mpg'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'])

const MAX_INLINE_BYTES = 12 * 1024 * 1024
const MAX_TEXT_CHARS = 45000

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, idx)
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}

function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.')
  return parts.length > 1 ? parts[parts.length - 1] : ''
}

export function inferMimeType(file: File): string {
  if (file.type) return file.type
  const ext = getExtension(file.name)
  if (VIDEO_EXTENSIONS.has(ext)) return ext === 'mov' ? 'video/quicktime' : `video/${ext === 'mkv' ? 'x-matroska' : ext}`
  if (IMAGE_EXTENSIONS.has(ext)) return ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
  if (AUDIO_EXTENSIONS.has(ext)) return `audio/${ext}`
  if (ext === 'pdf') return 'application/pdf'
  if (TEXT_EXTENSIONS.has(ext)) return 'text/plain'
  return 'application/octet-stream'
}

export function classifyAttachment(file: File, mimeType: string): AttachmentKind {
  const ext = getExtension(file.name)
  if (mimeType.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (mimeType.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (mimeType.startsWith('audio/') || AUDIO_EXTENSIONS.has(ext)) return 'audio'
  if (
    mimeType.startsWith('text/') ||
    mimeType === 'application/json' ||
    mimeType === 'application/xml' ||
    mimeType === 'application/javascript' ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return 'text'
  }
  return 'document'
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

async function extractVideoMetadataAndFrames(
  objectUrl: string,
  maxFrames: number = 3
): Promise<{ durationSec?: number; frames: string[] }> {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'
    video.src = objectUrl

    let finished = false
    const done = (result: { durationSec?: number; frames: string[] }) => {
      if (finished) return
      finished = true
      clearTimeout(guardTimer)
      video.removeAttribute('src')
      video.load()
      resolve(result)
    }

    const guardTimer = setTimeout(() => {
      done({ frames: [] })
    }, 4500)

    video.onerror = () => done({ frames: [] })

    video.onloadedmetadata = async () => {
      const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined
      const frames: string[] = []
      const width = video.videoWidth || 0
      const height = video.videoHeight || 0
      if (!width || !height) {
        done({ durationSec, frames })
        return
      }

      const scale = Math.min(1, 640 / width)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        done({ durationSec, frames })
        return
      }

      const ratios = maxFrames === 1 ? [0.1] : [0.15, 0.5, 0.85]
      const targets = durationSec ? ratios.map((r) => Math.max(0.05, Math.min(durationSec - 0.05, durationSec * r))) : [0]

      for (const targetTime of targets) {
        try {
          await new Promise<void>((seekResolve) => {
            const seekTimeout = setTimeout(seekResolve, 1200)
            video.onseeked = () => {
              clearTimeout(seekTimeout)
              seekResolve()
            }
            video.currentTime = targetTime
          })
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
          const b64 = dataUrl.split(',')[1]
          if (b64) frames.push(b64)
        } catch {
          break
        }
      }

      done({ durationSec, frames })
    }
  })
}

export async function processUploadedFiles(fileList: FileList | File[]): Promise<UploadedAttachment[]> {
  const files = Array.from(fileList)
  const processed: UploadedAttachment[] = []

  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const mimeType = inferMimeType(file)
    const kind = classifyAttachment(file, mimeType)
    const localPath = typeof (file as any).path === 'string' && (file as any).path ? (file as any).path : undefined
    const previewUrl =
      kind === 'image' || kind === 'video' || kind === 'audio' ? URL.createObjectURL(file) : undefined

    const item: UploadedAttachment = {
      id: `att-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mimeType,
      size: file.size,
      kind,
      previewUrl,
      localPath,
    }

    try {
      if (kind === 'text') {
        const rawText = await file.text()
        item.textContent =
          rawText.length > MAX_TEXT_CHARS
            ? `${rawText.slice(0, MAX_TEXT_CHARS)}\n\n...[truncated after ${MAX_TEXT_CHARS} chars]`
            : rawText
      } else if (kind === 'image' && file.size <= MAX_INLINE_BYTES) {
        item.base64Data = await fileToBase64(file)
      } else if (kind === 'video') {
        if (previewUrl) {
          const meta = await extractVideoMetadataAndFrames(previewUrl, 3)
          item.durationSec = meta.durationSec
          if (meta.frames.length > 0) {
            item.videoFrames = meta.frames
          }
        }
        const geminiVideoMime =
          mimeType === 'video/mp4' || mimeType === 'video/webm' || mimeType === 'video/quicktime' || mimeType === 'video/mpeg'
        if (geminiVideoMime && file.size <= MAX_INLINE_BYTES) {
          item.base64Data = await fileToBase64(file)
        }
      } else if ((kind === 'audio' || mimeType === 'application/pdf') && file.size <= MAX_INLINE_BYTES) {
        item.base64Data = await fileToBase64(file)
      }
    } catch (err) {
      console.warn(`Attachment processing warning for ${file.name}:`, err)
    }

    processed.push(item)
  }

  return processed
}
