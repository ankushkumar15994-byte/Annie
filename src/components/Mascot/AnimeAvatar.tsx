import React, { useEffect, useState } from 'react'
import type { MascotState } from '../../types'

import type { GlowTheme, AccessoryType, OutfitType } from './ThemeModal'
import { VrmAvatar } from './VrmAvatar'

interface AnimeAvatarProps {
  state: MascotState
  mode: 'chibi' | 'full'
  size?: number
  theme?: GlowTheme
  accessory?: AccessoryType
  outfit?: OutfitType
}

export const AnimeAvatar: React.FC<AnimeAvatarProps> = ({ state, mode, size = 180, theme = 'pink', accessory = 'none', outfit = 'photo-leather' }) => {
  const [isBlinking, setIsBlinking] = useState(false)
  const [mouthOpen, setMouthOpen] = useState(false)

  // Automatic blinking effect
  useEffect(() => {
    const blinkInterval = setInterval(() => {
      setIsBlinking(true)
      setTimeout(() => setIsBlinking(false), 200)
    }, Math.random() * 3000 + 2000)

    return () => clearInterval(blinkInterval)
  }, [])

  // Lip-sync simulation when speaking
  useEffect(() => {
    let speakInterval: any
    if (state === 'speaking') {
      speakInterval = setInterval(() => {
        setMouthOpen((prev) => !prev)
      }, 150)
    } else {
      setMouthOpen(false)
    }
    return () => clearInterval(speakInterval)
  }, [state])

  // Dynamic colors & glows based on state and user theme preference
  const getGlowColor = () => {
    if (state === 'listening') return 'rgba(56, 189, 248, 0.8)' // Cyan
    if (state === 'thinking') return 'rgba(168, 85, 247, 0.8)'  // Purple
    if (state === 'working') return 'rgba(234, 179, 8, 0.8)'    // Gold
    if (state === 'happy') return 'rgba(34, 197, 94, 0.8)'      // Green

    switch (theme) {
      case 'cyan': return 'rgba(6, 182, 212, 0.7)'
      case 'green': return 'rgba(16, 185, 129, 0.7)'
      case 'gold': return 'rgba(245, 158, 11, 0.7)'
      case 'purple': return 'rgba(168, 85, 247, 0.7)'
      case 'pink':
      default: return 'rgba(236, 72, 153, 0.6)'
    }
  }

  const isFull = mode === 'full'
  const viewBoxHeight = isFull ? 400 : 200

  if (outfit === 'vrm-3d') {
    return <VrmAvatar state={state} mode={mode} size={size} theme={theme} />
  }

  if (outfit === 'photo-leather') {
    return (
      <div 
        className={`relative flex items-center justify-center transition-all duration-500 ${isFull ? 'w-full h-full max-h-[340px]' : ''}`}
        style={{ 
          width: isFull ? '100%' : size, 
          height: isFull ? '100%' : size,
          filter: `drop-shadow(0 0 20px ${getGlowColor()})`
        }}
      >
        {/* Floating Aura Background */}
        <div 
          className="absolute inset-0 rounded-full animate-pulse opacity-30 blur-2xl pointer-events-none transition-colors duration-500"
          style={{ backgroundColor: getGlowColor() }}
        />

        {/* The Custom Uploaded High-Res Anime Avatar Image */}
        <div className={`relative overflow-hidden border-2 border-white/20 shadow-2xl transition-transform duration-300 ${state === 'speaking' ? 'animate-bounce-subtle scale-105' : 'hover:scale-105'} ${isFull ? 'h-full max-h-[320px] aspect-[3/4] rounded-3xl' : 'w-full h-full rounded-full'}`}>
          <img 
            src="/skins/leather-jacket.jpg" 
            alt="Annie Night Leather Jacket" 
            className="w-full h-full object-cover object-top select-none pointer-events-none"
          />
          {/* Subtle Cyber Grid / Hologram Overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-40 pointer-events-none" />
          
          {/* Speaking Indicator Badge */}
          {state === 'speaking' && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-pink-500/80 backdrop-blur-md text-white font-bold text-[10px] flex items-center gap-1.5 shadow-lg animate-pulse whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-white animate-ping" /> Speaking...
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div 
      className={`relative flex items-center justify-center transition-all duration-500 ${isFull ? 'w-full h-full' : ''}`}
      style={{ 
        width: isFull ? '100%' : size, 
        height: isFull ? '100%' : size,
        filter: `drop-shadow(0 0 18px ${getGlowColor()})`
      }}
    >
      {/* Floating Aura Background */}
      <div 
        className="absolute inset-0 rounded-full animate-pulse opacity-25 blur-xl pointer-events-none transition-colors duration-500"
        style={{ backgroundColor: getGlowColor() }}
      />

      <svg 
        viewBox={`0 0 200 ${viewBoxHeight}`} 
        className="w-full h-full overflow-visible transition-transform duration-300 hover:scale-105 select-none"
      >
        <defs>
          <linearGradient id="hairGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f472b6" />
            <stop offset="50%" stopColor="#c084fc" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id="skinGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fff1f2" />
            <stop offset="100%" stopColor="#fde047" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id="outfitGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            {outfit === 'school-uniform' ? (
              <>
                <stop offset="0%" stopColor="#1e3a8a" />
                <stop offset="100%" stopColor="#172554" />
              </>
            ) : outfit === 'gothic-lolita' ? (
              <>
                <stop offset="0%" stopColor="#450a0a" />
                <stop offset="100%" stopColor="#020617" />
              </>
            ) : outfit === 'netrunner-hoodie' ? (
              <>
                <stop offset="0%" stopColor="#090d16" />
                <stop offset="100%" stopColor="#06b6d4" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#1e1b4b" />
                <stop offset="100%" stopColor="#312e81" />
              </>
            )}
          </linearGradient>
        </defs>

        {/* --- FULL BODY TORSO & ARMS (Only rendered in 'full' mode) --- */}
        {isFull && (
          <g className="transition-all duration-700 animate-fade-in">
            {/* Cyber Outfit / Shoulders */}
            <path d="M40 180 Q100 170 160 180 L185 360 Q100 380 15 360 Z" fill="url(#outfitGrad)" stroke={outfit === 'gothic-lolita' ? '#dc2626' : outfit === 'netrunner-hoodie' ? '#06b6d4' : '#a855f7'} strokeWidth="2" />
            
            {/* Collar & Tie */}
            <path d="M70 180 L100 220 L130 180 Z" fill={outfit === 'netrunner-hoodie' ? '#0f172a' : '#ffffff'} />
            {outfit === 'school-uniform' ? (
              <polygon points="88,212 112,212 118,260 82,260" fill="#dc2626" /> /* Red Seifuku ribbon */
            ) : outfit === 'gothic-lolita' ? (
              <circle cx="100" cy="230" r="12" fill="#991b1b" stroke="#e2e8f0" strokeWidth="2" /> /* Crimson jewel cross */
            ) : outfit === 'netrunner-hoodie' ? (
              <path d="M85 210 L115 210 L100 270 Z" fill="#06b6d4" /> /* Cyan LED triangle */
            ) : (
              <polygon points="95,215 105,215 110,280 90,280" fill="#ec4899" /> /* Pink tie */
            )}
            
            {/* Arms / Hands (working pose or cheerful pose) */}
            {state === 'working' ? (
              <>
                {/* Typing arms */}
                <path d="M25 220 Q60 270 80 290" stroke="#fde047" strokeWidth="16" strokeLinecap="round" fill="none" />
                <path d="M175 220 Q140 270 120 290" stroke="#fde047" strokeWidth="16" strokeLinecap="round" fill="none" />
              </>
            ) : (
              <>
                {/* Cheerful resting arms */}
                <path d="M25 220 Q20 300 40 330" stroke="#1e1b4b" strokeWidth="22" strokeLinecap="round" fill="none" />
                <path d="M175 220 Q180 300 160 330" stroke="#1e1b4b" strokeWidth="22" strokeLinecap="round" fill="none" />
              </>
            )}

            {/* Floating Cyber Hologram elements around body */}
            <circle cx="50" cy="260" r="15" fill="none" stroke="#38bdf8" strokeWidth="1.5" strokeDasharray="4 2" className="animate-spin" style={{ transformOrigin: '50px 260px', animationDuration: '6s' }} />
            <circle cx="150" cy="280" r="20" fill="none" stroke="#c084fc" strokeWidth="1.5" strokeDasharray="6 3" className="animate-spin" style={{ transformOrigin: '150px 280px', animationDuration: '8s' }} />
          </g>
        )}

        {/* --- HEAD & HAIR BACK --- */}
        {/* Back Hair Strands */}
        <path d="M35 80 Q20 150 25 190 Q60 170 50 120 Z" fill="url(#hairGrad)" />
        <path d="M165 80 Q180 150 175 190 Q140 170 150 120 Z" fill="url(#hairGrad)" />

        {/* Neck */}
        <rect x="88" y="140" width="24" height="25" fill="#ffe4e6" rx="4" />

        {/* Head Shape */}
        <ellipse cx="100" cy="100" rx="55" ry="52" fill="#fff1f2" stroke="#f43f5e" strokeWidth="0.8" />
        
        {/* Cute Blush Cheeks */}
        <ellipse cx="65" cy="112" rx="10" ry="5" fill="#f43f5e" opacity="0.35" className="animate-pulse" />
        <ellipse cx="135" cy="112" rx="10" ry="5" fill="#f43f5e" opacity="0.35" className="animate-pulse" />

        {/* --- EYES --- */}
        {isBlinking || state === 'happy' || state === 'cheeky' ? (
          // Happy / Blinking Closed Arcs
          <>
            <path d="M55 95 Q70 82 85 95" stroke="#4c0519" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            <path d="M115 95 Q130 82 145 95" stroke="#4c0519" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          </>
        ) : state === 'surprised' ? (
          // Wide Surprised Eyes
          <>
            <circle cx="70" cy="95" r="14" fill="#1e1b4b" />
            <circle cx="70" cy="95" r="8" fill="#38bdf8" />
            <circle cx="67" cy="92" r="3" fill="#ffffff" />
            <circle cx="130" cy="95" r="14" fill="#1e1b4b" />
            <circle cx="130" cy="95" r="8" fill="#38bdf8" />
            <circle cx="127" cy="92" r="3" fill="#ffffff" />
          </>
        ) : (
          // Standard Bright Anime Eyes
          <>
            {/* Left Eye */}
            <ellipse cx="70" cy="95" rx="12" ry="14" fill="#1e1b4b" />
            <ellipse cx="70" cy="97" rx="9" ry="11" fill="url(#hairGrad)" />
            <circle cx="66" cy="89" r="4.5" fill="#ffffff" />
            <circle cx="74" cy="102" r="2" fill="#ffffff" />

            {/* Right Eye */}
            <ellipse cx="130" cy="95" rx="12" ry="14" fill="#1e1b4b" />
            <ellipse cx="130" cy="97" rx="9" ry="11" fill="url(#hairGrad)" />
            <circle cx="126" cy="89" r="4.5" fill="#ffffff" />
            <circle cx="134" cy="102" r="2" fill="#ffffff" />
          </>
        )}

        {/* --- MOUTH --- */}
        {mouthOpen ? (
          // Speaking / Open Mouth
          <ellipse cx="100" cy="125" rx="7" ry="9" fill="#9f1239" stroke="#4c0519" strokeWidth="1">
            <animate attributeName="ry" values="4;9;3;8" dur="0.3s" repeatCount="indefinite" />
          </ellipse>
        ) : state === 'happy' ? (
          // Big Cheerful Smile
          <path d="M88 122 Q100 134 112 122" stroke="#9f1239" strokeWidth="3" strokeLinecap="round" fill="none" />
        ) : state === 'thinking' ? (
          // Thinking O-mouth
          <circle cx="100" cy="125" r="5" fill="#9f1239" />
        ) : state === 'cheeky' ? (
          // Cat / Cheeky W-mouth
          <path d="M90 124 Q95 128 100 124 Q105 128 110 124" stroke="#9f1239" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        ) : (
          // Gentle Cute Smile
          <path d="M92 124 Q100 128 108 124" stroke="#9f1239" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        )}

        {/* --- FRONT HAIR & BANGS --- */}
        <path d="M45 75 Q70 45 100 50 Q130 45 155 75 Q135 60 100 68 Q65 60 45 75 Z" fill="url(#hairGrad)" />
        {/* Side Bangs */}
        <path d="M45 75 Q35 110 40 145 Q52 110 55 75 Z" fill="url(#hairGrad)" />
        <path d="M155 75 Q165 110 160 145 Q148 110 145 75 Z" fill="url(#hairGrad)" />
        {/* Center Cute Ahoge (Cowlick) */}
        <path d="M100 50 Q105 20 120 15 Q105 25 102 50 Z" fill="#f472b6" />

        {/* Equipped Head Accessories */}
        {accessory === 'cat-ears' ? (
          <g className="animate-bounce" style={{ animationDuration: '3s' }}>
            <polygon points="50,60 30,20 75,48" fill="#f472b6" stroke="#db2777" strokeWidth="1.5" />
            <polygon points="55,55 40,30 68,48" fill="#fbcfe8" />
            <polygon points="150,60 170,20 125,48" fill="#c084fc" stroke="#9333ea" strokeWidth="1.5" />
            <polygon points="145,55 160,30 132,48" fill="#f3e8ff" />
          </g>
        ) : accessory === 'headphones' ? (
          <g>
            <rect x="35" y="85" width="12" height="35" rx="6" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
            <rect x="153" y="85" width="12" height="35" rx="6" fill="#0f172a" stroke="#c084fc" strokeWidth="2" />
            <path d="M47 85 Q100 40 153 85" fill="none" stroke="#1e293b" strokeWidth="4" />
            <path d="M41 115 L60 132" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
            <circle cx="62" cy="133" r="3" fill="#22c55e" className="animate-ping" />
          </g>
        ) : accessory === 'glasses' ? (
          <g opacity="0.85">
            <rect x="63" y="93" width="30" height="18" rx="4" fill="rgba(6, 182, 212, 0.3)" stroke="#06b6d4" strokeWidth="1.5" />
            <rect x="107" y="93" width="30" height="18" rx="4" fill="rgba(6, 182, 212, 0.3)" stroke="#06b6d4" strokeWidth="1.5" />
            <line x1="93" y1="102" x2="107" y2="102" stroke="#06b6d4" strokeWidth="2" />
            <line x1="68" y1="96" x2="88" y2="108" stroke="#ffffff" strokeWidth="1" opacity="0.6" />
          </g>
        ) : (
          <>
            <polygon points="35,65 20,35 55,50" fill="#38bdf8" opacity="0.9" />
            <polygon points="165,65 180,35 145,50" fill="#c084fc" opacity="0.9" />
          </>
        )}
      </svg>
    </div>
  )
}
