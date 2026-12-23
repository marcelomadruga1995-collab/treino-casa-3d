import {
  CATEGORY_LABELS,
  GEAR_LABELS,
  GEAR_SHORT,
  LOAD_FIT_INFO,
  PRESET_WORKOUTS,
  SUPPORT_LABELS,
} from './data/workouts'
import { playSetComplete, playTick, playTimerDone } from './lib/audio'
import { computeStats, exportBackupJson, loadStorage, parseBackupJson, saveStorage } from './lib/storage'
import { ExercisePlayer } from './player'
import type {
  CompletedSession,
  Exercise,
  ExerciseMistake,
  LoadLabel,
  WorkoutItem,
  WorkoutPlan,
} from './types'

type AppMode = 'catalog' | 'workouts' | 'runner' | 'history'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const fmtClock = (totalSec: number) => {
  const safe = Math.max(0, Math.floor(totalSec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const fmtDate = (iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

const defaultLoadFor = (ex: Exercise): LoadLabel => {
  if (ex.gear === '2-halteres') return '2×5kg'
  if (ex.gear === '1-halter') return '1×5kg'
  return 'Corpo'
}

// === STATE ===
let storage = loadStorage()
let exercises: Exercise[] = []
let exerciseMap = new Map<string, Exercise>()
let shown: Exercise[] = []
let current: Exercise | null = null
let mode: AppMode = 'catalog'
let selectedMuscle = 0
let activeMistake: ExerciseMistake | null = null
let mistakeWrong = true
let tipVisible = true

// Filter state
let filterGear = ''
let filterCat = ''

// Timers
let elapsedInterval: number | null = null
let restInterval: number | null = null
let restRemaining = 0
let restTotal = 60

let holdInterval: number | null = null
let holdRemaining = 0
let holdDefault = 30

// Builder modal state
let editingWorkoutId: string | null = null
let builderItems: WorkoutItem[] = []
let quickAddExerciseId: string | null = null
let toastTimeout: number | null = null

// === DOM REFS ===
const shell = $('app-shell')
const libraryEl = $('library')
const stageAreaEl = $('stage-area')
const runnerPanelEl = $('runner-panel')
const workoutsViewEl = $('workouts-view')
const historyViewEl = $('history-view')

const searchInput = $<HTMLInputElement>('search')
const muscleSelect = $<HTMLSelectElement>('filter-muscle')
const supportSelect = $<HTMLSelectElement>('filter-support')
const timeSlider = $<HTMLInputElement>('time')
const speedSelect = $<HTMLSelectElement>('speed')
const messageEl = $('message')

// === 3D PLAYER ===
const player = new ExercisePlayer($<HTMLCanvasElement>('stage'), {
  data: `${import.meta.env.BASE_URL}data`,
  accent: storage.theme === 'dark' ? 0xef634a : 0xe2543b,
  background: null,
  onFrame(frame) {
    if (!current) return
    timeSlider.value = String(frame)
    timeSlider.style.setProperty('--at', `${(frame / Math.max(1, current.frames - 1)) * 100}%`)
    $('frame').textContent = `${frame + 1} / ${current.frames}`
  },
  onMuscle(index) {
    if (!current) return
    if (!index) {
      if (selectedMuscle) selectMuscle(0)
      return
    }
    selectMuscle(selectedMuscle === index ? 0 : index)
  },
})

// === TOAST ===
function toast(msg: string) {
  const el = $('toast')
  el.textContent = msg
  el.hidden = false
  if (toastTimeout) window.clearTimeout(toastTimeout)
  toastTimeout = window.setTimeout(() => {
    el.hidden = true
  }, 2800)
}

function persist() {
  saveStorage(storage)
  updateHeaderBadges()
}

// === THEME & SOUND ===
function applyTheme() {
  document.documentElement.dataset.theme = storage.theme
  $('icon-sun').hidden = storage.theme !== 'dark'
  $('icon-moon').hidden = storage.theme === 'dark'
  player.setColors(storage.theme === 'dark' ? 0xef634a : 0xe2543b, null)
}

function applySound() {
  $('btn-sound').setAttribute('aria-pressed', String(storage.soundEnabled))
  $('icon-sound-on').hidden = !storage.soundEnabled
  $('icon-sound-off').hidden = storage.soundEnabled
}

function updateHeaderBadges() {
  $('badge-catalog').textContent = String(exercises.length || 227)
  $('badge-history').textContent = String(storage.history.length)
  const hasActive = Boolean(storage.activeSession)
  $('badge-active').hidden = !hasActive
  $('btn-resume-pill').hidden = !hasActive || mode === 'runner'
}

// === NAVIGATION / MODE ===
function setMode(nextMode: AppMode) {
  mode = nextMode
  shell.dataset.mode = nextMode

  const showStage = nextMode === 'catalog' || nextMode === 'runner'
  libraryEl.hidden = nextMode !== 'catalog'
  stageAreaEl.hidden = !showStage
  runnerPanelEl.hidden = nextMode !== 'runner'
  workoutsViewEl.hidden = nextMode !== 'workouts'
  historyViewEl.hidden = nextMode !== 'history'

  $('tab-catalog').setAttribute('aria-pressed', String(nextMode === 'catalog'))
  $('tab-workouts').setAttribute('aria-pressed', String(nextMode === 'workouts' || nextMode === 'runner'))
  $('tab-history').setAttribute('aria-pressed', String(nextMode === 'history'))

  if (!showStage) {
    player.pause()
  } else {
    player.play()
  }
  updatePlayBtn()
  updateHeaderBadges()

  if (nextMode === 'workouts') renderWorkoutsView()
  if (nextMode === 'history') renderHistoryView()
  if (nextMode === 'runner') renderRunner()
}

// === CATALOG & 3D LOADING ===
function say(text = '') {
  messageEl.textContent = text
  messageEl.hidden = !text
}

function updatePlayBtn() {
  $('play').textContent = player.playing ? 'Pausar' : 'Play'
}

function markActiveRow() {
  const id = current?.id ?? ''
  for (const row of $('list').querySelectorAll<HTMLElement>('.ex-row')) {
    const active = row.dataset.id === id
    row.classList.toggle('active', active)
    const link = row.querySelector('a')
    if (link) {
      if (active) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
  }
}

function updateFavButton() {
  if (!current) return
  const starred = storage.favorites.includes(current.id)
  $('btn-fav').setAttribute('aria-pressed', String(starred))
  $('btn-fav').title = starred ? 'Remover dos favoritos' : 'Favoritar exercício'
}

function selectMuscle(index: number) {
  selectedMuscle = index
  if (index) {
    activeMistake = null
    player.compare(null)
    updateMistakeUI()
  }
  player.select(index)
  for (const btn of $('muscles').querySelectorAll<HTMLButtonElement>('button')) {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.index) === index))
  }
}

function toggleMistake(mistake: ExerciseMistake) {
  if (activeMistake?.id !== mistake.id) {
    activeMistake = mistake
    mistakeWrong = true
  } else if (mistakeWrong) {
    mistakeWrong = false
  } else {
    activeMistake = null
  }
  if (activeMistake) {
    selectedMuscle = 0
    for (const btn of $('muscles').querySelectorAll<HTMLButtonElement>('button')) {
      btn.setAttribute('aria-pressed', 'false')
    }
  }
  player.compare(activeMistake ? { id: activeMistake.id, region: activeMistake.region } : null, mistakeWrong)
  updateMistakeUI()
}

function updateMistakeUI() {
  for (const btn of $('mistakes').querySelectorAll<HTMLButtonElement>('button')) {
    const isThis = btn.dataset.mistakeId === activeMistake?.id
    btn.setAttribute('aria-pressed', String(isThis))
    btn.classList.toggle('good', isThis && !mistakeWrong)
  }

  const banner = $('mistake-banner')
  if (!activeMistake) {
    banner.hidden = true
    return
  }
  banner.hidden = false
  const dot = $('mistake-dot')
  dot.classList.toggle('good', !mistakeWrong)
  $('mistake-status').textContent = mistakeWrong
    ? `Erro comum: ${activeMistake.label}`
    : `Forma correta: ${activeMistake.label}`
  $('btn-mistake-toggle').textContent = mistakeWrong ? 'Ver forma correta' : 'Ver erro de novo'
}

async function loadExercise(id: string, updateHash = true) {
  const ex = exerciseMap.get(id) ?? exercises[0]
  if (!ex) return
  current = ex
  selectedMuscle = 0
  activeMistake = null
  mistakeWrong = true

  if (updateHash && mode === 'catalog') {
    history.replaceState(null, '', `#${ex.id}`)
  }

  $('ex-name').textContent = ex.name
  $('ex-original').textContent = ex.originalName
  timeSlider.max = String(ex.frames - 1)
  timeSlider.value = '0'
  timeSlider.style.setProperty('--at', '0%')

  // Meta badges
  const badges: string[] = []
  badges.push(`<span class="meta-badge">${GEAR_LABELS[ex.gear]}</span>`)
  if (ex.support) {
    badges.push(`<span class="meta-badge">Apoio: ${SUPPORT_LABELS[ex.support]}</span>`)
  }
  const fit = LOAD_FIT_INFO[ex.loadFit]
  const fitCls =
    ex.loadFit === 'ideal-5kg' ? 'fit-ideal' : ex.loadFit === 'cadencia-5kg' ? 'fit-cadencia' : ''
  badges.push(`<span class="meta-badge ${fitCls}" title="${fit.hint}">${fit.label}</span>`)
  $('ex-badges').innerHTML = badges.join('')

  // Tip 5kg
  $('tip-text').textContent = ex.tip5kg
  $('tip-banner').hidden = !tipVisible
  $('btn-tip-toggle').setAttribute('aria-expanded', String(tipVisible))

  // Muscle chips
  $('muscles').replaceChildren(
    ...ex.muscles.map((m, i) => {
      const btn = document.createElement('button')
      btn.dataset.index = String(i + 1)
      btn.setAttribute('aria-pressed', 'false')
      btn.innerHTML = `${m.label}<span class="chip-pct">${Math.round(m.share * 100)}%</span>`
      btn.onclick = () => selectMuscle(selectedMuscle === i + 1 ? 0 : i + 1)
      return btn
    }),
  )

  // Mistake chips
  $('mistakes-wrap').hidden = ex.mistakes.length === 0
  $('mistakes').replaceChildren(
    ...ex.mistakes.map((mk) => {
      const btn = document.createElement('button')
      btn.dataset.mistakeId = mk.id
      btn.setAttribute('aria-pressed', 'false')
      btn.textContent = mk.label
      btn.onclick = () => toggleMistake(mk)
      return btn
    }),
  )

  updateMistakeUI()
  updateFavButton()
  markActiveRow()

  document.title = `${ex.name} · CasaFit 3D`
  say('Carregando modelo 3D...')
  try {
    const ok = await player.load(
      ex.id,
      'male',
      ex.muscles.map((m) => m.share),
    )
    if (ok) {
      say()
      updatePlayBtn()
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') return
    console.error(err)
    say('Não foi possível carregar este exercício 3D.')
  }
}

function renderCatalogList() {
  const words = normalize(searchInput.value).split(/\s+/).filter(Boolean)
  const muscle = muscleSelect.value
  const support = supportSelect.value

  shown = exercises.filter((e) => {
    if (filterGear && e.gear !== filterGear) return false
    if (filterCat === 'favoritos') {
      if (!storage.favorites.includes(e.id)) return false
    } else if (filterCat && e.category !== filterCat) {
      return false
    }
    if (muscle && !e.muscles.some((m) => m.label === muscle)) return false
    if (support === 'nenhum' && e.support !== null) return false
    if (support && support !== 'nenhum' && e.support !== support) return false

    if (words.length) {
      const hay = normalize(
        `${e.name} ${e.originalName} ${e.muscles.map((m) => `${m.label} ${m.name}`).join(' ')} ${CATEGORY_LABELS[e.category]}`,
      )
      if (!words.every((w) => hay.includes(w))) return false
    }
    return true
  })

  $('count').textContent = shown.length === 1 ? '1 exercício' : `${shown.length} exercícios`

  if (!shown.length) {
    $('list').innerHTML = `<li class="empty-state">Nenhum exercício encontrado com esses filtros.</li>`
    return
  }

  const frag = document.createDocumentFragment()
  for (const ex of shown) {
    const li = document.createElement('li')
    li.className = 'ex-row'
    li.dataset.id = ex.id

    const link = document.createElement('a')
    link.className = 'ex-link'
    link.href = `#${ex.id}`
    link.onclick = (ev) => {
      if (ev.metaKey || ev.ctrlKey) return
      ev.preventDefault()
      void loadExercise(ex.id)
    }

    const supportTag = ex.support ? `<span class="mini-tag">${SUPPORT_LABELS[ex.support].split(' ')[0]}</span>` : ''
    link.innerHTML = `
      <span class="ex-link-name">${ex.name}</span>
      <span class="ex-link-meta">
        <span>${ex.muscles[0]?.label ?? ''}</span>
        <span class="mini-tag">${GEAR_SHORT[ex.gear]}</span>
        ${supportTag}
      </span>
    `

    const star = document.createElement('button')
    const starred = storage.favorites.includes(ex.id)
    star.className = `row-star${starred ? ' starred' : ''}`
    star.textContent = starred ? '★' : '☆'
    star.title = starred ? 'Remover dos favoritos' : 'Favoritar'
    star.setAttribute('aria-label', star.title)
    star.onclick = (ev) => {
      ev.stopPropagation()
      toggleFavorite(ex.id)
    }

    li.append(link, star)
    frag.append(li)
  }

  $('list').replaceChildren(frag)
  markActiveRow()
}

function toggleFavorite(id: string) {
  const idx = storage.favorites.indexOf(id)
  if (idx >= 0) {
    storage.favorites.splice(idx, 1)
    toast('Removido dos favoritos')
  } else {
    storage.favorites.push(id)
    toast('Adicionado aos favoritos ★')
  }
  persist()
  updateFavButton()
  renderCatalogList()
}

function stepExercise(delta: number) {
  if (mode === 'runner' && storage.activeSession) {
    const next = storage.activeSession.currentIndex + delta
    if (next >= 0 && next < storage.activeSession.items.length) {
      goRunnerIndex(next)
    }
    return
  }
  if (!shown.length) return
  const at = shown.findIndex((e) => e.id === current?.id)
  const target = shown[at < 0 ? 0 : (at + delta + shown.length) % shown.length]
  void loadExercise(target.id)
}

// === WORKOUTS LIBRARY ===
function allWorkouts(): WorkoutPlan[] {
  return [...storage.customWorkouts, ...PRESET_WORKOUTS]
}

function findWorkout(id: string): WorkoutPlan | undefined {
  return allWorkouts().find((w) => w.id === id)
}

function renderWorkoutCard(plan: WorkoutPlan): HTMLElement {
  const card = document.createElement('article')
  card.className = 'workout-card'

  const previewHtml = plan.items
    .map((item) => {
      const ex = exerciseMap.get(item.exerciseId)
      const name = ex?.name ?? item.exerciseId
      return `
        <li>
          <button type="button" class="preview-ex-btn" data-preview="${item.exerciseId}">${name}</button>
          <span class="preview-scheme">${item.sets}×${item.reps} · ${item.load}</span>
        </li>
      `
    })
    .join('')

  const focusChips = plan.focus
    .slice(0, 4)
    .map((f) => `<span class="meta-badge">${f}</span>`)
    .join('')

  card.innerHTML = `
    <div class="workout-top">
      <div>
        <span class="workout-level">${plan.level} · ${plan.durationMin} min</span>
        <h4>${plan.name}</h4>
      </div>
    </div>
    <p class="workout-desc">${plan.subtitle}</p>
    <div class="workout-meta-row">
      <span class="meta-badge">${plan.gearSummary}</span>
      ${focusChips}
    </div>
    <ul class="workout-items-preview">${previewHtml}</ul>
    <div class="workout-actions">
      <button type="button" class="btn-primary" data-start="${plan.id}">Iniciar treino</button>
      ${
        plan.isCustom
          ? `<button type="button" class="btn-ghost-sm" data-edit="${plan.id}">Editar</button>
             <button type="button" class="btn-ghost-sm" data-del="${plan.id}">Excluir</button>`
          : `<button type="button" class="btn-ghost-sm" data-clone="${plan.id}" title="Criar cópia editável">Duplicar</button>`
      }
    </div>
  `

  card.querySelectorAll<HTMLButtonElement>('[data-preview]').forEach((btn) => {
    btn.onclick = () => {
      setMode('catalog')
      void loadExercise(btn.dataset.preview!)
    }
  })

  const startBtn = card.querySelector<HTMLButtonElement>('[data-start]')
  if (startBtn) startBtn.onclick = () => startWorkout(plan)

  const cloneBtn = card.querySelector<HTMLButtonElement>('[data-clone]')
  if (cloneBtn) {
    cloneBtn.onclick = () => {
      openBuilder({
        ...structuredClone(plan),
        id: '',
        name: `${plan.name} (Minha cópia)`,
        isCustom: true,
      })
    }
  }

  const editBtn = card.querySelector<HTMLButtonElement>('[data-edit]')
  if (editBtn) editBtn.onclick = () => openBuilder(plan)

  const delBtn = card.querySelector<HTMLButtonElement>('[data-del]')
  if (delBtn) {
    delBtn.onclick = () => {
      if (delBtn.dataset.armed !== '1') {
        delBtn.dataset.armed = '1'
        delBtn.textContent = 'Confirmar?'
        window.setTimeout(() => {
          delBtn.dataset.armed = '0'
          delBtn.textContent = 'Excluir'
        }, 3000)
        return
      }
      storage.customWorkouts = storage.customWorkouts.filter((w) => w.id !== plan.id)
      persist()
      renderWorkoutsView()
      toast('Ficha excluída')
    }
  }

  return card
}

function renderWorkoutsView() {
  const banner = $('active-session-banner')
  if (storage.activeSession) {
    banner.hidden = false
    const total = storage.activeSession.items.reduce((acc, it) => acc + it.sets.length, 0)
    const done = storage.activeSession.items.reduce((acc, it) => acc + it.sets.filter((s) => s.done).length, 0)
    $('resume-banner-title').textContent = storage.activeSession.workoutName
    $('resume-banner-meta').textContent = `${done} de ${total} séries concluídas · Iniciado às ${fmtDate(storage.activeSession.startedAt)}`
  } else {
    banner.hidden = true
  }

  const customSection = $('custom-workouts-section')
  customSection.hidden = storage.customWorkouts.length === 0
  $('custom-workouts-grid').replaceChildren(...storage.customWorkouts.map(renderWorkoutCard))
  $('preset-workouts-grid').replaceChildren(...PRESET_WORKOUTS.map(renderWorkoutCard))
}

// === GUIDED WORKOUT RUNNER ===
function startWorkout(plan: WorkoutPlan) {
  stopRestTimer()
  stopHoldTimer()
  storage.activeSession = {
    workoutId: plan.id,
    workoutName: plan.name,
    startedAt: new Date().toISOString(),
    currentIndex: 0,
    items: plan.items.map((item) => ({
      exerciseId: item.exerciseId,
      sets: Array.from({ length: item.sets }, (_, i) => ({
        setNumber: i + 1,
        reps: item.reps,
        load: item.load,
        done: false,
      })),
    })),
  }
  persist()
  setMode('runner')
  startElapsedTicker()
  void loadRunnerExercise()
}

function startElapsedTicker() {
  if (elapsedInterval) window.clearInterval(elapsedInterval)
  const update = () => {
    if (!storage.activeSession) return
    const sec = (Date.now() - new Date(storage.activeSession.startedAt).getTime()) / 1000
    $('runner-elapsed').textContent = fmtClock(sec)
  }
  update()
  elapsedInterval = window.setInterval(update, 1000)
}

function stopRestTimer() {
  if (restInterval) {
    window.clearInterval(restInterval)
    restInterval = null
  }
  $('rest-card').hidden = true
}

function startRestTimer(seconds: number) {
  stopRestTimer()
  restTotal = Math.max(10, seconds)
  restRemaining = restTotal
  $('rest-card').hidden = false
  updateRestUI()
  restInterval = window.setInterval(() => {
    restRemaining--
    if (restRemaining > 0 && restRemaining <= 3) {
      playTick(storage.soundEnabled)
    }
    if (restRemaining <= 0) {
      playTimerDone(storage.soundEnabled)
      stopRestTimer()
      toast('Descanso encerrado — bora para a próxima série!')
      return
    }
    updateRestUI()
  }, 1000)
}

function updateRestUI() {
  $('rest-display').textContent = fmtClock(restRemaining)
  $('rest-bar-fill').style.width = `${Math.max(0, (restRemaining / Math.max(1, restTotal)) * 100)}%`
}

function stopHoldTimer() {
  if (holdInterval) {
    window.clearInterval(holdInterval)
    holdInterval = null
  }
  $('btn-hold-toggle').textContent = 'Iniciar'
}

function setupHoldTimer(seconds?: number) {
  stopHoldTimer()
  const card = $('hold-card')
  if (!seconds) {
    card.hidden = true
    return
  }
  holdDefault = seconds
  holdRemaining = seconds
  card.hidden = false
  $('hold-display').textContent = fmtClock(holdRemaining)
}

function toggleHoldTimer() {
  if (holdInterval) {
    stopHoldTimer()
    return
  }
  if (holdRemaining <= 0) holdRemaining = holdDefault
  $('btn-hold-toggle').textContent = 'Pausar'
  holdInterval = window.setInterval(() => {
    holdRemaining--
    $('hold-display').textContent = fmtClock(holdRemaining)
    if (holdRemaining > 0 && holdRemaining <= 3) {
      playTick(storage.soundEnabled)
    }
    if (holdRemaining <= 0) {
      playTimerDone(storage.soundEnabled)
      stopHoldTimer()
      toast('Tempo de isometria concluído!')
    }
  }, 1000)
}

function currentPlanItem(): WorkoutItem | undefined {
  const session = storage.activeSession
  if (!session) return undefined
  const plan = findWorkout(session.workoutId)
  return plan?.items[session.currentIndex]
}

async function loadRunnerExercise() {
  const session = storage.activeSession
  if (!session) return
  const item = session.items[session.currentIndex]
  if (!item) return
  const planItem = currentPlanItem()
  setupHoldTimer(planItem?.holdSec)
  renderRunner()
  await loadExercise(item.exerciseId, false)
}

function goRunnerIndex(idx: number) {
  if (!storage.activeSession) return
  storage.activeSession.currentIndex = idx
  persist()
  void loadRunnerExercise()
}

function renderRunner() {
  const session = storage.activeSession
  if (!session) {
    setMode('workouts')
    return
  }
  startElapsedTicker()
  const prog = session.items[session.currentIndex]
  const ex = exerciseMap.get(prog.exerciseId)
  const planItem = currentPlanItem()

  const totalSets = session.items.reduce((a, b) => a + b.sets.length, 0)
  const doneSets = session.items.reduce((a, b) => a + b.sets.filter((s) => s.done).length, 0)

  $('runner-workout-name').textContent = session.workoutName
  $('runner-progress-label').textContent = `Exercício ${session.currentIndex + 1} de ${session.items.length} · ${doneSets}/${totalSets} séries`
  $('runner-progress-fill').style.width = `${totalSets ? (doneSets / totalSets) * 100 : 0}%`

  const cue = planItem?.cue || ex?.tip5kg || ''
  $('runner-cue-box').textContent = cue
  $('runner-cue-box').hidden = !cue

  // Sets checklist
  const setsContainer = $('runner-sets')
  setsContainer.replaceChildren(
    ...prog.sets.map((s, idx) => {
      const row = document.createElement('div')
      row.className = `set-row${s.done ? ' done' : ''}`

      const num = document.createElement('span')
      num.className = 'set-num'
      num.textContent = `Série ${idx + 1}`

      const repsInput = document.createElement('input')
      repsInput.type = 'text'
      repsInput.value = s.reps
      repsInput.ariaLabel = `Repetições da série ${idx + 1}`
      repsInput.onchange = () => {
        s.reps = repsInput.value.trim() || s.reps
        persist()
      }

      const loadSelect = document.createElement('select')
      loadSelect.ariaLabel = `Carga da série ${idx + 1}`
      for (const optVal of ['Corpo', '1×5kg', '2×5kg'] as LoadLabel[]) {
        const opt = new Option(optVal, optVal, false, s.load === optVal)
        loadSelect.add(opt)
      }
      loadSelect.onchange = () => {
        s.load = loadSelect.value as LoadLabel
        persist()
      }

      const checkBtn = document.createElement('button')
      checkBtn.type = 'button'
      checkBtn.className = 'set-check'
      checkBtn.textContent = s.done ? '✓' : '○'
      checkBtn.title = s.done ? 'Desmarcar série' : 'Marcar série como concluída'
      checkBtn.onclick = () => {
        s.done = !s.done
        persist()
        if (s.done) {
          playSetComplete(storage.soundEnabled)
          const rest = planItem?.restSec ?? 60
          if (rest > 0) startRestTimer(rest)
        }
        renderRunner()
      }

      row.append(num, repsInput, loadSelect, checkBtn)
      return row
    }),
  )

  // Queue list
  $('runner-queue-list').replaceChildren(
    ...session.items.map((it, i) => {
      const li = document.createElement('li')
      const btn = document.createElement('button')
      btn.type = 'button'
      const allDone = it.sets.every((x) => x.done)
      btn.className = `queue-btn${i === session.currentIndex ? ' current' : ''}${allDone ? ' completed' : ''}`
      const name = exerciseMap.get(it.exerciseId)?.name ?? it.exerciseId
      const dCount = it.sets.filter((x) => x.done).length
      btn.innerHTML = `<span>${name}</span><span>${dCount}/${it.sets.length}</span>`
      btn.onclick = () => goRunnerIndex(i)
      li.append(btn)
      return li
    }),
  )

  const prevBtn = $<HTMLButtonElement>('btn-runner-prev')
  const nextBtn = $<HTMLButtonElement>('btn-runner-next')
  prevBtn.disabled = session.currentIndex === 0
  const isLast = session.currentIndex === session.items.length - 1
  nextBtn.textContent = isLast ? 'Concluir treino ✓' : 'Próximo →'
}

function openFinishSummary() {
  const session = storage.activeSession
  if (!session) return
  stopRestTimer()
  stopHoldTimer()

  const durationSec = Math.max(1, Math.round((Date.now() - new Date(session.startedAt).getTime()) / 1000))
  const totalSets = session.items.reduce((a, b) => a + b.sets.length, 0)
  const completedSets = session.items.reduce((a, b) => a + b.sets.filter((s) => s.done).length, 0)

  $('summary-workout-name').textContent = session.workoutName
  $('summary-metrics').innerHTML = `
    <div class="summary-metric"><strong>${fmtClock(durationSec)}</strong><span>Duração</span></div>
    <div class="summary-metric"><strong>${completedSets}/${totalSets}</strong><span>Séries feitas</span></div>
    <div class="summary-metric"><strong>${session.items.length}</strong><span>Exercícios</span></div>
  `
  $<HTMLTextAreaElement>('summary-notes').value = ''
  $<HTMLDialogElement>('modal-summary').showModal()
}

function commitCompletedSession() {
  const session = storage.activeSession
  if (!session) return
  const finishedAt = new Date().toISOString()
  const durationSec = Math.max(1, Math.round((Date.now() - new Date(session.startedAt).getTime()) / 1000))
  const totalSets = session.items.reduce((a, b) => a + b.sets.length, 0)
  const completedSets = session.items.reduce((a, b) => a + b.sets.filter((s) => s.done).length, 0)
  const notes = $<HTMLTextAreaElement>('summary-notes').value.trim()

  const entry: CompletedSession = {
    id: `sess-${Date.now()}`,
    workoutId: session.workoutId,
    workoutName: session.workoutName,
    startedAt: session.startedAt,
    finishedAt,
    durationSec,
    totalSets,
    completedSets,
    exercises: session.items.map((it) => {
      const ex = exerciseMap.get(it.exerciseId)
      return {
        exerciseId: it.exerciseId,
        name: ex?.name ?? it.exerciseId,
        primaryMuscle: ex?.muscles[0]?.label ?? 'Geral',
        setsDone: it.sets.filter((s) => s.done).length,
        load: it.sets[0]?.load ?? 'Corpo',
      }
    }),
    ...(notes ? { notes } : {}),
  }

  storage.history.unshift(entry)
  storage.activeSession = null
  if (elapsedInterval) {
    window.clearInterval(elapsedInterval)
    elapsedInterval = null
  }
  persist()
  $<HTMLDialogElement>('modal-summary').close()
  setMode('history')
  toast('Treino salvo no histórico!')
}

// === HISTORY VIEW ===
function renderHistoryView() {
  const stats = computeStats(storage.history)

  $('stats-grid').innerHTML = `
    <div class="stat-card">
      <span class="stat-label">Treinos concluídos</span>
      <strong class="stat-value">${stats.totalWorkouts}</strong>
      <span class="stat-hint">${stats.totalMinutes} min acumulados</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Neste mês</span>
      <strong class="stat-value">${stats.monthCount}</strong>
      <span class="stat-hint">${stats.weekCount} nos últimos 7 dias</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Séries feitas</span>
      <strong class="stat-value">${stats.totalSets}</strong>
      <span class="stat-hint">Volume acumulado</span>
    </div>
    <div class="stat-card">
      <span class="stat-label">Sequência ativa</span>
      <strong class="stat-value">${stats.streakDays}</strong>
      <span class="stat-hint">Dias de consistência</span>
    </div>
  `

  const barsEl = $('muscle-bars')
  if (!stats.topMuscles.length) {
    barsEl.innerHTML = `<p class="empty-state">Conclua seu primeiro treino para ver a distribuição de músculos trabalhados.</p>`
  } else {
    const maxVal = stats.topMuscles[0][1]
    barsEl.innerHTML = stats.topMuscles
      .map(
        ([muscle, count]) => `
        <div class="muscle-bar-row">
          <div class="muscle-bar-top">
            <span>${muscle}</span>
            <span class="preview-scheme">${count} séries</span>
          </div>
          <div class="muscle-bar-track">
            <div class="muscle-bar-fill" style="width:${Math.round((count / maxVal) * 100)}%"></div>
          </div>
        </div>
      `,
      )
      .join('')
  }

  const listEl = $('history-list')
  if (!storage.history.length) {
    listEl.innerHTML = `<p class="empty-state">Nenhum treino registrado ainda. Vá em <strong>Fichas & Treino</strong> e mande ver no primeiro!</p>`
    return
  }

  listEl.replaceChildren(
    ...storage.history.map((s) => {
      const card = document.createElement('article')
      card.className = 'session-card'

      const exBadges = s.exercises
        .filter((e) => e.setsDone > 0)
        .map((e) => `<span class="meta-badge">${e.name} · ${e.setsDone}× (${e.load})</span>`)
        .join('')

      card.innerHTML = `
        <div class="session-top">
          <div>
            <strong>${s.workoutName}</strong>
            <div class="session-date">${fmtDate(s.finishedAt)} · ${fmtClock(s.durationSec)} · ${s.completedSets}/${s.totalSets} séries</div>
          </div>
          <button type="button" class="btn-ghost-sm" data-del-sess="${s.id}">Remover</button>
        </div>
        <div class="session-exercises">${exBadges || '<span class="session-date">Nenhuma série marcada</span>'}</div>
        ${s.notes ? `<p class="session-note">"${s.notes.replace(/</g, '&lt;')}"</p>` : ''}
      `

      const delBtn = card.querySelector<HTMLButtonElement>('[data-del-sess]')
      if (delBtn) {
        delBtn.onclick = () => {
          if (delBtn.dataset.armed !== '1') {
            delBtn.dataset.armed = '1'
            delBtn.textContent = 'Confirmar?'
            window.setTimeout(() => {
              delBtn.dataset.armed = '0'
              delBtn.textContent = 'Remover'
            }, 3000)
            return
          }
          storage.history = storage.history.filter((x) => x.id !== s.id)
          persist()
          renderHistoryView()
          toast('Sessão removida')
        }
      }

      return card
    }),
  )
}

// === WORKOUT BUILDER MODAL ===
function openBuilder(plan?: WorkoutPlan, initialExerciseId?: string) {
  editingWorkoutId = plan?.id || null
  $('builder-title').textContent = editingWorkoutId ? 'Editar ficha personalizada' : 'Nova ficha personalizada'
  $<HTMLInputElement>('builder-name').value = plan?.name ?? ''
  $<HTMLInputElement>('builder-subtitle').value = plan?.subtitle ?? ''
  $<HTMLInputElement>('builder-duration').value = String(plan?.durationMin ?? 30)
  $<HTMLInputElement>('builder-search').value = ''

  if (plan) {
    builderItems = structuredClone(plan.items)
  } else if (initialExerciseId) {
    const ex = exerciseMap.get(initialExerciseId)
    builderItems = ex
      ? [{ exerciseId: ex.id, sets: 3, reps: '12', restSec: 60, load: defaultLoadFor(ex) }]
      : []
  } else {
    builderItems = []
  }

  renderBuilderPicker()
  renderBuilderItems()
  $<HTMLDialogElement>('modal-builder').showModal()
}

function renderBuilderPicker() {
  const q = normalize($<HTMLInputElement>('builder-search').value)
  const matches = exercises
    .filter((e) => !q || normalize(`${e.name} ${e.originalName} ${e.muscles.map((m) => m.label).join(' ')}`).includes(q))
    .slice(0, 60)

  $('builder-picker').replaceChildren(
    ...matches.map((ex) => {
      const li = document.createElement('li')
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'picker-btn'
      btn.innerHTML = `<span>${ex.name}</span><span class="mini-tag">+ ${GEAR_SHORT[ex.gear]}</span>`
      btn.onclick = () => {
        builderItems.push({
          exerciseId: ex.id,
          sets: 3,
          reps: '12',
          restSec: 60,
          load: defaultLoadFor(ex),
        })
        renderBuilderItems()
      }
      li.append(btn)
      return li
    }),
  )
}

function renderBuilderItems() {
  $('builder-count').textContent = String(builderItems.length)
  const box = $('builder-items')
  if (!builderItems.length) {
    box.innerHTML = `<p class="empty-state">Clique nos exercícios ao lado para montar sua ficha.</p>`
    return
  }

  box.replaceChildren(
    ...builderItems.map((it, idx) => {
      const ex = exerciseMap.get(it.exerciseId)
      const card = document.createElement('div')
      card.className = 'builder-item'

      const top = document.createElement('div')
      top.className = 'builder-item-top'
      top.innerHTML = `<span>${idx + 1}. ${ex?.name ?? it.exerciseId}</span>`

      const controls = document.createElement('div')
      controls.style.display = 'flex'
      controls.style.gap = '4px'

      const up = document.createElement('button')
      up.type = 'button'
      up.className = 'btn-ghost-sm'
      up.textContent = '↑'
      up.disabled = idx === 0
      up.onclick = () => {
        ;[builderItems[idx - 1], builderItems[idx]] = [builderItems[idx], builderItems[idx - 1]]
        renderBuilderItems()
      }

      const rm = document.createElement('button')
      rm.type = 'button'
      rm.className = 'btn-ghost-sm'
      rm.textContent = '✕'
      rm.onclick = () => {
        builderItems.splice(idx, 1)
        renderBuilderItems()
      }

      controls.append(up, rm)
      top.append(controls)

      const grid = document.createElement('div')
      grid.className = 'builder-item-grid'

      const setsIn = document.createElement('input')
      setsIn.type = 'number'
      setsIn.min = '1'
      setsIn.max = '10'
      setsIn.value = String(it.sets)
      setsIn.title = 'Séries'
      setsIn.onchange = () => {
        it.sets = Math.max(1, Math.min(10, Number(setsIn.value) || 3))
      }

      const repsIn = document.createElement('input')
      repsIn.type = 'text'
      repsIn.value = it.reps
      repsIn.placeholder = 'Reps'
      repsIn.title = 'Repetições ou tempo'
      repsIn.onchange = () => {
        it.reps = repsIn.value.trim() || '12'
      }

      const restIn = document.createElement('input')
      restIn.type = 'number'
      restIn.min = '0'
      restIn.max = '300'
      restIn.step = '5'
      restIn.value = String(it.restSec)
      restIn.title = 'Descanso (segundos)'
      restIn.onchange = () => {
        it.restSec = Math.max(0, Number(restIn.value) || 60)
      }

      const loadSel = document.createElement('select')
      for (const lv of ['Corpo', '1×5kg', '2×5kg'] as LoadLabel[]) {
        loadSel.add(new Option(lv, lv, false, it.load === lv))
      }
      loadSel.onchange = () => {
        it.load = loadSel.value as LoadLabel
      }

      grid.append(setsIn, repsIn, restIn, loadSel)
      card.append(top, grid)
      return card
    }),
  )
}

function saveBuilderForm(ev: SubmitEvent) {
  ev.preventDefault()
  const name = $<HTMLInputElement>('builder-name').value.trim()
  const subtitle = $<HTMLInputElement>('builder-subtitle').value.trim() || 'Ficha personalizada para treino em casa.'
  const durationMin = Math.max(5, Number($<HTMLInputElement>('builder-duration').value) || 30)

  if (!name) return
  if (!builderItems.length) {
    toast('Adicione pelo menos 1 exercício à ficha')
    return
  }

  const focus = [
    ...new Set(
      builderItems
        .map((it) => exerciseMap.get(it.exerciseId)?.muscles[0]?.label)
        .filter((x): x is string => Boolean(x)),
    ),
  ].slice(0, 5)

  const loads = new Set(builderItems.map((it) => it.load))
  const gearSummary = loads.has('2×5kg') ? '2×5kg + Casa' : loads.has('1×5kg') ? '1×5kg + Casa' : 'Peso corporal'

  const plan: WorkoutPlan = {
    id: editingWorkoutId || `custom-${Date.now()}`,
    name,
    subtitle,
    level: 'Personalizada',
    durationMin,
    focus,
    gearSummary,
    isCustom: true,
    items: structuredClone(builderItems),
  }

  if (editingWorkoutId) {
    storage.customWorkouts = storage.customWorkouts.map((w) => (w.id === editingWorkoutId ? plan : w))
    toast('Ficha atualizada!')
  } else {
    storage.customWorkouts.unshift(plan)
    toast('Nova ficha criada!')
  }

  persist()
  $<HTMLDialogElement>('modal-builder').close()
  if (mode === 'workouts') renderWorkoutsView()
}

// === QUICK ADD EXERCISE MODAL ===
function openQuickAdd(exerciseId: string) {
  const ex = exerciseMap.get(exerciseId)
  if (!ex) return
  quickAddExerciseId = ex.id
  $('quick-add-ex-name').textContent = ex.name

  const list = $('quick-add-list')
  if (!storage.customWorkouts.length) {
    list.innerHTML = `<p class="page-lead">Você ainda não tem uma ficha personalizada. Crie uma abaixo já com este exercício!</p>`
  } else {
    list.replaceChildren(
      ...storage.customWorkouts.map((w) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'btn-secondary full-width'
        btn.textContent = `+ ${w.name} (${w.items.length} exercícios)`
        btn.onclick = () => {
          w.items.push({
            exerciseId: ex.id,
            sets: 3,
            reps: '12',
            restSec: 60,
            load: defaultLoadFor(ex),
          })
          persist()
          $<HTMLDialogElement>('modal-quick-add').close()
          toast(`Adicionado em "${w.name}"`)
        }
        return btn
      }),
    )
  }

  $<HTMLDialogElement>('modal-quick-add').showModal()
}

// === WIRE EVENTS ===
$('tab-catalog').onclick = () => setMode('catalog')
$('tab-workouts').onclick = () => setMode(storage.activeSession && mode !== 'runner' ? 'workouts' : 'workouts')
$('tab-history').onclick = () => setMode('history')
$('btn-resume-pill').onclick = () => {
  if (storage.activeSession) {
    setMode('runner')
    void loadRunnerExercise()
  }
}

$('btn-theme').onclick = () => {
  storage.theme = storage.theme === 'dark' ? 'light' : 'dark'
  applyTheme()
  persist()
}

$('btn-sound').onclick = () => {
  storage.soundEnabled = !storage.soundEnabled
  applySound()
  persist()
  if (storage.soundEnabled) playTick(true)
}

// Filters
searchInput.oninput = renderCatalogList
muscleSelect.onchange = renderCatalogList
supportSelect.onchange = renderCatalogList

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-gear]')) {
  btn.onclick = () => {
    filterGear = btn.dataset.gear ?? ''
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-gear]')) {
      b.setAttribute('aria-pressed', String(b === btn))
    }
    renderCatalogList()
  }
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
  btn.onclick = () => {
    filterCat = btn.dataset.cat ?? ''
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
      b.setAttribute('aria-pressed', String(b === btn))
    }
    renderCatalogList()
  }
}

