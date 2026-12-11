import type { MascotState } from '../../types'

export interface ProactiveAlert {
  text: string
  emotion: MascotState
  action?: 'organize' | 'telemetry'
}

export class ProactiveWatchdog {
  private timer: any = null
  private onAlertCallback: ((alert: ProactiveAlert) => void) | null = null
  private lastAlertTime = 0
  private readonly COOLDOWN_MS = 30 * 60 * 1000 // 30 minutes cooldown between any proactive alerts

  public start(onAlert: (alert: ProactiveAlert) => void) {
    this.stop()
    this.onAlertCallback = onAlert

    // Run first check after 30 seconds of app launch
    setTimeout(() => this.runInspection(), 30000)

    // Then check every 5 minutes
    this.timer = setInterval(() => this.runInspection(), 5 * 60 * 1000)
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private async runInspection() {
    if (typeof window === 'undefined' || !window.annieAPI || !this.onAlertCallback) return

    const now = Date.now()
    if (now - this.lastAlertTime < this.COOLDOWN_MS) return

    try {
      // Proactive chat interruptions (folder checks, RAM popups) are disabled
      // to ensure a 100% distraction-free chat experience!
      // Telemetry is already cleanly shown in the top header bar.
    } catch (e) {
      console.error('Watchdog inspection error:', e)
    }
  }
}

export const proactiveWatchdog = new ProactiveWatchdog()
