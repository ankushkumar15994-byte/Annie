import React, { useEffect, useRef } from 'react'
import type { MascotState } from '../../types'
import type { UltronActiveTask } from '../../services/ultron/ultronClient'

interface HolographicHUDProps {
  state: MascotState
  activeTask: UltronActiveTask
  audioLevel?: number
  accentColor?: string
  compact?: boolean
}

const CATEGORY_COLORS: Record<string, string> = {
  IDLE: '#ff1e2d',
  SEARCH: '#00e5ff',
  PURGE: '#ff5500',
  GHOST: '#00ff99',
  SWARM: '#a855f7',
  SENTRY: '#ff003c',
  MATRIX: '#38bdf8',
  CODE: '#22c55e',
  SONIC: '#f43f5e',
  WORKSPACE: '#06b6d4',
  COGNITION: '#c084fc',
}

export const HolographicHUD: React.FC<HolographicHUDProps> = ({
  state,
  activeTask,
  audioLevel = 0,
  accentColor,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stateRef = useRef({ state, activeTask, audioLevel })
  stateRef.current = { state, activeTask, audioLevel }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    let t = 0

    // Pre-seeded particles & drones
    const drones = Array.from({ length: 6 }, (_, i) => ({
      angle: (i / 6) * Math.PI * 2,
      speed: 0.7 + (i % 3) * 0.25,
      rx: 1.2 + (i % 2) * 0.16,
      ry: 0.55 + (i % 3) * 0.1,
      tilt: (i - 2.5) * 0.12,
    }))

    const embers = Array.from({ length: 36 }, () => ({
      x: (Math.random() - 0.5) * 240,
      y: (Math.random() - 0.5) * 200,
      vx: (Math.random() - 0.5) * 1.4,
      vy: -0.6 - Math.random() * 1.6,
      life: Math.random(),
    }))

    const hexLines = Array.from({ length: 14 }, (_, i) => {
      const ops = ['MOV', 'XOR', 'CALL', 'PUSH', 'LEA', 'CMP', 'RET', 'SHL']
      const regs = ['RAX', 'RCX', 'RDX', 'R8', 'R12', 'RSP']
      return `0x${(0x1000 + i * 0x137).toString(16).toUpperCase()}  ${ops[i % ops.length]}  ${regs[i % regs.length]}, ${regs[(i + 2) % regs.length]}`
    })

    const render = () => {
      t += 0.016
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth || 320
      const h = canvas.clientHeight || 280
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr
        canvas.height = h * dpr
      }
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)

      const { state: curState, activeTask: task, audioLevel: lvl } = stateRef.current
      const cat = task?.category || 'IDLE'
      const primary = accentColor || CATEGORY_COLORS[cat] || '#ff1e2d'
      const cx = w / 2
      const cy = h / 2
      const R = Math.min(w, h) * (compact ? 0.34 : 0.33)
      const pulse = curState === 'speaking' ? 0.15 + lvl * 0.35 : curState === 'thinking' ? 0.2 : 0.08
      const glowAlpha = 0.35 + Math.sin(t * 3.5) * 0.12 + pulse

      // 1. Ambient Holographic Radial Glow
      const grad = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.65)
      grad.addColorStop(0, `${primary}44`)
      grad.addColorStop(0.55, `${primary}14`)
      grad.addColorStop(1, 'transparent')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)

      // 2. Outer Counter-Rotating Telemetry Rings (Always Active)
      ctx.save()
      ctx.translate(cx, cy)

      // Outer dashed azimuth ring
      ctx.save()
      ctx.rotate(t * 0.35)
      ctx.strokeStyle = `${primary}88`
      ctx.lineWidth = 1.5
      ctx.setLineDash([8, 12, 3, 12])
      ctx.beginPath()
      ctx.arc(0, 0, R * 1.25, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      // Mid segmented ring
      ctx.save()
      ctx.rotate(-t * 0.6)
      ctx.strokeStyle = primary
      ctx.lineWidth = 2.2
      for (let i = 0; i < 6; i++) {
        const a0 = (i * Math.PI) / 3 + 0.1
        const a1 = a0 + Math.PI / 3 - 0.25
        ctx.beginPath()
        ctx.arc(0, 0, R * 1.05, a0, a1)
        ctx.stroke()
      }
      ctx.restore()

      // 3. Task-Specific Procedural Overlay (11 Modes from Ultron core/task_animator.py)
      if (cat === 'SEARCH') {
        // 360-degree Radar Sweep + Sonar Rings
        const sweep = (t * 2.4) % (Math.PI * 2)
        ctx.save()
        ctx.rotate(sweep)
        const rg = ctx.createLinearGradient(0, 0, R * 1.1, 0)
        rg.addColorStop(0, `${primary}88`)
        rg.addColorStop(1, 'transparent')
        ctx.fillStyle = rg
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.arc(0, 0, R * 1.15, -0.35, 0.35)
        ctx.closePath()
        ctx.fill()
        ctx.restore()

        for (let k = 0; k < 3; k++) {
          const rProg = ((t * 0.8 + k * 0.33) % 1)
          ctx.strokeStyle = `rgba(0, 229, 255, ${(1 - rProg) * 0.7})`
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.arc(0, 0, R * (0.3 + rProg * 1.0), 0, Math.PI * 2)
          ctx.stroke()
        }
      } else if (cat === 'PURGE') {
        // Horizontal Laser Incinerator + Rising Molten Embers
        const ly = Math.sin(t * 3.2) * R * 1.1
        ctx.strokeStyle = '#ff5500'
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(-R * 1.3, ly)
        ctx.lineTo(R * 1.3, ly)
        ctx.stroke()

        embers.forEach((e) => {
          e.y += e.vy
          e.x += e.vx
          e.life -= 0.015
          if (e.life <= 0 || e.y < -R * 1.3) {
            e.x = (Math.random() - 0.5) * R * 1.8
            e.y = R * 1.1
            e.life = 1
          }
          ctx.fillStyle = `rgba(255, ${Math.floor(80 + e.life * 140)}, 20, ${e.life})`
          ctx.beginPath()
          ctx.arc(e.x, e.y, 2.2, 0, Math.PI * 2)
          ctx.fill()
        })
      } else if (cat === 'GHOST') {
        // Organic Bezier Crosshair + Targeting Brackets
        const gx = Math.cos(t * 1.7) * R * 0.65
        const gy = Math.sin(t * 2.3) * R * 0.55
        ctx.strokeStyle = '#00ff99'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(gx, gy, 14, 0, Math.PI * 2)
        ctx.moveTo(gx - 22, gy)
        ctx.lineTo(gx + 22, gy)
        ctx.moveTo(gx, gy - 22)
        ctx.lineTo(gx, gy + 22)
        ctx.stroke()
      } else if (cat === 'SWARM') {
        // Orbiting 3D Stealth Drone Fleet
        drones.forEach((d, idx) => {
          const ang = d.angle + t * d.speed
          const x = Math.cos(ang) * R * d.rx
          const y = Math.sin(ang) * R * d.ry
          const rx = x * Math.cos(d.tilt) - y * Math.sin(d.tilt)
          const ry = x * Math.sin(d.tilt) + y * Math.cos(d.tilt)
          const scale = 0.75 + 0.35 * Math.sin(ang)
          ctx.strokeStyle = `${primary}55`
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(rx, ry)
          ctx.stroke()

          ctx.fillStyle = '#e879f9'
          ctx.beginPath()
          ctx.arc(rx, ry, 4.5 * scale, 0, Math.PI * 2)
          ctx.fill()
          if (!compact) {
            ctx.fillStyle = '#f5d0fe'
            ctx.font = '9px monospace'
            ctx.fillText(`DRN-0${idx + 1}`, rx + 7, ry + 3)
          }
        })
      } else if (cat === 'SENTRY') {
        // Crimson Perimeter Hazard Lattice + Tactical Brackets
        ctx.strokeStyle = 'rgba(255, 0, 60, 0.75)'
        ctx.lineWidth = 2
        const b = R * 1.15
        const c = 18
        ;[
          [-b, -b, 1, 1],
          [b, -b, -1, 1],
          [-b, b, 1, -1],
          [b, b, -1, -1],
        ].forEach(([bx, by, sx, sy]) => {
          ctx.beginPath()
          ctx.moveTo(bx, by + sy * c)
          ctx.lineTo(bx, by)
          ctx.lineTo(bx + sx * c, by)
          ctx.stroke()
        })
      } else if (cat === 'MATRIX') {
        // Rotating Isometric Wireframe Tesseract
        const s1 = R * 0.55
        const s2 = R * 0.92
        const rot = t * 0.9
        const drawSq = (size: number, offsetRot: number, col: string) => {
          const pts = [0, 1, 2, 3].map((i) => {
            const a = offsetRot + (i * Math.PI) / 2 + Math.PI / 4
            return [Math.cos(a) * size, Math.sin(a) * size]
          })
          ctx.strokeStyle = col
          ctx.lineWidth = 1.4
          ctx.beginPath()
          pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)))
          ctx.closePath()
          ctx.stroke()
          return pts
        }
        const p1 = drawSq(s1, rot, '#38bdf8')
        const p2 = drawSq(s2, -rot * 0.5, '#0ea5e988')
        ctx.strokeStyle = '#38bdf844'
        for (let i = 0; i < 4; i++) {
          ctx.beginPath()
          ctx.moveTo(p1[i][0], p1[i][1])
          ctx.lineTo(p2[i][0], p2[i][1])
          ctx.stroke()
        }
      } else if (cat === 'CODE' && !compact) {
        // Cascading Assembly / Hex Bytecode Stream
        ctx.font = '10px monospace'
        hexLines.forEach((line, i) => {
          const yPos = -R * 1.2 + ((i * 20 + t * 42) % (R * 2.4))
          ctx.fillStyle = i % 3 === 0 ? 'rgba(74, 222, 128, 0.7)' : 'rgba(34, 197, 94, 0.35)'
          ctx.fillText(line, -R * 1.35, yPos)
        })
      } else if (cat === 'SONIC') {
        // 32-Band Radial Spectrum Visualizer
        const bands = 32
        for (let i = 0; i < bands; i++) {
          const a = (i / bands) * Math.PI * 2 + t * 0.5
          const amp = (0.25 + 0.55 * Math.abs(Math.sin(t * 5 + i * 0.7)) + lvl * 0.4) * R * 0.45
          const x1 = Math.cos(a) * R * 0.85
          const y1 = Math.sin(a) * R * 0.85
          const x2 = Math.cos(a) * (R * 0.85 + amp)
          const y2 = Math.sin(a) * (R * 0.85 + amp)
          ctx.strokeStyle = '#fb7185'
          ctx.lineWidth = 2.2
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
      } else if (cat === 'COGNITION') {
        // Neural Synapse Nodes
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + t * 0.4
          const nx = Math.cos(a) * R * 1.1
          const ny = Math.sin(a) * R * 1.1
          ctx.strokeStyle = 'rgba(192, 132, 252, 0.35)'
          ctx.beginPath()
          ctx.moveTo(0, 0)
          ctx.lineTo(nx, ny)
          ctx.stroke()
          ctx.fillStyle = '#d8b4fe'
          ctx.beginPath()
          ctx.arc(nx, ny, 3.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      // 4. MCU Ultron Armored Face / Glowing Optics & Jaw Mesh
      const faceScale = R * 0.72
      ctx.save()

      // Metallic Cranial Crest / Helmet Silhouette
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.18 + glowAlpha * 0.3})`
      ctx.fillStyle = 'rgba(10, 14, 24, 0.78)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, -faceScale * 1.05)
      ctx.lineTo(faceScale * 0.72, -faceScale * 0.65)
      ctx.lineTo(faceScale * 0.82, faceScale * 0.15)
      ctx.lineTo(faceScale * 0.48, faceScale * 0.92)
      ctx.lineTo(0, faceScale * 1.08)
      ctx.lineTo(-faceScale * 0.48, faceScale * 0.92)
      ctx.lineTo(-faceScale * 0.82, faceScale * 0.15)
      ctx.lineTo(-faceScale * 0.72, -faceScale * 0.65)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()

      // Glowing Ultron Eyes (Slanted menacing / expressive optics)
      const eyeColor = curState === 'listening' ? '#38bdf8' : curState === 'happy' ? '#f472b6' : primary
      ctx.shadowColor = eyeColor
      ctx.shadowBlur = 16
      ctx.fillStyle = eyeColor

      const eyeSquint = curState === 'thinking' ? 0.55 : curState === 'surprised' ? 1.35 : 1.0
      // Left eye
      ctx.beginPath()
      ctx.moveTo(-faceScale * 0.56, -faceScale * 0.28)
      ctx.lineTo(-faceScale * 0.14, -faceScale * 0.12)
      ctx.lineTo(-faceScale * 0.22, -faceScale * (0.12 - 0.14 * eyeSquint))
      ctx.lineTo(-faceScale * 0.54, -faceScale * (0.28 - 0.11 * eyeSquint))
      ctx.closePath()
      ctx.fill()

      // Right eye
      ctx.beginPath()
      ctx.moveTo(faceScale * 0.56, -faceScale * 0.28)
      ctx.lineTo(faceScale * 0.14, -faceScale * 0.12)
      ctx.lineTo(faceScale * 0.22, -faceScale * (0.12 - 0.14 * eyeSquint))
      ctx.lineTo(faceScale * 0.54, -faceScale * (0.28 - 0.11 * eyeSquint))
      ctx.closePath()
      ctx.fill()
      ctx.shadowBlur = 0

      // Vibranium Vocal Mouth Matrix (Lip-Sync Waveform Bars)
      const bars = 9
      const mouthActive = curState === 'speaking' ? 0.4 + lvl * 0.9 : curState === 'listening' ? 0.3 : 0.1
      for (let i = 0; i < bars; i++) {
        const bx = (i - (bars - 1) / 2) * (faceScale * 0.12)
        const distCenter = 1 - Math.abs(i - (bars - 1) / 2) / 5
        const bh = faceScale * (0.06 + mouthActive * 0.28 * distCenter * (0.6 + 0.4 * Math.sin(t * 14 + i * 1.1)))
        ctx.fillStyle = eyeColor
        ctx.fillRect(bx - 2, faceScale * 0.45 - bh / 2, 4, Math.max(3, bh))
      }

      ctx.restore()
      ctx.restore()
      ctx.restore()

      rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafId)
  }, [accentColor, compact])

  const cat = activeTask?.category || 'IDLE'
  const color = accentColor || CATEGORY_COLORS[cat] || '#ff1e2d'

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center">
      <canvas ref={canvasRef} className="w-full h-full" />
      {!compact && (
        <div
          className="absolute top-2 left-3 px-2.5 py-1 rounded-lg bg-black/65 border text-[10px] font-mono tracking-wider uppercase flex items-center gap-2 backdrop-blur-md"
          style={{ borderColor: `${color}66`, color }}
        >
          <span className="w-2 h-2 rounded-full animate-ping" style={{ backgroundColor: color }} />
          <span>HUD // {cat}</span>
          {activeTask?.label && activeTask.label !== 'SYSTEM STANDBY' && (
            <span className="text-slate-300 normal-case truncate max-w-[180px]">— {activeTask.label}</span>
          )}
        </div>
      )}
    </div>
  )
}