// Stage tools & transport
$('btn-tip-toggle').onclick = () => {
  tipVisible = !tipVisible
  $('tip-banner').hidden = !tipVisible
  $('btn-tip-toggle').setAttribute('aria-expanded', String(tipVisible))
}
$('btn-fav').onclick = () => current && toggleFavorite(current.id)
$('btn-add-to-workout').onclick = () => current && openQuickAdd(current.id)
$('btn-reset-cam').onclick = () => player.resetView()
$('btn-mistake-toggle').onclick = () => activeMistake && toggleMistake(activeMistake)
$('btn-mistake-clear').onclick = () => {
  activeMistake = null
  player.compare(null)
  updateMistakeUI()
}

$('previous').onclick = () => stepExercise(-1)
$('next').onclick = () => stepExercise(1)
$('play').onclick = () => {
  if (player.playing) player.pause()
  else player.play()
  updatePlayBtn()
}
timeSlider.oninput = () => {
  player.pause()
  player.seek(Number(timeSlider.value))
  updatePlayBtn()
}
speedSelect.onchange = () => {
  player.speed = Number(speedSelect.value)
}

// Workouts & Runner
$('btn-new-workout').onclick = () => openBuilder()
$('btn-banner-resume').onclick = () => {
  setMode('runner')
  void loadRunnerExercise()
}
$('btn-banner-discard').onclick = () => {
  const btn = $('btn-banner-discard')
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1'
    btn.textContent = 'Confirmar?'
    window.setTimeout(() => {
      btn.dataset.armed = '0'
      btn.textContent = 'Descartar'
    }, 3000)
    return
  }
  stopRestTimer()
  stopHoldTimer()
  storage.activeSession = null
  persist()
  renderWorkoutsView()
  toast('Treino descartado')
}

