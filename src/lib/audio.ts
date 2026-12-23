let ctx: AudioContext | null = null

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!ctx) ctx = new Ctor()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(freq: number, durationSec: number, gainPeak = 0.08, delay = 0) {
  const audio = context()
  if (!audio) return
  const now = audio.currentTime + delay
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, now)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec)
  osc.connect(gain)
  gain.connect(audio.destination)
  osc.start(now)
  osc.stop(now + durationSec + 0.02)
}

export function playTick(enabled: boolean) {
  if (!enabled) return
  tone(660, 0.09, 0.05)
}

export function playTimerDone(enabled: boolean) {
  if (!enabled) return
  tone(880, 0.14, 0.09, 0)
  tone(1174.66, 0.22, 0.1, 0.14)
}

export function playSetComplete(enabled: boolean) {
  if (!enabled) return
  tone(587.33, 0.08, 0.05, 0)
  tone(783.99, 0.11, 0.06, 0.07)
}
