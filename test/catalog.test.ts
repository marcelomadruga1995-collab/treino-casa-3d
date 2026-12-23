import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PRESET_WORKOUTS } from '../src/data/workouts'
import { Asset, readClip, type Header, type RigHeader } from '../src/player/asset'
import { paintMuscles } from '../src/player/paint'
import { Skin } from '../src/player/skin'
import type { Exercise } from '../src/types'

const dataDir = new URL('../public/data/', import.meta.url)

const readBytes = (relPath: string) => {
  const file = readFileSync(new URL(relPath, dataDir))
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
}

const readJson = <T>(relPath: string): T => JSON.parse(readFileSync(new URL(relPath, dataDir), 'utf8')) as T

const rigs = new Map<string, { asset: Asset<RigHeader>; hash: string }>()
function loadRig(name: string) {
  let entry = rigs.get(name)
  if (!entry) {
    const body = readBytes(`rigs/${name}.bin`)
    const hash = createHash('sha256').update(new Uint8Array(body)).digest('hex')
    entry = { asset: new Asset(readJson<RigHeader>(`rigs/${name}.json`), body), hash }
    rigs.set(name, entry)
  }
  return entry
}

const catalog = readJson<Exercise[]>('catalog.json')
const catalogMap = new Map(catalog.map((e) => [e.id, e]))

describe('Catálogo 3D CasaFit (masculino · casa + 2×5kg)', () => {
  it('possui exatamente um clipe masculino por exercício do catálogo e nenhum órfão', () => {
    const expected = catalog.map((e) => `${e.id}-male.bin`).sort()
    const actual = readdirSync(new URL('clips/', dataDir))
      .filter((f) => f.endsWith('.bin'))
      .sort()
    expect(actual).toEqual(expected)
  })

  it('reproduz todos os 227 exercícios e todos os erros comuns sem deformações ou arquivos ausentes', { timeout: 120_000 }, () => {
    const problems: string[] = []
    for (const e of catalog) {
      try {
        const clip = readClip(readBytes(`clips/${e.id}-male.bin`))
        const h = clip.header
        const { asset, hash } = loadRig(h.rig)
        if (hash !== h.rigHash) throw new Error('rigHash incompatível')
        if (h.counts.length !== e.muscles.length + 1) throw new Error('contagem de músculos divergente')
        if (h.stationary) throw new Error(`equipamento fixo de academia inesperado: ${h.stationary}`)
        for (const name of [h.prop, h.stationary]) {
          if (name && !existsSync(new URL(`equipment/${name}.bin`, dataDir))) throw new Error(`falta ${name}`)
          if (name) new Asset(readJson<Header>(`equipment/${name}.json`), readBytes(`equipment/${name}.bin`)).floats('positions')
        }
        const skin = new Skin(clip, asset)
        if (skin.frames !== e.frames || h.fps !== e.fps) throw new Error('duração divergente do catálogo')
        for (const { id, region } of e.mistakes) {
          if (!skin.modes.includes(id)) throw new Error(`erro comum indisponível: ${id}`)
          if (region !== 'tempo' && region !== 'range' && !h.guides?.[region]) {
            throw new Error(`sem câmera-guia para região ${region}`)
          }
        }
        for (const mode of ['good', ...e.mistakes.map((m) => m.id)]) {
          skin.pose(Math.floor(skin.frames / 2), { [mode]: 1 })
          if (!skin.points.every((v) => Math.abs(v) < 6)) throw new Error(`malha explodiu no modo ${mode}`)
        }
      } catch (err) {
        problems.push(`${e.id}: ${(err as Error).message}`)
      }
    }
    expect(problems).toEqual([])
  })

  it('pinta apenas o músculo selecionado no Floor Press', () => {
    const clip = readClip(readBytes('clips/floor-press-male.bin'))
    const skin = new Skin(clip, loadRig(clip.header.rig).asset)
    const sum = (w: Float32Array) => w.reduce((a, b) => a + b, 0)
    const all = sum(paintMuscles(skin, [0.8, 0.4, 0.4]))
    const chest = sum(paintMuscles(skin, [0.8, 0.4, 0.4], 1))
    expect(chest).toBeGreaterThan(0)
    expect(chest).toBeLessThan(all)
    expect(sum(paintMuscles(skin, [0, 0, 0]))).toBe(0)
  })

  it('todas as fichas prontas referenciam exclusivamente exercícios existentes no catálogo', () => {
    for (const workout of PRESET_WORKOUTS) {
      expect(workout.items.length).toBeGreaterThan(0)
      for (const item of workout.items) {
        expect(catalogMap.has(item.exerciseId), `Exercício ${item.exerciseId} faltando na ficha ${workout.id}`).toBe(true)
      }
    }
  })
})