$('btn-runner-exit').onclick = () => setMode('workouts')
$('btn-runner-prev').onclick = () => stepExercise(-1)
$('btn-runner-next').onclick = () => {
  const s = storage.activeSession
  if (!s) return
  if (s.currentIndex === s.items.length - 1) openFinishSummary()
  else goRunnerIndex(s.currentIndex + 1)
}
$('btn-add-set').onclick = () => {
  const s = storage.activeSession
  if (!s) return
  const prog = s.items[s.currentIndex]
  const last = prog.sets[prog.sets.length - 1]
  prog.sets.push({
    setNumber: prog.sets.length + 1,
    reps: last?.reps ?? '12',
    load: last?.load ?? 'Corpo',
    done: false,
  })
  persist()
  renderRunner()
}

$('btn-rest-minus').onclick = () => {
  restRemaining = Math.max(5, restRemaining - 15)
  updateRestUI()
}
$('btn-rest-plus').onclick = () => {
  restRemaining += 15
  restTotal = Math.max(restTotal, restRemaining)
  updateRestUI()
}
$('btn-rest-skip').onclick = () => stopRestTimer()

$('btn-hold-toggle').onclick = () => toggleHoldTimer()
$('btn-hold-reset').onclick = () => {
  stopHoldTimer()
  holdRemaining = holdDefault
  $('hold-display').textContent = fmtClock(holdRemaining)
}

