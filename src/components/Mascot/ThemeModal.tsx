import React from 'react'
import { X, Palette, Sparkles, Headphones, Glasses, Heart } from 'lucide-react'

export type GlowTheme = 'pink' | 'cyan' | 'green' | 'gold' | 'purple'
export type AccessoryType = 'none' | 'headphones' | 'cat-ears' | 'glasses'
export type OutfitType = 'default-cyber' | 'school-uniform' | 'gothic-lolita' | 'netrunner-hoodie' | 'photo-leather' | 'vrm-3d'

export interface ThemeConfig {
  theme: GlowTheme
  accessory: AccessoryType
  outfit?: OutfitType
}

interface ThemeModalProps {
  config: ThemeConfig
  onChange: (newConfig: ThemeConfig) => void
  onClose: () => void
}

export const ThemeModal: React.FC<ThemeModalProps> = ({ config, onChange, onClose }) => {
  const themes: { id: GlowTheme; name: string; colorClass: string; borderClass: string }[] = [
    { id: 'pink', name: 'Cyber Sakura', colorClass: 'bg-pink-500', borderClass: 'border-pink-500' },
    { id: 'cyan', name: 'Neon Cyan', colorClass: 'bg-cyan-500', borderClass: 'border-cyan-500' },
    { id: 'green', name: 'Matrix Green', colorClass: 'bg-emerald-500', borderClass: 'border-emerald-500' },
    { id: 'gold', name: 'Solar Gold', colorClass: 'bg-amber-500', borderClass: 'border-amber-500' },
    { id: 'purple', name: 'Velvet Purple', colorClass: 'bg-purple-500', borderClass: 'border-purple-500' },
  ]

  const accessories: { id: AccessoryType; name: string; icon: React.ReactNode }[] = [
    { id: 'none', name: 'Standard Ribbons', icon: <Heart className="w-4 h-4" /> },
    { id: 'headphones', name: 'Mecha Headphones', icon: <Headphones className="w-4 h-4" /> },
    { id: 'cat-ears', name: 'Neko Cat Ears', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'glasses', name: 'Hacker Glasses', icon: <Glasses className="w-4 h-4" /> },
  ]

  const outfits: { id: OutfitType; name: string; badge: string; desc: string }[] = [
    { id: 'vrm-3d', name: '3D Live VRM Avatar', badge: '🌟 3D VTUBER', desc: 'Interactive 3D model with real-time blinking, gestures, and lip-sync' },
    { id: 'photo-leather', name: 'Night Leather Jacket', badge: '📸 PHOTO SKIN', desc: 'Custom uploaded high-res anime avatar' },
    { id: 'default-cyber', name: 'Cyber Sakura Suit', badge: '⚡ VECTOR', desc: 'Standard high-tech mecha outfit' },
    { id: 'school-uniform', name: 'Academy Seifuku', badge: '📚 VECTOR', desc: 'Classic navy school uniform with ribbon' },
    { id: 'gothic-lolita', name: 'Gothic Aristocrat', badge: '🦇 VECTOR', desc: 'Dark crimson and lace gothic dress' },
    { id: 'netrunner-hoodie', name: 'Hacker Netrunner', badge: '🌐 VECTOR', desc: 'Cyberpunk hoodie with neon LED collar' },
  ]

  const handleThemeClick = (t: GlowTheme) => {
    onChange({ ...config, theme: t })
  }

  const handleAccClick = (acc: AccessoryType) => {
    onChange({ ...config, accessory: acc })
  }

  const handleOutfitClick = (outfit: OutfitType) => {
    onChange({ ...config, outfit })
  }

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col p-6 animate-fade-in text-slate-100 select-none overflow-hidden">
      
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
        <div className="flex items-center gap-2.5">
          <Palette className="w-5 h-5 text-amber-400" />
          <h2 className="font-bold text-base tracking-wide bg-gradient-to-r from-amber-400 to-pink-400 bg-clip-text text-transparent">
            ANNIE // Aesthetic Customizer
          </h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-6 pr-1 font-sans text-xs">
        <div className="p-3.5 rounded-2xl bg-amber-950/30 border border-amber-500/20 flex items-start gap-3 text-amber-200">
          <Sparkles className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Customize Annie's cyber-glow aura and equip interactive accessories! Changes apply instantly in both full-body mode and chibi widget mode.
          </p>
        </div>

        {/* Section 1: Cyber Glow Themes */}
        <div className="space-y-3">
          <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block">
            1. Select Cyber Glow Theme
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {themes.map((t) => (
              <button
                key={t.id}
                onClick={() => handleThemeClick(t.id)}
                className={`p-3 rounded-2xl border flex items-center gap-3 transition-all ${
                  config.theme === t.id
                    ? `${t.borderClass} bg-slate-900/90 shadow-lg scale-[1.02] font-bold text-white`
                    : 'border-white/10 bg-slate-900/40 text-slate-400 hover:border-white/25 hover:text-slate-200'
                }`}
              >
                <div className={`w-4 h-4 rounded-full ${t.colorClass} shadow-sm`} />
                <span className="truncate text-xs font-mono">{t.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Section 2: Accessories */}
        <div className="space-y-3">
          <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block">
            2. Equip Head Accessory
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {accessories.map((acc) => (
              <button
                key={acc.id}
                onClick={() => handleAccClick(acc.id)}
                className={`p-3.5 rounded-2xl border flex items-center gap-3 transition-all ${
                  config.accessory === acc.id
                    ? 'border-pink-500 bg-pink-500/15 text-pink-300 font-bold shadow-md scale-[1.02]'
                    : 'border-white/10 bg-slate-900/40 text-slate-400 hover:border-white/25 hover:text-slate-200'
                }`}
              >
                <div className="p-2 rounded-xl bg-slate-800 text-slate-300">
                  {acc.icon}
                </div>
                <span className="truncate text-xs">{acc.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Section 3: Select Avatar & Clothes Outfit */}
        <div className="space-y-3">
          <label className="font-bold text-slate-200 uppercase tracking-wider text-[11px] block">
            3. Select Avatar & Clothes Outfit (Skin Locker)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {outfits.map((o) => {
              const isSelected = (config.outfit || 'photo-leather') === o.id
              return (
                <button
                  key={o.id}
                  onClick={() => handleOutfitClick(o.id)}
                  className={`p-3.5 rounded-2xl border flex flex-col text-left transition-all ${
                    isSelected
                      ? 'border-cyan-500 bg-cyan-950/40 text-cyan-200 font-bold shadow-lg scale-[1.02]'
                      : 'border-white/10 bg-slate-900/40 text-slate-400 hover:border-white/25 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className="font-bold text-xs truncate">{o.name}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${isSelected ? 'bg-cyan-500/30 text-cyan-300' : 'bg-slate-800 text-slate-400'}`}>
                      {o.badge}
                    </span>
                  </div>
                  <span className="text-[10px] opacity-75 font-normal leading-tight">{o.desc}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-black/40 border border-white/5 text-center text-slate-500 text-[11px]">
          Configuration saved automatically to local storage.
        </div>
      </div>
    </div>
  )
}
