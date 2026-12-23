export type GearType = 'peso-corporal' | '1-halter' | '2-halteres'
export type SupportType = 'cadeira-sofa' | 'parede' | 'degrau' | 'toalha' | 'bastao' | null
export type ExerciseCategory = 'forca' | 'cardio' | 'mobilidade'
export type LoadFit = 'ideal-5kg' | 'cadencia-5kg' | 'peso-corporal' | 'mobilidade'

export interface ExerciseMuscle {
  name: string
  label: string
  share: number
}

export interface ExerciseMistake {
  id: string
  region: string
  label: string
  originalLabel: string
}

export interface Exercise {
  id: string
  name: string
  originalName: string
  gear: GearType
  support: SupportType
  category: ExerciseCategory
  loadFit: LoadFit
  tip5kg: string
  muscles: ExerciseMuscle[]
  mistakes: ExerciseMistake[]
  frames: number
  fps: number
}

export type LoadLabel = 'Corpo' | '1×5kg' | '2×5kg'

export interface WorkoutItem {
  exerciseId: string
  sets: number
  reps: string
  restSec: number
  holdSec?: number
  load: LoadLabel
  cue?: string
}

export interface WorkoutPlan {
  id: string
  name: string
  subtitle: string
  level: string
  durationMin: number
  focus: string[]
  gearSummary: string
  isCustom?: boolean
  items: WorkoutItem[]
}

export interface LoggedSet {
  setNumber: number
  reps: string
  load: LoadLabel
  done: boolean
}

export interface ActiveExerciseProgress {
  exerciseId: string
  sets: LoggedSet[]
}

export interface ActiveWorkoutState {
  workoutId: string
  workoutName: string
  startedAt: string
  currentIndex: number
  items: ActiveExerciseProgress[]
}

export interface CompletedSession {
  id: string
  workoutId: string
  workoutName: string
  startedAt: string
  finishedAt: string
  durationSec: number
  totalSets: number
  completedSets: number
  exercises: {
    exerciseId: string
    name: string
    primaryMuscle: string
    setsDone: number
    load: LoadLabel
  }[]
  notes?: string
}

export interface AppStorageData {
  version: 1
  theme: 'light' | 'dark'
  soundEnabled: boolean
  favorites: string[]
  customWorkouts: WorkoutPlan[]
  history: CompletedSession[]
  activeSession: ActiveWorkoutState | null
}