// Modals
document.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
  btn.onclick = () => $<HTMLDialogElement>(btn.dataset.close!).close()
})
$<HTMLInputElement>('builder-search').oninput = renderBuilderPicker
$<HTMLFormElement>('form-builder').onsubmit = saveBuilderForm
$('btn-quick-add-new').onclick = () => {
  $<HTMLDialogElement>('modal-quick-add').close()
  openBuilder(undefined, quickAddExerciseId ?? undefined)
}
$<HTMLFormElement>('form-summary').onsubmit = (ev) => {
  ev.preventDefault()
  commitCompletedSession()
}

// Backup Export / Import
$('btn-export-backup').onclick = () => {
  const json = exportBackupJson(storage)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `casafit3d-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  toast('Backup JSON exportado!')
}

$<HTMLInputElement>('input-import-backup').onchange = async (ev) => {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await file.text()
    const imported = parseBackupJson(text)
    if (!imported) {
      toast('Arquivo JSON inválido para o CasaFit 3D')
      return
    }
    storage = imported
    applyTheme()
    applySound()
    persist()
    renderCatalogList()
    renderHistoryView()
    toast(`Backup restaurado (${storage.history.length} treinos, ${storage.customWorkouts.length} fichas)`)
  } catch {
    toast('Erro ao ler o arquivo de backup')
  } finally {
    input.value = ''
  }
}

// Keyboard shortcuts
addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (mode !== 'catalog' && mode !== 'runner') return
  if (e.key === ' ') {
    e.preventDefault()
    if (player.playing) player.pause()
    else player.play()
    updatePlayBtn()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    player.pause()
    player.seek(player.frame + (e.key === 'ArrowLeft' ? -1 : 1))
    updatePlayBtn()
  }
})

// Hash navigation
addEventListener('hashchange', () => {
  const id = location.hash.replace(/^#/, '').split('/')[0]
  if (id && exerciseMap.has(id) && current?.id !== id) {
    setMode('catalog')
    void loadExercise(id, false)
  }
})

// === BOOT ===
applyTheme()
applySound()

fetch(`${import.meta.env.BASE_URL}data/catalog.json`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((all: Exercise[]) => {
    exercises = all
    exerciseMap = new Map(all.map((e) => [e.id, e]))

    const muscleLabels = [...new Set(all.flatMap((e) => e.muscles.map((m) => m.label)))].sort((a, b) =>
      a.localeCompare(b, 'pt-BR'),
    )
    for (const label of muscleLabels) {
      muscleSelect.add(new Option(label, label))
    }

    updateHeaderBadges()
    renderCatalogList()

    const hashId = location.hash.replace(/^#/, '').split('/')[0]
    const initialId = hashId && exerciseMap.has(hashId) ? hashId : 'floor-press'
    return loadExercise(initialId, false)
  })
  .catch((err) => {
    console.error(err)
    say('Não foi possível carregar a lista de exercícios.')
  })
