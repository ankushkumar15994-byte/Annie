/**
 * Reliable multi-tier clipboard copy for Electron, Vite dev, and web browsers.
 * Prefers native Electron `clipboard.writeText` IPC (never blocked by permissions/focus),
 * then falls back to `navigator.clipboard.writeText` and `document.execCommand('copy')`.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  const payload = String(text ?? '')
  if (!payload) return false

  // 1. Electron native clipboard IPC (guaranteed to work on desktop regardless of focus)
  try {
    if (typeof window !== 'undefined' && window.annieAPI?.copyText) {
      const res = await window.annieAPI.copyText(payload)
      if (res?.success) return true
    }
  } catch {}

  // 2. Modern Web Clipboard API
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload)
      return true
    }
  } catch {}

  // 3. Legacy textarea + execCommand fallback
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea')
      ta.value = payload
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.left = '-9999px'
      ta.style.top = '0'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (ok) return true
    }
  } catch {}

  return false
}
