import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRM } from '@pixiv/three-vrm'
import type { MascotState } from '../../types'
import type { GlowTheme } from './ThemeModal'

interface VrmAvatarProps {
  state: MascotState
  mode: 'chibi' | 'full'
  size?: number
  theme?: GlowTheme
}

export const VrmAvatar: React.FC<VrmAvatarProps> = ({ state, mode, size = 180, theme = 'pink' }) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [modelLoaded, setModelLoaded] = useState(false)
  const [modelError, setModelError] = useState(false)
  const [statusText, setStatusText] = useState('Loading 3D VRM Engine...')

  // Get theme glow color
  const getGlowColor = () => {
    if (state === 'listening') return '#38bdf8' // Cyan
    if (state === 'thinking') return '#a855f7'  // Purple
    if (state === 'working') return '#eab308'   // Gold
    if (state === 'happy') return '#22c55e'     // Green

    switch (theme) {
      case 'cyan': return '#06b6d4'
      case 'green': return '#10b981'
      case 'gold': return '#f59e0b'
      case 'purple': return '#a855f7'
      case 'pink':
      default: return '#ec4899'
    }
  }

  useEffect(() => {
    if (!containerRef.current) return

    const width = containerRef.current.clientWidth || (mode === 'full' ? 320 : size)
    const height = containerRef.current.clientHeight || (mode === 'full' ? 400 : size)

    // 1. Scene Setup
    const scene = new THREE.Scene()

    // 2. Camera Setup
    const camera = new THREE.PerspectiveCamera(30.0, width / height, 0.1, 20.0)
    camera.position.set(0.0, 1.35, mode === 'full' ? 2.2 : 1.6)

    // 3. Renderer Setup
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    containerRef.current.innerHTML = ''
    containerRef.current.appendChild(renderer.domElement)

    // 4. Lighting Setup
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.9)
    scene.add(ambientLight)

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.2)
    dirLight.position.set(1.0, 2.0, 2.0)
    scene.add(dirLight)

    const rimLight = new THREE.DirectionalLight(new THREE.Color(getGlowColor()), 1.5)
    rimLight.position.set(-2.0, 1.5, -1.5)
    scene.add(rimLight)

    // 5. 3D Cyber Placeholder / Hologram Sphere (Shown if no VRM loaded yet)
    const placeholderGroup = new THREE.Group()
    placeholderGroup.position.set(0, 1.35, 0)
    const sphereGeo = new THREE.IcosahedronGeometry(0.35, 2)
    const sphereMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(getGlowColor()), wireframe: true })
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat)
    placeholderGroup.add(sphereMesh)

    // Core glow
    const coreGeo = new THREE.SphereGeometry(0.2, 16, 16)
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(getGlowColor()), transparent: true, opacity: 0.7 })
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    placeholderGroup.add(coreMesh)

    scene.add(placeholderGroup)

    // 6. VRM Loader Setup
    let currentVrm: VRM | null = null
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser))

    setStatusText('Looking for public/models/avatar.vrm...')
    loader.load(
      'models/avatar.vrm',
      (gltf) => {
        const vrm = gltf.userData.vrm as VRM
        if (vrm) {
          scene.remove(placeholderGroup)
          scene.add(vrm.scene)
          currentVrm = vrm

          // Center model facing camera
          vrm.scene.rotation.y = Math.PI

          // Adjust camera to look at head/chest
          const headBone = vrm.humanoid?.getNormalizedBoneNode('head')
          if (headBone) {
            const headPos = new THREE.Vector3()
            headBone.getWorldPosition(headPos)
            camera.position.set(0.0, headPos.y, mode === 'full' ? 2.2 : 1.6)
            camera.lookAt(0.0, headPos.y - 0.1, 0.0)
          }

          setModelLoaded(true)
          setModelError(false)
        }
      },
      (progress) => {
        const percent = Math.round((progress.loaded / (progress.total || 1)) * 100)
        setStatusText(`Loading VRM Avatar... ${percent}%`)
      },
      (err) => {
        console.warn('VRM Model not found or error loading:', err)
        setModelLoaded(false)
        setModelError(true)
        setStatusText('Waiting for avatar.vrm...')
      }
    )

    // 7. Mouse Tracking Setup
    let mouseX = 0
    let mouseY = 0
    const handleMouseMove = (event: MouseEvent) => {
      mouseX = (event.clientX / window.innerWidth) * 2 - 1
      mouseY = -(event.clientY / window.innerHeight) * 2 + 1
    }
    window.addEventListener('mousemove', handleMouseMove)

    // 8. Animation Loop
    const clock = new THREE.Clock()
    let blinkTimer = 0
    let isBlinking = false
    let blinkProgress = 0

    let animationFrameId: number

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate)
      const delta = clock.getDelta()
      const elapsed = clock.getElapsedTime()

      // Animate placeholder if model not loaded
      if (!currentVrm) {
        placeholderGroup.rotation.y = elapsed * 0.8
        placeholderGroup.rotation.x = Math.sin(elapsed * 0.5) * 0.2
        const scale = 1.0 + Math.sin(elapsed * 3) * 0.05
        placeholderGroup.scale.set(scale, scale, scale)
      } else {
        // VRM Updates
        currentVrm.update(delta)

        // a) Eye Blinking System
        blinkTimer += delta
        if (blinkTimer > 4.0 && !isBlinking) {
          isBlinking = true
          blinkProgress = 0
          blinkTimer = 0
        }

        if (isBlinking) {
          blinkProgress += delta * 6.0 // Quick blink speed
          if (blinkProgress <= 1.0) {
            // Closing eyes
            currentVrm.expressionManager?.setValue('blink', Math.sin(blinkProgress * Math.PI))
          } else {
            currentVrm.expressionManager?.setValue('blink', 0.0)
            isBlinking = false
          }
        }

        // b) Lip-Syncing System when Speaking
        if (state === 'speaking') {
          const mouthVal = Math.max(0, Math.sin(elapsed * 15) * 0.6 + Math.cos(elapsed * 23) * 0.3)
          currentVrm.expressionManager?.setValue('aa', mouthVal)
        } else {
          currentVrm.expressionManager?.setValue('aa', 0.0)
        }

        // c) Emotional Expression Mapping
        if (state === 'happy') {
          currentVrm.expressionManager?.setValue('happy', 0.8)
        } else if (state === 'thinking') {
          currentVrm.expressionManager?.setValue('surprised', 0.4)
        } else {
          currentVrm.expressionManager?.setValue('happy', 0.1) // Default sweet expression
          currentVrm.expressionManager?.setValue('surprised', 0.0)
        }

        // d) Subtle Breathing & Idle Body Motion
        const chest = currentVrm.humanoid?.getNormalizedBoneNode('chest')
        if (chest) {
          chest.rotation.x = Math.sin(elapsed * 2.0) * 0.03
          chest.rotation.z = Math.cos(elapsed * 1.5) * 0.02
        }

        const head = currentVrm.humanoid?.getNormalizedBoneNode('head')
        if (head) {
          // Gently look toward mouse cursor
          head.rotation.y = THREE.MathUtils.lerp(head.rotation.y, mouseX * 0.35, 0.05)
          head.rotation.x = THREE.MathUtils.lerp(head.rotation.x, mouseY * 0.2, 0.05)
        }
      }

      renderer.render(scene, camera)
    }

    animate()

    // Resize handler
    const handleResize = () => {
      if (!containerRef.current) return
      const newW = containerRef.current.clientWidth || (mode === 'full' ? 320 : size)
      const newH = containerRef.current.clientHeight || (mode === 'full' ? 400 : size)
      camera.aspect = newW / newH
      camera.updateProjectionMatrix()
      renderer.setSize(newW, newH)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      cancelAnimationFrame(animationFrameId)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('resize', handleResize)
      renderer.dispose()
    }
  }, [mode, size, state, theme])

  const isFull = mode === 'full'

  return (
    <div 
      className={`relative flex flex-col items-center justify-center overflow-hidden transition-all duration-500 ${
        isFull ? 'w-full h-full max-h-[340px] rounded-3xl border-2 border-white/20 shadow-2xl bg-slate-950/60 backdrop-blur-md' : 'rounded-full'
      }`}
      style={{
        width: isFull ? '100%' : size,
        height: isFull ? '100%' : size,
        filter: `drop-shadow(0 0 20px ${getGlowColor()})`
      }}
    >
      {/* 3D Canvas Container */}
      <div ref={containerRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Cyber Grid Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-40 pointer-events-none" />

      {/* Status Overlay when Model is not found yet */}
      {modelError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-slate-950/80 backdrop-blur-sm animate-fade-in pointer-events-none">
          <div className="w-12 h-12 rounded-full bg-pink-500/20 border border-pink-500/50 flex items-center justify-center mb-2 animate-bounce">
            <span className="text-2xl">🌟</span>
          </div>
          <h4 className="text-white font-bold text-sm tracking-wide mb-1">3D VRM ENGINE ACTIVE</h4>
          <p className="text-slate-300 text-xs max-w-[200px] leading-relaxed mb-3">
            Drop your exported <code className="text-pink-400 font-mono bg-white/10 px-1 rounded">avatar.vrm</code> file into:
          </p>
          <div className="bg-slate-900/90 border border-white/15 px-2.5 py-1.5 rounded-lg text-[10px] font-mono text-cyan-300 shadow-inner">
            public/models/avatar.vrm
          </div>
          <p className="text-[10px] text-pink-400/90 mt-2 font-medium animate-pulse">
            ⚡ {statusText}
          </p>
        </div>
      )}

      {/* Speaking Indicator Badge */}
      {state === 'speaking' && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-pink-500/80 backdrop-blur-md text-white font-bold text-[10px] flex items-center gap-1.5 shadow-lg animate-pulse whitespace-nowrap z-10">
          <span className="w-2 h-2 rounded-full bg-white animate-ping" /> Speaking in 3D...
        </div>
      )}

      {/* State Badge Top Left */}
      <div className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/60 backdrop-blur-md border border-white/10 text-[9px] font-mono text-cyan-400 uppercase tracking-widest pointer-events-none">
        {modelLoaded ? '🟢 3D VRM ONLINE' : '🟡 3D ENGINE STANDBY'}
      </div>
    </div>
  )
}
