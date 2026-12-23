import type { ActiveWorkoutState, AppStorageData, CompletedSession, WorkoutPlan } from '../types'

const STORAGE_KEY = 'casafit3d:v1'

const DEFAULT_DATA: AppStorageData = {
  version: 1,
  theme: 'light',
  soundEnabled: true,
  favorites: ['floor-press', 'dumbbell-bulgarian-split-squat', 'dumbbell-lateral-raise', 'single-leg-dumbbell-romanian-deadlift'],
  customWorkouts: [],
  history: [],
  activeSession: null,
}

function isObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

export function loadStorage(): AppStorageData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return structuredClone(DEFAULT_DATA)
    const parsed: unknown = JSON.parse(raw)
    if (!isObject(parsed)) return structuredClone(DEFAULT_DATA)
    return {
      version: 1,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x): x is string => typeof x === 'string') : [],
      customWorkouts: Array.isArray(parsed.customWorkouts) ? (parsed.customWorkouts as WorkoutPlan[]) : [],
      history: Array.isArray(parsed.history) ? (parsed.history as CompletedSession[]) : [],
      activeSession: isObject(parsed.activeSession) ? (parsed.activeSession as unknown as ActiveWorkoutState) : null,
    }
  } catch {
    return structuredClone(DEFAULT_DATA)
  }
}

export function saveStorage(data: AppStorageData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch (err) {
    console.error('Erro ao salvar no navegador:', err)
  }
}

export function exportBackupJson(data: AppStorageData): string {
  const payload = {
    app: 'CasaFit 3D',
    exportedAt: new Date().toISOString(),
    ...data,
    activeSession: null,
  }
  return JSON.stringify(payload, null, 2)
}

export function parseBackupJson(raw: string): AppStorageData | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isObject(parsed)) return null
    if (!Array.isArray(parsed.favorites) && !Array.isArray(parsed.customWorkouts) && !Array.isArray(parsed.history)) {
      return null
    }
    return {
      version: 1,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x): x is string => typeof x === 'string') : [],
      customWorkouts: Array.isArray(parsed.customWorkouts)
        ? (parsed.customWorkouts as WorkoutPlan[]).filter((w) => isObject(w) && typeof w.id === 'string' && typeof w.name === 'string' && Array.isArray(w.items))
        : [],
      history: Array.isArray(parsed.history)
        ? (parsed.history as CompletedSession[]).filter((s) => isObject(s) && typeof s.id === 'string' && typeof s.finishedAt === 'string')
        : [],
      activeSession: null,
    }
  } catch {
    return null
  }
}

export function computeStats(history: CompletedSession[]) {
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000

  let monthCount = 0
  let weekCount = 0
  let totalSets = 0
  let totalMinutes = 0
  const muscleCounts = new Map<string, number>()
  const uniqueDays = new Set<string>()

  for (const session of history) {
    const ts = new Date(session.finishedAt).getTime()
    if (!Number.isNaN(ts)) {
      if (ts >= monthStart) monthCount++
      if (ts >= weekAgo) weekCount++
      uniqueDays.add(new Date(ts).toISOString().slice(0, 10))
    }
    totalSets += session.completedSets
    totalMinutes += Math.round(session.durationSec / 60)
    for (const ex of session.exercises) {
      if (ex.setsDone > 0 && ex.primaryMuscle) {
        muscleCounts.set(ex.primaryMuscle, (muscleCounts.get(ex.primaryMuscle) ?? 0) + ex.setsDone)
      }
    }
  }

  // Consecutive training weeks or days streak (active days within <= 2-day gaps)
  const sortedDays = [...uniqueDays].sort().reverse()
  let streakDays = 0
  if (sortedDays.length > 0) {
    const todayStr = now.toISOString().slice(0, 10)
    const yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10)
    if (sortedDays[0] === todayStr || sortedDays[0] === yesterday) {
      streakDays = 1
      for (let i = 1; i < sortedDays.length; i++) {
        const prev = new Date(sortedDays[i - 1] + 'T12:00:00Z').getTime()
        const curr = new Date(sortedDays[i] + 'T12:00:00Z').getTime()
        const diffDays = Math.round((prev - curr) / 86400000)
        if (diffDays <= 2) streakDays++
        else break
      }
    }
  }

  const topMuscles = [...muscleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)

  return {
    totalWorkouts: history.length,
    monthCount,
    weekCount,
    totalSets,
    totalMinutes,
    streakDays,
    topMuscles,
  }
}
