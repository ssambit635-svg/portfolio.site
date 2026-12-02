/**
 * The Skill City scene: a miniature diorama, built with three.js and drawn into
 * the monitor screen.
 *
 * Everything is a hard-edged solid: cream resin buildings, flat green road
 * lanes, no bloom, no halos. The only light is one warm sun with real shadow
 * maps, so depth comes from geometry and cast shadows rather than glow.
 *
 * The module is imported lazily by SkillCity.tsx; nothing here runs during the
 * pre-render, and the whole scene is disposed when the section unmounts.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { techLogos, type TechLogo } from '../lib/techLogos'
import { addCityProps } from './cityProps'
import { createTraffic } from './cityTraffic'
import { buildCityIsland } from './cityIsland'
import {
  PLATE,
  PLOT,
  PLOT_HEIGHT,
  cityBuildings,
  carRoles,
  cityFabric,
  districts,
  greenRoads,
  junctions,
  ROAD,
  cityLamps,
  plateRim,
  plotRect,
  roadDashes,
  buildingParts,
  type CityBuilding,
  type DistrictId,
  type Rect,
} from '../lib/skillCity'

export type HoverPoint = { x: number; y: number }

/** A car under the pointer: the proof it stands for, and where to print it. */
export type VehicleHover = {
  role: string
  title: string
  detail: string
  x: number
  y: number
}

export type SceneOptions = {
  reducedMotion: boolean
  /** Called with a skill id, or null when the pointer leaves a tower. */
  onHover: (id: string | null, at: HoverPoint | null) => void
  /** A tower was clicked. null means empty plate. */
  onSelect: (id: string | null) => void
  /** A city block was clicked. null means empty plate. */
  onDistrict: (id: DistrictId | null) => void
  /** A car is under the pointer. null when it moves away. */
  onVehicle: (hit: VehicleHover | null) => void
}

export type SkillCityController = {
  focusSkill: (id: string) => void
  focusDistrict: (id: DistrictId) => void
  clearFocus: () => void
  zoomBy: (factor: number) => void
  dispose: () => void
}

const HOT = 0x00f083
const FIT_HEIGHT = 41
const FIT_WIDTH = 55
const DEFAULT_ELEVATION = THREE.MathUtils.degToRad(34)
const DEFAULT_AZIMUTH = THREE.MathUtils.degToRad(38)
const DISTANCE = 90
const MIN_ELEVATION = THREE.MathUtils.degToRad(19)
const MAX_ELEVATION = THREE.MathUtils.degToRad(68)
const MIN_ZOOM = 0.82
const MAX_ZOOM = 2.9

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Rounded rectangle shape for the diorama plate. */
function plateShape(width: number, depth: number, radius: number) {
  const shape = new THREE.Shape()
  const x = -width / 2
  const y = -depth / 2
  shape.moveTo(x + radius, y)
  shape.lineTo(x + width - radius, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + radius)
  shape.lineTo(x + width, y + depth - radius)
  shape.quadraticCurveTo(x + width, y + depth, x + width - radius, y + depth)
  shape.lineTo(x + radius, y + depth)
  shape.quadraticCurveTo(x, y + depth, x, y + depth - radius)
  shape.lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y)
  return shape
}

/**
 * Scale a box's per-face UVs to its real size so one facade texture keeps the
 * same rib pitch on a six-unit tower and a one-unit back building.
 */
function scaleBoxUv(geo: THREE.BoxGeometry, w: number, h: number, d: number, unit: number) {
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const faces: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ]
  for (let face = 0; face < 6; face += 1) {
    const [fw, fh] = faces[face]
    for (let i = 0; i < 4; i += 1) {
      const index = face * 4 + i
      uv.setXY(index, (uv.getX(index) * fw) / unit, (uv.getY(index) * fh) / unit)
    }
  }
  uv.needsUpdate = true
}

/**
 * The facade: poured cream stone with real windows in it. One tile is 1.15
 * world units square and holds four openings on two floors, so the same tile
 * windows a two-unit tower and a nine-unit one at the same scale: the UVs are
 * scaled to world space when each box is built.
 *
 * Every window is a recessed opening with a frame, a glass gradient that goes
 * lighter towards the sky, a mullion, a shadow under the head and a lit sill,
 * plus one of four small variations (a blind, a lit room, a darker pane) so a
 * facade does not read as wallpaper.
 */
function facadeTextures(detail: 'tower' | 'block' = 'tower'): {
  map: THREE.CanvasTexture
  glow: THREE.CanvasTexture
} {
  const S = 256
  const cell = S / 2
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')

  // The same four windows again, drawn as light: only the panes that are lit
  // appear here, so at dusk a facade glows from its rooms, not from itself.
  const glowCanvas = document.createElement('canvas')
  glowCanvas.width = S
  glowCanvas.height = S
  const glowCtx = glowCanvas.getContext('2d')
  if (glowCtx) {
    glowCtx.fillStyle = '#000000'
    glowCtx.fillRect(0, 0, S, S)
  }

  if (ctx) {
    ctx.fillStyle = '#e7dcc5'
    ctx.fillRect(0, 0, S, S)
    // A faint vertical rib between the bays, the way a stone pier is cast.
    ctx.fillStyle = 'rgba(116, 99, 72, 0.10)'
    for (let x = cell / 2; x < S; x += cell / 2) ctx.fillRect(x, 0, 1, S)

    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 2; col += 1) {
        const ox = col * cell
        const oy = row * cell
        const variant = (row * 2 + col) % 4
        // Fixed per tile, and different for the two facade families, so the city
        // does not look like one switch was flipped on every window.
        const lit = (variant * 7 + row * 3 + col * 5 + (detail === 'block' ? 2 : 0)) % 7 < 2

        // The floor slab, darker than the wall, with a lit top edge.
        ctx.fillStyle = 'rgba(98, 84, 60, 0.11)'
        ctx.fillRect(ox, oy, cell, 34)
        ctx.fillStyle = 'rgba(255, 252, 242, 0.45)'
        ctx.fillRect(ox, oy + 34, cell, 2)

        const narrow = detail === 'block'
        const wx = ox + (narrow ? 34 : 22)
        const wy = oy + (narrow ? 58 : 50)
        const ww = cell - (narrow ? 68 : 44)
        const wh = cell - (narrow ? 102 : 82)

        // The reveal: the wall turns into the opening.
        ctx.fillStyle = 'rgba(72, 74, 62, 0.9)'
        ctx.fillRect(wx - 1, wy - 1, ww + 2, wh + 2)
        ctx.fillStyle = 'rgba(26, 22, 15, 0.3)'
        ctx.fillRect(wx - 1, wy - 1, ww + 2, 2)

        // The glass: sky above and room below, or a warm room with the lamp on.
        const glass = ctx.createLinearGradient(0, wy, 0, wy + wh)
        if (lit) {
          glass.addColorStop(0, '#ffe8ba')
          glass.addColorStop(0.45, '#f2ca89')
          glass.addColorStop(1, '#c99a55')
        } else {
          glass.addColorStop(0, variant === 2 ? '#9aa6aa' : '#8b979c')
          glass.addColorStop(0.45, '#5b666c')
          glass.addColorStop(1, variant === 3 ? '#333b40' : '#414b51')
        }
        ctx.fillStyle = glass
        ctx.fillRect(wx, wy, ww, wh)

        if (lit && glowCtx) {
          const halo = glowCtx.createLinearGradient(0, wy, 0, wy + wh)
          halo.addColorStop(0, '#fff2d6')
          halo.addColorStop(0.55, '#ffdca6')
          halo.addColorStop(1, '#e2a75c')
          glowCtx.fillStyle = halo
          glowCtx.fillRect(wx, wy, ww, wh)
          glowCtx.fillStyle = 'rgba(0, 0, 0, 0.9)'
          glowCtx.fillRect(wx + ww / 2 - 1, wy, 2, wh)
        }

        // One soft reflection across the top third.
        const sheen = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh * 0.9)
        sheen.addColorStop(0, 'rgba(222, 236, 242, 0.22)')
        sheen.addColorStop(0.6, 'rgba(214, 230, 236, 0)')
        ctx.fillStyle = sheen
        ctx.fillRect(wx, wy, ww, wh)

        // Blinds on one variant, a lit room on another.
        if (variant === 1 && detail === 'tower') {
          ctx.fillStyle = 'rgba(226, 216, 192, 0.30)'
          for (let y = wy + 5; y < wy + wh * 0.6; y += 5) ctx.fillRect(wx, y, ww, 1)
        }
        if (variant === 2 && detail === 'tower') {
          ctx.fillStyle = 'rgba(255, 226, 160, 0.16)'
          ctx.fillRect(wx, wy + wh * 0.55, ww, wh * 0.45)
        }

        // A mullion down the middle and the frame edge.
        ctx.fillStyle = 'rgba(226, 215, 190, 0.55)'
        ctx.fillRect(wx + ww / 2 - 1, wy, 1.5, wh)
        ctx.strokeStyle = 'rgba(24, 28, 25, 0.55)'
        ctx.lineWidth = 1
        ctx.strokeRect(wx + 0.5, wy + 0.5, ww - 1, wh - 1)

        // A shadow under the head, a lit sill under the glass.
        ctx.fillStyle = 'rgba(38, 31, 21, 0.2)'
        ctx.fillRect(wx - 2, wy + wh + 2, ww + 4, 2)
        ctx.fillStyle = 'rgba(255, 252, 242, 0.55)'
        ctx.fillRect(wx - 2, wy + wh + 4, ww + 4, 2)
      }
    }
  }

  const map = new THREE.CanvasTexture(canvas)
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8

  const glow = new THREE.CanvasTexture(glowCanvas)
  glow.wrapS = THREE.RepeatWrapping
  glow.wrapT = THREE.RepeatWrapping
  glow.colorSpace = THREE.SRGBColorSpace
  glow.anisotropy = 8

  return { map, glow }
}

/** Paving for a city block: a fine tile grid, so an empty corner reads as a plaza. */
function pavingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    // Light stone, not asphalt: a block is a paved yard the towers stand on,
    // so it has to read as ground rather than as a hole in the plate.
    ctx.fillStyle = '#8b8574'
    ctx.fillRect(0, 0, 128, 128)
    ctx.strokeStyle = 'rgba(38, 34, 28, 0.16)'
    ctx.lineWidth = 1
    for (let i = 0; i <= 128; i += 32) {
      ctx.beginPath()
      ctx.moveTo(i + 0.5, 0)
      ctx.lineTo(i + 0.5, 128)
      ctx.moveTo(0, i + 0.5)
      ctx.lineTo(128, i + 0.5)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.07)'
    for (let i = 0; i < 40; i += 1) {
      const x = (i * 47) % 124
      const y = (i * 71) % 124
      ctx.fillRect(x, y, 2, 2)
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(5, 5)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/**
 * A tower's rooftop sign: a cream plate with a district stripe, the tower code
 * and a pointer tail that touches the roof. One small canvas per tower.
 */
function rooftopTexture(code: string, color: string): THREE.CanvasTexture {
  const W = 256
  const H = 160
  const x = 10
  const y = 8
  const w = W - x * 2
  const plateH = 122
  const tail = 24
  const r = 7
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, W, H)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + plateH)
    ctx.lineTo(W / 2 + 13, y + plateH)
    ctx.lineTo(W / 2, y + plateH + tail)
    ctx.lineTo(W / 2 - 13, y + plateH)
    ctx.lineTo(x, y + plateH)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
    ctx.fillStyle = '#f2e8d2'
    ctx.fill()
    ctx.lineWidth = 5
    ctx.strokeStyle = '#1b201a'
    ctx.stroke()

    ctx.fillStyle = color
    ctx.fillRect(x + 6, y + 6, w - 12, 13)

    const size = code.length > 2 ? 54 : code.length === 2 ? 66 : 82
    ctx.font = `700 ${size}px "IBM Plex Mono", ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#171d18'
    ctx.fillText(code, W / 2, y + 19 + (plateH - 19) / 2 + 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/**
 * A landmark's fascia sign: the technology's own mark on an enamelled plate in
 * its brand colour, bolted flat to the tower's shaft. Two towers per district
 * carry one, so a logo on the skyline always names something you can open.
 */
function logoSign(logo: TechLogo): THREE.CanvasTexture {
  const W = 256
  const H = 160
  const inset = 6
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, W, H)
    // A shadow line under the plate, so it stands off the windows.
    ctx.beginPath()
    ctx.roundRect(inset, inset + 2, W - inset * 2, H - inset * 2, 20)
    ctx.fillStyle = 'rgba(12, 16, 13, 0.55)'
    ctx.fill()
    ctx.beginPath()
    ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2 - 2, 20)
    ctx.fillStyle = logo.hex
    ctx.fill()
    ctx.lineWidth = 7
    ctx.strokeStyle = 'rgba(246, 239, 221, 0.92)'
    ctx.stroke()

    const size = H - inset * 2 - 34
    ctx.save()
    ctx.translate(W / 2 - size / 2, H / 2 - size / 2)
    ctx.scale(size / 24, size / 24)
    ctx.fillStyle = markInk(logo.hex)
    ctx.fill(new Path2D(logo.path))
    ctx.restore()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** The mark is drawn in whichever ink stands off the badge's brand colour. */
function markInk(hex: string): string {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return luminance > 0.55 ? '#141a17' : '#f6efdd'
}

type RectMesh = (rect: Rect, height: number, y: number, material: THREE.Material) => THREE.Mesh

/* ——— the street kit ————————————————————————————————————————————————————————
   What makes a city look built rather than modelled is the small stuff: a tank
   on a roof, a signal on its pole, a bench, a bin, a planter. Every shape here
   becomes one InstancedMesh, so the whole set is a dozen draw calls, and none
   of it is touched per frame. */

type KitItem = { x: number; y: number; z: number; ry?: number; s?: number }

type KitShape =
  'tank' | 'unit' | 'vent' | 'stair' | 'pole' | 'head' | 'bollard' | 'bench' | 'bin' | 'planter'

type Kit = Record<KitShape, KitItem[]>

const emptyKit = (): Kit => ({
  tank: [],
  unit: [],
  vent: [],
  stair: [],
  pole: [],
  head: [],
  bollard: [],
  bench: [],
  bin: [],
  planter: [],
})

/** A tiny deterministic hash, so the city is the same city on every load. */
function seedHash(seed: string): number {
  let value = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    value ^= seed.charCodeAt(i)
    value = Math.imul(value, 16777619)
  }
  return (value >>> 0) / 4294967295
}

/** A soft round falloff: the darkening where a wall meets the ground. */
function contactShadowTexture(): THREE.CanvasTexture {
  const S = 64
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(S / 2, S / 2, S * 0.12, S / 2, S / 2, S / 2)
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.85)')
    gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)')
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, S, S)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Tarmac: a dark, faintly blue surface with grit in it, not a flat green. */
function asphaltTexture(): THREE.CanvasTexture {
  const S = 128
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#3b4042'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 900; i += 1) {
      const x = (i * 61) % S
      const y = (i * 97) % S
      ctx.fillStyle = i % 3 === 0 ? 'rgba(214, 216, 208, 0.09)' : 'rgba(12, 14, 14, 0.16)'
      ctx.fillRect(x, y, 1 + (i % 2), 1)
    }
    // A repair seam, so the tarmac is not a perfect field.
    ctx.strokeStyle = 'rgba(20, 22, 22, 0.22)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(0, S * 0.62)
    ctx.lineTo(S, S * 0.58)
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** The warm pool a lamp throws on the tarmac. */
function lampPoolTexture(): THREE.CanvasTexture {
  const S = 64
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(S / 2, S / 2, 1, S / 2, S / 2, S / 2)
    gradient.addColorStop(0, 'rgba(255, 226, 170, 0.95)')
    gradient.addColorStop(0.32, 'rgba(255, 206, 138, 0.4)')
    gradient.addColorStop(0.68, 'rgba(240, 176, 104, 0.11)')
    gradient.addColorStop(1, 'rgba(240, 176, 104, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, S, S)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** The ground floor of a neighbourhood block: glass, a door, a warm room. */
function shopTexture(): THREE.CanvasTexture {
  const S = 128
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#cfc2a6'
    ctx.fillRect(0, 0, S, S)
    // The stone plinth the glass sits on.
    ctx.fillStyle = '#b9ab8e'
    ctx.fillRect(0, S - 14, S, 14)
    ctx.fillStyle = 'rgba(60, 48, 32, 0.22)'
    ctx.fillRect(0, S - 15, S, 1)

    const bays = [
      { x: 6, w: 46, door: false },
      { x: 58, w: 20, door: true },
      { x: 84, w: 38, door: false },
    ]
    for (const bay of bays) {
      const top = 18
      const bottom = S - 16
      if (bay.door) {
        ctx.fillStyle = '#4b3d2a'
        ctx.fillRect(bay.x, top + 12, bay.w, bottom - top - 12)
        ctx.fillStyle = '#e8d6a8'
        ctx.fillRect(bay.x + 4, top + 18, bay.w - 8, 16)
        ctx.fillStyle = 'rgba(40, 32, 20, 0.35)'
        ctx.fillRect(bay.x, top + 12, bay.w, 2)
        continue
      }
      // A warm room behind the glass.
      const glow = ctx.createLinearGradient(0, top, 0, bottom)
      glow.addColorStop(0, '#f6e2b4')
      glow.addColorStop(0.62, '#dcbe86')
      glow.addColorStop(1, '#a8814c')
      ctx.fillStyle = glow
      ctx.fillRect(bay.x, top, bay.w, bottom - top)
      // Shelves and a couple of silhouettes, so the room has depth.
      ctx.fillStyle = 'rgba(74, 52, 28, 0.5)'
      ctx.fillRect(bay.x, top + 26, bay.w, 2)
      ctx.fillRect(bay.x, top + 46, bay.w, 2)
      ctx.fillStyle = 'rgba(74, 52, 28, 0.42)'
      for (let i = 0; i < 3; i += 1) {
        const boxX = bay.x + 6 + i * 13
        ctx.fillRect(boxX, top + 16, 7, 10)
      }
      // The frame around it, mullion down the middle.
      ctx.strokeStyle = 'rgba(38, 30, 20, 0.62)'
      ctx.lineWidth = 2
      ctx.strokeRect(bay.x + 1, top + 1, bay.w - 2, bottom - top - 2)
      ctx.fillStyle = 'rgba(38, 30, 20, 0.35)'
      ctx.fillRect(bay.x + bay.w / 2 - 1, top, 2, bottom - top)
    }
    // The awning line over the whole run.
    ctx.fillStyle = '#8c6a45'
    ctx.fillRect(0, 8, S, 9)
    ctx.fillStyle = 'rgba(255, 248, 232, 0.22)'
    ctx.fillRect(0, 8, S, 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** A signal head: dark housing, three lenses, the bottom one lit. */
function signalTexture(): THREE.CanvasTexture {
  const W = 32
  const H = 80
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#22251f'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = 'rgba(255, 250, 240, 0.10)'
    ctx.fillRect(0, 0, W, 2)
    const lens = (y: number, lit: boolean, colour: string) => {
      ctx.beginPath()
      ctx.arc(W / 2, y, 8, 0, Math.PI * 2)
      ctx.fillStyle = lit ? colour : 'rgba(12, 14, 12, 0.9)'
      ctx.fill()
      if (lit) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }
    lens(16, false, '#e2564a')
    lens(40, false, '#e6b64a')
    lens(64, true, '#4fe08a')
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function createSkillCity(host: HTMLElement, options: SceneOptions): SkillCityController {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400)

  // Phones get a lighter renderer: fewer pixels, a smaller shadow map. The
  // geometry is the same, so nothing about the city changes except its cost.
  const lightDevice = window.matchMedia('(pointer: coarse)').matches || host.clientWidth < 620

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setClearColor(0x000000, 0)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lightDevice ? 1.5 : 1.9))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const canvas = renderer.domElement
  canvas.className = 'city-webgl'
  host.appendChild(canvas)

  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  const facadeArt = facadeTextures('tower')
  const facade = track(facadeArt.map)
  const facadePlainArt = facadeTextures('block')
  const facadePlain = track(facadePlainArt.map)
  const facadeGlow = track(facadePlainArt.glow)
  const paving = track(pavingTexture())
  const assets = {
    fabric: track(
      new THREE.MeshLambertMaterial({
        map: facadePlain,
        color: 0xe4d8bf,
        emissive: 0xffd7a0,
        emissiveMap: facadeGlow,
        emissiveIntensity: 0.72,
      }),
    ),
    plate: track(new THREE.MeshLambertMaterial({ color: 0x191c1a })),
    green: track(new THREE.MeshBasicMaterial({ color: HOT })),
    lane: track(new THREE.MeshLambertMaterial({ map: track(asphaltTexture()) })),
    dash: track(new THREE.MeshBasicMaterial({ color: 0xd7ccb3 })),
    // The footway between kerb and road: light stone, a shade under the dashes.
    walk: track(new THREE.MeshLambertMaterial({ color: 0xa79d86 })),
    outlineHover: track(
      new THREE.LineBasicMaterial({ color: HOT, transparent: true, opacity: 0.9 }),
    ),
    outlineSelect: track(new THREE.LineBasicMaterial({ color: HOT })),
    district: track(new THREE.LineBasicMaterial({ color: HOT })),
  }

  const kit = emptyKit()
  const kitStone = track(new THREE.MeshLambertMaterial({ color: 0xb3a88f }))
  const kitMetal = track(new THREE.MeshLambertMaterial({ color: 0x33372f }))
  const shopArt = track(shopTexture())
  const shopMaterial = track(
    new THREE.MeshLambertMaterial({
      map: shopArt,
      emissive: 0xffc98a,
      emissiveMap: track(shopTexture()),
      emissiveIntensity: 0.7,
    }),
  )
  const kitWood = track(new THREE.MeshLambertMaterial({ color: 0x6a5539 }))
  const kitSignal = track(
    new THREE.MeshBasicMaterial({ map: track(signalTexture()), toneMapped: false }),
  )

  const KIT_SHAPES: Record<
    KitShape,
    { geometry: THREE.BufferGeometry; material: THREE.Material; castShadow: boolean }
  > = {
    tank: {
      geometry: track(
        mergeGeometries([
          new THREE.CylinderGeometry(0.12, 0.12, 0.24, 8).translate(0, 0.12, 0),
          new THREE.CylinderGeometry(0.05, 0.05, 0.04, 6).translate(0, 0.26, 0),
          new THREE.BoxGeometry(0.28, 0.03, 0.28).translate(0, 0.015, 0),
        ]),
      ),
      material: kitMetal,
      castShadow: true,
    },
    unit: {
      geometry: track(new THREE.BoxGeometry(0.34, 0.2, 0.26).translate(0, 0.1, 0)),
      material: kitMetal,
      castShadow: true,
    },
    vent: {
      geometry: track(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 6).translate(0, 0.13, 0)),
      material: kitMetal,
      castShadow: true,
    },
    stair: {
      geometry: track(new THREE.BoxGeometry(0.42, 0.3, 0.36).translate(0, 0.15, 0)),
      material: kitStone,
      castShadow: true,
    },
    pole: {
      geometry: track(new THREE.CylinderGeometry(0.024, 0.03, 0.72, 6).translate(0, 0.36, 0)),
      material: kitMetal,
      castShadow: true,
    },
    head: {
      geometry: track(new THREE.BoxGeometry(0.13, 0.32, 0.11).translate(0, 0.16, 0)),
      material: kitSignal,
      castShadow: false,
    },
    bollard: {
      geometry: track(new THREE.CylinderGeometry(0.032, 0.038, 0.17, 6).translate(0, 0.085, 0)),
      material: kitStone,
      castShadow: true,
    },
    bench: {
      geometry: track(
        mergeGeometries([
          new THREE.BoxGeometry(0.5, 0.05, 0.16).translate(0, 0.16, 0),
          new THREE.BoxGeometry(0.5, 0.14, 0.03).translate(0, 0.26, -0.065),
          new THREE.BoxGeometry(0.04, 0.16, 0.14).translate(-0.2, 0.08, 0),
          new THREE.BoxGeometry(0.04, 0.16, 0.14).translate(0.2, 0.08, 0),
        ]),
      ),
      material: kitWood,
      castShadow: true,
    },
    bin: {
      geometry: track(
        mergeGeometries([
          new THREE.CylinderGeometry(0.07, 0.06, 0.19, 8).translate(0, 0.095, 0),
          new THREE.CylinderGeometry(0.075, 0.075, 0.02, 8).translate(0, 0.2, 0),
        ]),
      ),
      material: kitMetal,
      castShadow: true,
    },
    planter: {
      geometry: track(
        mergeGeometries([
          new THREE.BoxGeometry(0.3, 0.15, 0.3).translate(0, 0.075, 0),
          new THREE.BoxGeometry(0.24, 0.06, 0.24).translate(0, 0.18, 0),
        ]),
      ),
      material: kitStone,
      castShadow: true,
    },
  }

  /* A district owns a hue: strong on its roofs and kerb, pale on its walls.
     The unnamed neighbourhood blocks stay cream, so a coloured tower always
     means a skill you can open. */
  type DistrictLook = {
    facade: THREE.Material[]
    roof: THREE.Material
    side: THREE.Material
    detail: THREE.Material
    plot: THREE.Material
    kerb: THREE.Material
  }
  // The brand green, but as paint on a building rather than as a highlight:
  // the same hue, less of the voltage.
  const siteGreen = track(new THREE.MeshLambertMaterial({ color: 0x0f9d63 }))
  const cream = new THREE.Color(0xeee3cc)
  const districtLooks = new Map<DistrictId, DistrictLook>()
  for (const district of districts) {
    const ink = new THREE.Color(district.color)
    const facadeMaterial = track(
      new THREE.MeshLambertMaterial({
        map: facade,
        color: ink.clone().lerp(cream, 0.52),
        emissive: 0xffd7a0,
        emissiveMap: facadeArt.glow,
        emissiveIntensity: 0.72,
      }),
    )
    const roofMaterial = track(
      new THREE.MeshLambertMaterial({ color: ink.clone().lerp(cream, 0.18) }),
    )
    const sideMaterial = track(
      new THREE.MeshLambertMaterial({ color: ink.clone().lerp(cream, 0.52) }),
    )
    const detailMaterial = track(
      new THREE.MeshLambertMaterial({ color: ink.clone().lerp(cream, 0.4) }),
    )
    const plotMaterial = track(
      new THREE.MeshLambertMaterial({
        map: paving,
        color: ink.clone().lerp(new THREE.Color(0xffffff), 0.62),
      }),
    )
    const kerbMaterial = track(
      new THREE.MeshLambertMaterial({ color: ink.clone().lerp(cream, 0.2) }),
    )
    districtLooks.set(district.id, {
      facade: [
        facadeMaterial,
        facadeMaterial,
        roofMaterial,
        roofMaterial,
        facadeMaterial,
        facadeMaterial,
      ],
      roof: roofMaterial,
      side: sideMaterial,
      detail: detailMaterial,
      plot: plotMaterial,
      kerb: kerbMaterial,
    })
  }

  /* ——— light ————————————————————————————————————————————————————————————— */

  // Dusk. The sun is low and warm; the sky fill is cool and weak, so shadows
  // go blue and every lit window is the brightest thing in the city.
  const sun = new THREE.DirectionalLight(0xffd2a1, 2.45)
  sun.position.set(-30, 26, 22)
  sun.castShadow = true
  const shadowSize = lightDevice ? 1024 : 2048
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  sun.shadow.camera.left = -34
  sun.shadow.camera.right = 34
  sun.shadow.camera.top = 32
  sun.shadow.camera.bottom = -32
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 130
  sun.shadow.bias = -0.0007
  sun.shadow.normalBias = 0.035
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun)
  scene.add(sun.target)

  const hemi = new THREE.HemisphereLight(0xa8bcd6, 0x2c2720, 1.75)
  // A weak warm bounce from the shopfronts and the lamps, from the other side.
  const bounce = new THREE.DirectionalLight(0xffb877, 0.72)
  bounce.position.set(20, 9, -18)
  scene.add(bounce)
  scene.add(hemi)

  /* ——— the plate ————————————————————————————————————————————————————————— */

  const plateGeometry = new THREE.ExtrudeGeometry(
    plateShape(PLATE.width, PLATE.depth, PLATE.radius),
    {
      depth: PLATE.thickness,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.1,
      bevelSegments: 2,
      curveSegments: 6,
    },
  )
  plateGeometry.rotateX(-Math.PI / 2)
  // The bevel adds 0.1 below and above the extrusion, so the slab's top face
  // sits at thickness + bevel. Drop the whole thing until that face is at 0.02.
  plateGeometry.translate(0, -(PLATE.thickness + 0.1) + 0.02, 0)
  track(plateGeometry)
  const plate = new THREE.Mesh(plateGeometry, assets.plate)
  plate.receiveShadow = true
  scene.add(plate)
  const island = buildCityIsland(scene, track, PLATE)

  const rectMesh: RectMesh = (rect, height, y, material) => {
    const geo = track(new THREE.BoxGeometry(rect.w, height, rect.d))
    const mesh = new THREE.Mesh(geo, material)
    mesh.position.set(rect.x, y + height / 2, rect.z)
    mesh.receiveShadow = material === assets.dash || material === assets.green ? false : true
    return mesh
  }

  // The carriageway: tarmac, with the same grain on every corridor.
  for (const rect of greenRoads) {
    const geo = track(new THREE.BoxGeometry(rect.w, 0.05, rect.d))
    scaleBoxUv(geo, rect.w, 0.05, rect.d, 1.7)
    const mesh = new THREE.Mesh(geo, assets.lane)
    mesh.position.set(rect.x, 0.033, rect.z)
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  // Cream lane dashes.
  for (const rect of roadDashes) {
    const mesh = rectMesh(rect, 0.03, 0.04, assets.dash)
    scene.add(mesh)
  }
  // A printed rule around the diorama edge.
  for (const rect of plateRim) {
    const mesh = rectMesh(rect, 0.03, 0.02, assets.dash)
    mesh.receiveShadow = false
    scene.add(mesh)
  }

  /* ——— the blocks ——————————————————————————————————————————————————————— */

  const plotMeshes = new Map<DistrictId, THREE.Mesh>()
  const districtRings = new Map<DistrictId, THREE.Line>()
  const trees: Array<{ x: number; z: number }> = []
  const kerbLines: THREE.BufferGeometry[] = []
  const placeDummy = new THREE.Object3D()

  for (const district of districts) {
    const rect = plotRect(district)
    const look = districtLooks.get(district.id)!
    const platform = rectMesh(rect, PLOT_HEIGHT, 0, look.plot)
    platform.castShadow = false
    platform.receiveShadow = true
    platform.userData.districtId = district.id
    plotMeshes.set(district.id, platform)
    scene.add(platform)

    // The footway: a pale band of pavement between the road and the block, so a
    // street has two edges instead of green running straight into the kerb.
    const walk = 0.5
    const footway: Rect[] = [
      { x: rect.x, z: rect.z - PLOT / 2 - walk / 2, w: PLOT + walk * 2, d: walk },
      { x: rect.x, z: rect.z + PLOT / 2 + walk / 2, w: PLOT + walk * 2, d: walk },
      { x: rect.x - PLOT / 2 - walk / 2, z: rect.z, w: walk, d: PLOT },
      { x: rect.x + PLOT / 2 + walk / 2, z: rect.z, w: walk, d: PLOT },
    ]
    for (const strip of footway) {
      const mesh = rectMesh(strip, 0.05, 0.012, assets.walk)
      mesh.receiveShadow = true
      scene.add(mesh)
    }

    // Street trees along the footway, so the pavement has something on it.
    const walkLine = PLOT / 2 + walk / 2
    const treeAt = (x: number, z: number) => trees.push({ x, z })
    for (let t = -PLOT / 2 + 1.1; t <= PLOT / 2 - 1.1; t += 4.2) {
      treeAt(rect.x + t, rect.z - walkLine)
      treeAt(rect.x + t, rect.z + walkLine)
      treeAt(rect.x - walkLine, rect.z + t)
      treeAt(rect.x + walkLine, rect.z + t)
    }

    // A painted green kerb line around the footway: the brand colour, back
    // where a street can wear it without shouting.
    const edge = 0.07
    const outer = PLOT / 2 + walk + edge / 2
    for (const strip of [
      { x: rect.x, z: rect.z - outer, w: PLOT + walk * 2 + edge * 2, d: edge },
      { x: rect.x, z: rect.z + outer, w: PLOT + walk * 2 + edge * 2, d: edge },
      { x: rect.x - outer, z: rect.z, w: edge, d: PLOT + walk * 2 },
      { x: rect.x + outer, z: rect.z, w: edge, d: PLOT + walk * 2 },
    ]) {
      kerbLines.push(
        new THREE.BoxGeometry(strip.w, 0.02, strip.d).translate(strip.x, 0.058, strip.z),
      )
    }

    // Furniture on the same footway: a bench facing the road, a bin beside it,
    // a planter on the opposite kerb, bollards on the four corners.
    const walkY = 0.07
    const side = seedHash(`${district.id}:side`) > 0.5 ? 1 : -1
    kit.bench.push({
      x: rect.x - 1.9,
      y: walkY,
      z: rect.z + side * (walkLine + 0.05),
      ry: side > 0 ? 0 : Math.PI,
    })
    kit.bin.push({ x: rect.x - 1.25, y: walkY, z: rect.z + side * (walkLine + 0.05) })
    kit.planter.push({ x: rect.x + 2.1, y: walkY, z: rect.z - side * (walkLine + 0.02) })
    kit.planter.push({ x: rect.x - walkLine - 0.02, y: walkY, z: rect.z + 2.1 })
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.bollard.push({
          x: rect.x + sx * (PLOT / 2 + walk * 0.55),
          y: walkY,
          z: rect.z + sz * (PLOT / 2 + walk * 0.55),
        })
      }
    }

    // A thin cream kerb around the platform.
    const k = 0.14
    const rim: Rect[] = [
      { x: rect.x, z: rect.z - PLOT / 2 + k / 2, w: PLOT, d: k },
      { x: rect.x, z: rect.z + PLOT / 2 - k / 2, w: PLOT, d: k },
      { x: rect.x - PLOT / 2 + k / 2, z: rect.z, w: k, d: PLOT },
      { x: rect.x + PLOT / 2 - k / 2, z: rect.z, w: k, d: PLOT },
    ]
    for (const strip of rim) {
      const mesh = rectMesh(strip, 0.06, PLOT_HEIGHT, look.kerb)
      mesh.castShadow = false
      scene.add(mesh)
    }

    // The green outline that marks the open district.
    const half = PLOT / 2 - 0.1
    const y = PLOT_HEIGHT + 0.02
    const points = [
      new THREE.Vector3(rect.x - half, y, rect.z - half),
      new THREE.Vector3(rect.x + half, y, rect.z - half),
      new THREE.Vector3(rect.x + half, y, rect.z + half),
      new THREE.Vector3(rect.x - half, y, rect.z + half),
      new THREE.Vector3(rect.x - half, y, rect.z - half),
    ]
    const ringGeo = track(new THREE.BufferGeometry().setFromPoints(points))
    const ring = new THREE.Line(ringGeo, assets.district)
    ring.visible = false
    ring.renderOrder = 3
    districtRings.set(district.id, ring)
    scene.add(ring)
  }

  if (kerbLines.length > 0) {
    const kerbMesh = new THREE.Mesh(track(mergeGeometries(kerbLines)), siteGreen)
    kerbMesh.receiveShadow = false
    scene.add(kerbMesh)
    for (const geometry of kerbLines) geometry.dispose()
  }

  // Trees: one instanced trunk and one instanced crown for the whole city.
  if (trees.length > 0) {
    const trunkGeometry = track(
      new THREE.CylinderGeometry(0.038, 0.055, 0.34, 5).translate(0, 0.17, 0),
    )
    const crownGeometry = track(
      mergeGeometries([
        new THREE.IcosahedronGeometry(0.3, 0).translate(0, 0.52, 0),
        new THREE.IcosahedronGeometry(0.2, 0).translate(0.1, 0.7, -0.07),
      ]),
    )
    const trunkMaterial = track(new THREE.MeshLambertMaterial({ color: 0x53412c }))
    const crownMaterial = track(new THREE.MeshLambertMaterial({ color: 0x6c7f45 }))
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, trees.length)
    const crowns = new THREE.InstancedMesh(crownGeometry, crownMaterial, trees.length)
    crowns.castShadow = true
    trunks.castShadow = true
    trees.forEach((tree, index) => {
      placeDummy.position.set(tree.x, 0.06, tree.z)
      placeDummy.rotation.set(0, (tree.x * 7.3 + tree.z * 3.1) % 6.283, 0)
      placeDummy.scale.setScalar(1)
      placeDummy.updateMatrix()
      trunks.setMatrixAt(index, placeDummy.matrix)
      crowns.setMatrixAt(index, placeDummy.matrix)
    })
    trunks.instanceMatrix.needsUpdate = true
    crowns.instanceMatrix.needsUpdate = true
    scene.add(trunks)
    scene.add(crowns)
  }

  /* ——— the buildings ———————————————————————————————————————————————————— */

  type BuildingRecord = {
    data: CityBuilding
    group: THREE.Group
    outline: THREE.LineSegments
    pad: THREE.Mesh
    districtId: DistrictId
  }

  const pickables: THREE.Object3D[] = []
  const records = new Map<string, BuildingRecord>()

  const buildRecord = (b: CityBuilding): BuildingRecord => {
    const look = districtLooks.get(b.district.id)!
    const group = new THREE.Group()
    for (const part of buildingParts(b)) {
      const geo = track(new THREE.BoxGeometry(part.w, part.h, part.d))
      scaleBoxUv(geo, part.w, part.h, part.d, 1.15)
      const material =
        part.kind === 'facade'
          ? look.facade
          : part.kind === 'roof'
            ? look.roof
            : part.kind === 'detail'
              ? look.detail
              : part.kind === 'side'
                ? look.side
                : siteGreen
      const mesh = new THREE.Mesh(geo, material)
      mesh.position.set(part.x, part.y + part.h / 2, part.z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)
    }
    group.userData.skillId = b.id

    // A crisp technical box around the whole silhouette, shown on hover.
    // Measured with the group at the origin, so the outline's position is local.
    group.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(group)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const outlineGeo = track(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x + 0.07, size.y + 0.07, size.z + 0.07)),
    )
    const outline = new THREE.LineSegments(outlineGeo, assets.outlineHover)
    outline.position.copy(center)
    outline.visible = false
    outline.renderOrder = 4
    outline.raycast = () => {}
    group.add(outline)

    // A flat green pad under the tower, so the selection reads from across the plate.
    const padGeo = track(new THREE.BoxGeometry(b.w + 0.7, 0.05, b.d + 0.7))
    const pad = new THREE.Mesh(padGeo, assets.green)
    pad.position.set(0, 0.02, 0)
    pad.visible = false
    pad.raycast = () => {}
    group.add(pad)

    // A small plate above the roof: the tower's code, its district stripe and
    // a tail that points back at the roof. Sprites always face the camera, so
    // the code stays readable while the city is orbited.
    const signTexture = track(rooftopTexture(b.skill.short, b.district.color))
    const signMaterial = track(
      new THREE.SpriteMaterial({
        map: signTexture,
        transparent: true,
        depthWrite: false,
        alphaTest: 0.02,
      }),
    )
    const sign = new THREE.Sprite(signMaterial)
    const signHeight = 1.625
    sign.scale.set(2.6, signHeight, 1)
    sign.position.set(center.x, box.max.y + 0.08 + signHeight / 2, center.z)
    sign.renderOrder = 6
    group.add(sign)

    // A landmark wears its mark on all four faces of its shaft, so the sign is
    // there whichever way the city is orbited. Flat plates two centimetres off
    // the wall: the tower keeps exactly the geometry buildingParts() drew.
    const logo = techLogos[b.id]
    if (logo && b.shape !== 'construction') {
      const signGeo = track(new THREE.PlaneGeometry(1, 1))
      const signMat = track(
        new THREE.MeshBasicMaterial({
          map: track(logoSign(logo)),
          transparent: true,
          depthWrite: false,
          alphaTest: 0.05,
        }),
      )
      const wide = Math.min(1.55, Math.max(0.72, b.w * 0.9))
      const deep = Math.min(1.55, Math.max(0.72, b.d * 0.9))
      const y = b.h * (b.shape === 'block' ? 0.5 : 0.66)
      const faces: Array<[number, number, number, number]> = [
        [0, b.d / 2 + 0.02, 0, wide],
        [0, -b.d / 2 - 0.02, Math.PI, wide],
        [b.w / 2 + 0.02, 0, Math.PI / 2, deep],
        [-b.w / 2 - 0.02, 0, -Math.PI / 2, deep],
      ]
      for (const [px, pz, ry, width] of faces) {
        const signPlace = new THREE.Mesh(signGeo, signMat)
        signPlace.position.set(px, y, pz)
        signPlace.rotation.y = ry
        signPlace.scale.set(width, width * 0.625, 1)
        signPlace.renderOrder = 5
        signPlace.raycast = () => {}
        group.add(signPlace)
      }
    }

    group.position.set(b.x, PLOT_HEIGHT + 0.01, b.z)

    const record: BuildingRecord = {
      data: b,
      group,
      outline,
      pad,
      districtId: b.district.id,
    }
    records.set(b.id, record)
    scene.add(group)
    pickables.push(group)
    return record
  }

  for (const building of cityBuildings) buildRecord(building)

  // Plenty of roof to fill: tanks and stair heads on the tall ones, vents and
  // plant on the rest.
  for (const building of cityBuildings) {
    const top = PLOT_HEIGHT + building.h + 0.01
    const roll = seedHash(`${building.id}:roof`)
    const sway = (n: string) => (seedHash(`${building.id}:${n}`) - 0.5) * building.w * 0.42
    if (building.h > 2.4) {
      kit.tank.push({
        x: building.x + sway('t'),
        y: top,
        z: building.z + sway('u'),
        ry: roll * 6.28,
      })
      kit.vent.push({ x: building.x + sway('v'), y: top, z: building.z + sway('w') })
      if (roll > 0.45)
        kit.stair.push({ x: building.x + sway('s'), y: top, z: building.z + sway('q'), ry: 0 })
      if (roll > 0.7)
        kit.unit.push({ x: building.x + sway('e'), y: top, z: building.z + sway('r') })
    } else {
      kit.unit.push({
        x: building.x + sway('t'),
        y: top,
        z: building.z + sway('u'),
        ry: roll * 3.1,
      })
      if (roll > 0.4)
        kit.vent.push({ x: building.x + sway('v'), y: top, z: building.z + sway('w') })
    }
  }

  const shopPieces: THREE.BufferGeometry[] = []

  // Neighbourhood: low unnamed blocks. They cast shadows but are not pickable.
  const BAND = 0.46
  for (const fabric of cityFabric) {
    const group = new THREE.Group()
    group.position.set(fabric.x, PLOT_HEIGHT + 0.01, fabric.z)
    const bodyH = Math.max(0.4, fabric.h - BAND)
    const geo = track(new THREE.BoxGeometry(fabric.w, bodyH, fabric.d))
    scaleBoxUv(geo, fabric.w, bodyH, fabric.d, 1.15)
    const mesh = new THREE.Mesh(geo, assets.fabric)
    mesh.position.y = BAND + bodyH / 2
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    scene.add(group)

    // The ground floor: shopfront glass in a stone band, drawn as its own box
    // so the warm room reads from street level.
    const shopGeo = new THREE.BoxGeometry(fabric.w + 0.015, BAND, fabric.d + 0.015)
    scaleBoxUv(shopGeo, fabric.w + 0.015, BAND, fabric.d + 0.015, 1.9)
    shopGeo.translate(fabric.x, PLOT_HEIGHT + 0.01 + BAND / 2, fabric.z)
    shopPieces.push(shopGeo)

    // A tank, a vent, a stair head: roofs are never empty.
    const top = PLOT_HEIGHT + fabric.h + 0.01
    const roll = seedHash(`${fabric.x}:${fabric.z}`)
    if (roll > 0.36) kit.tank.push({ x: fabric.x, y: top, z: fabric.z, ry: roll * 6.28 })
    if (roll < 0.72) kit.vent.push({ x: fabric.x + 0.34, y: top, z: fabric.z - 0.3 })
    if (roll > 0.5)
      kit.unit.push({ x: fabric.x - 0.36, y: top, z: fabric.z + 0.28, ry: roll * 3.1 })
    if (roll > 0.86) kit.stair.push({ x: fabric.x, y: top, z: fabric.z - 0.2, ry: 0 })
  }

  if (shopPieces.length > 0) {
    const shops = new THREE.Mesh(track(mergeGeometries(shopPieces)), shopMaterial)
    shops.castShadow = false
    shops.receiveShadow = true
    scene.add(shops)
  }

  // A signal on each corner of the two crossings, facing the middle of the
  // junction, so the avenues read as controlled rather than free-for-all.
  for (const junction of junctions) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = junction.x + sx * (ROAD / 2 + 0.36)
        const z = junction.z + sz * (ROAD / 2 + 0.36)
        const ry = Math.atan2(junction.x - x, junction.z - z)
        kit.pole.push({ x, y: 0.06, z, ry })
        kit.head.push({ x, y: 0.06 + 0.72, z, ry })
      }
    }
  }

  // The lamps throw warm pools on the tarmac: one additive quad under each
  // head, so the streets are lit without a single real light in the scene.
  if (cityLamps.length > 0) {
    const poolGeometry = track(new THREE.PlaneGeometry(3.3, 3.3).rotateX(-Math.PI / 2))
    const poolMaterial = track(
      new THREE.MeshBasicMaterial({
        map: track(lampPoolTexture()),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.75,
      }),
    )
    const pools = new THREE.InstancedMesh(poolGeometry, poolMaterial, cityLamps.length)
    pools.renderOrder = 2
    cityLamps.forEach((lamp, index) => {
      placeDummy.position.set(
        lamp.x + Math.cos(lamp.arm) * 0.35,
        0.08,
        lamp.z - Math.sin(lamp.arm) * 0.35,
      )
      placeDummy.rotation.set(0, 0, 0)
      placeDummy.scale.setScalar(1)
      placeDummy.updateMatrix()
      pools.setMatrixAt(index, placeDummy.matrix)
    })
    pools.instanceMatrix.needsUpdate = true
    scene.add(pools)
  }

  /* ——— the street kit ————————————————————————————————————————————————————
     Detail at this scale lives at knee height and on the roof: a water tank, a
     stair head, a signal on its pole, a bench nobody is sitting on. Everything
     here is one instanced mesh per shape, so the whole set is a dozen draw
     calls and none of it is touched per frame. */

  const kitEntries = Object.entries(kit) as Array<[KitShape, KitItem[]]>
  for (const [shape, items] of kitEntries) {
    if (items.length === 0) continue
    const spec = KIT_SHAPES[shape]
    const mesh = new THREE.InstancedMesh(spec.geometry, spec.material, items.length)
    mesh.castShadow = spec.castShadow
    mesh.receiveShadow = spec.castShadow
    items.forEach((item, index) => {
      placeDummy.position.set(item.x, item.y, item.z)
      placeDummy.rotation.set(0, item.ry ?? 0, 0)
      placeDummy.scale.setScalar(item.s ?? 1)
      placeDummy.updateMatrix()
      mesh.setMatrixAt(index, placeDummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    scene.add(mesh)
  }

  // Soft contact shadows. The sun map gives the long shadows; this is the
  // darkening where a wall actually meets the ground, which is what makes a
  // block look like it is standing on the plate rather than floating over it.
  const contactTexture = track(contactShadowTexture())
  const contactMaterial = track(
    new THREE.MeshBasicMaterial({
      map: contactTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  )
  const contactGeo = track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
  const contacts: Array<{ x: number; z: number; w: number; d: number; y: number }> = [
    ...cityBuildings.map((b) => ({
      x: b.x,
      z: b.z,
      w: b.w + 1.1,
      d: b.d + 1.1,
      y: PLOT_HEIGHT + 0.012,
    })),
    ...cityFabric.map((f) => ({
      x: f.x,
      z: f.z,
      w: f.w + 0.9,
      d: f.d + 0.9,
      y: PLOT_HEIGHT + 0.012,
    })),
  ]
  const contactMesh = new THREE.InstancedMesh(contactGeo, contactMaterial, contacts.length)
  contactMesh.renderOrder = 1
  contacts.forEach((c, index) => {
    placeDummy.position.set(c.x, c.y, c.z)
    placeDummy.rotation.set(0, 0, 0)
    placeDummy.scale.set(c.w, 1, c.d)
    placeDummy.updateMatrix()
    contactMesh.setMatrixAt(index, placeDummy.matrix)
  })
  contactMesh.instanceMatrix.needsUpdate = true
  scene.add(contactMesh)

  // The civic layer: shelters, hoardings, a crane, manholes, puddles.
  addCityProps(scene, { track })

  // Traffic, kerb lamps and zebra crossings: real kit cars running the avenues,
  // with the traffic rules in cityTraffic.ts.
  const traffic = createTraffic(scene, camera, !options.reducedMotion)

  for (const mesh of plotMeshes.values()) pickables.push(mesh)

  /* ——— camera ———————————————————————————————————————————————————————————— */

  const cam = {
    azimuth: DEFAULT_AZIMUTH + (options.reducedMotion ? 0 : 0.3),
    elevation: DEFAULT_ELEVATION,
    zoom: options.reducedMotion ? 1 : 0.88,
    shift: 0,
    shiftY: 0,
    target: new THREE.Vector3(0, 2.4, 0),
  }
  const goal = {
    azimuth: DEFAULT_AZIMUTH,
    elevation: DEFAULT_ELEVATION,
    zoom: 1.06,
    shift: 0,
    shiftY: 0,
    target: new THREE.Vector3(0, 2.4, 0),
  }
  const view = { width: 1, height: 1, aspect: 1.6, fit: FIT_HEIGHT }

  // How far this section has travelled through the viewport, and how fast it is
  // going. Read from `scrollY` and a cached offset — never from a bounding rect
  // inside the frame — so the loop never forces layout.
  const travel = { top: 0, height: 1, progress: 0, glide: 0, lastY: 0 }

  const measureTravel = () => {
    const rect = host.getBoundingClientRect()
    travel.top = rect.top + window.scrollY
    travel.height = Math.max(1, rect.height)
    travel.lastY = window.scrollY
  }

  const resize = () => {
    const rect = host.getBoundingClientRect()
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    view.width = width
    view.height = height
    view.aspect = width / height
    // On a narrow screen the plate has to fit across, not down.
    view.fit = Math.max(FIT_HEIGHT, FIT_WIDTH / view.aspect)
    renderer.setSize(width, height, false)
    measureTravel()
  }

  const placeCamera = () => {
    // The scroll is a second hand on the same camera: it never touches the
    // visitor's own drag, zoom or focus, it is just added on top of them.
    const lean = options.reducedMotion ? 0 : travel.progress
    const drag = options.reducedMotion ? 0 : travel.glide
    const elevation = cam.elevation + lean * 0.1
    const zoom = cam.zoom * (1 - lean * 0.06)
    const ce = Math.cos(elevation)
    const se = Math.sin(elevation)
    const viewHeight = view.fit / zoom
    const viewWidth = viewHeight * view.aspect
    camera.top = viewHeight / 2
    camera.bottom = -viewHeight / 2
    camera.left = -viewWidth / 2
    camera.right = viewWidth / 2
    camera.updateProjectionMatrix()

    const right = new THREE.Vector3(Math.cos(cam.azimuth), 0, -Math.sin(cam.azimuth))
    const forward = new THREE.Vector3(-Math.sin(cam.azimuth) * ce, -se, -Math.cos(cam.azimuth) * ce)
    const up = new THREE.Vector3().crossVectors(right, forward)
    const offset = right
      .multiplyScalar(viewWidth * (cam.shift + (lean - 0.5) * 0.045))
      .addScaledVector(up, viewHeight * (cam.shiftY + drag))
    camera.position.set(
      cam.target.x + DISTANCE * ce * Math.sin(cam.azimuth),
      cam.target.y + DISTANCE * se,
      cam.target.z + DISTANCE * ce * Math.cos(cam.azimuth),
    )
    camera.position.add(offset)
    camera.lookAt(cam.target.clone().add(offset))
  }

  resize()
  placeCamera()

  /* ——— picking ——————————————————————————————————————————————————————————— */

  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()
  const pointer = { x: 0, y: 0, clientX: 0, clientY: 0, inside: false }
  let hovered: string | null = null
  let hoverPoint: HoverPoint | null = null
  let selected: string | null = null
  let selectedDistrict: DistrictId | null = null
  let lastInteraction = typeof performance !== 'undefined' ? performance.now() : 0

  const setHovered = (id: string | null, at: HoverPoint | null) => {
    if (hovered === id) {
      // Follow the pointer, but do not re-render React for every mouse pixel.
      if (
        id &&
        at &&
        hoverPoint &&
        (Math.abs(at.x - hoverPoint.x) > 0.004 || Math.abs(at.y - hoverPoint.y) > 0.004)
      ) {
        hoverPoint = at
        options.onHover(id, at)
      }
      return
    }
    if (hovered) {
      const previous = records.get(hovered)
      if (previous) {
        previous.outline.visible = selected === hovered
        previous.pad.visible = selected === hovered
        if (selected === hovered) previous.outline.material = assets.outlineSelect
      }
    }
    hovered = id
    if (id) {
      const next = records.get(id)
      if (next) {
        next.outline.visible = true
        next.pad.visible = true
        next.outline.material = selected === id ? assets.outlineSelect : assets.outlineHover
      }
    }
    canvas.style.cursor = id ? 'pointer' : 'grab'
    hoverPoint = at
    options.onHover(id, at)
  }

  const pickAt = (clientX: number, clientY: number) => {
    const rect = host.getBoundingClientRect()
    pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(pointerNdc, camera)
    const hits = raycaster.intersectObjects(pickables, true)
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        if (node.userData.skillId) {
          return { kind: 'skill' as const, id: node.userData.skillId as string }
        }
        if (node.userData.districtId) {
          return { kind: 'district' as const, id: node.userData.districtId as DistrictId }
        }
        node = node.parent
      }
    }
    // Cars are not pickable through `pickables` — they are instanced and they
    // move — so they get their own pass, and the nearer of the two wins.
    const car = traffic.hitTest(raycaster)
    if (car) return { kind: 'car' as const, hit: car }
    return null
  }

  const pointerPosition = (event: PointerEvent): HoverPoint => {
    const rect = host.getBoundingClientRect()
    return {
      x: clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1),
      y: clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1),
    }
  }

  /* ——— selection ————————————————————————————————————————————————————————— */

  const applySelection = () => {
    for (const [id, record] of records) {
      const isSelected = id === selected
      if (isSelected) {
        record.outline.visible = true
        record.outline.material = assets.outlineSelect
        record.pad.visible = true
      } else {
        record.outline.visible = false
        record.outline.material = assets.outlineHover
        record.pad.visible = false
      }
    }
    for (const [id, ring] of districtRings) ring.visible = id === selectedDistrict
  }

  /** The dossier is a right-hand panel on wide screens, a bottom sheet on phones. */
  const sheetPanel = () => window.matchMedia('(max-width: 860px)').matches

  const focusSkill = (id: string) => {
    const record = records.get(id)
    if (!record) return
    selected = id
    selectedDistrict = record.districtId
    goal.target.set(record.data.x, PLOT_HEIGHT + Math.min(record.data.h * 0.5, 4.5), record.data.z)
    goal.zoom = 2.2
    goal.elevation = THREE.MathUtils.degToRad(31)
    const sheet = sheetPanel()
    goal.shift = !sheet && view.aspect > 1.05 ? 0.19 : 0
    goal.shiftY = sheet ? -0.3 : 0
    applySelection()
    lastInteraction = performance.now()
  }

  const focusDistrict = (id: DistrictId) => {
    const district = districts.find((d) => d.id === id)
    if (!district) return
    const rect = plotRect(district)
    selected = null
    selectedDistrict = id
    goal.target.set(rect.x, 1.6, rect.z)
    goal.zoom = 1.38
    goal.elevation = THREE.MathUtils.degToRad(34)
    const sheet = sheetPanel()
    goal.shift = !sheet && view.aspect > 1.05 ? 0.12 : 0
    goal.shiftY = sheet ? -0.22 : 0
    applySelection()
    lastInteraction = performance.now()
  }

  const clearFocus = () => {
    selected = null
    selectedDistrict = null
    goal.target.set(0, 2.4, 0)
    goal.zoom = 1.06
    goal.elevation = DEFAULT_ELEVATION
    goal.shift = 0
    goal.shiftY = 0
    applySelection()
  }

  const zoomBy = (factor: number) => {
    goal.zoom = clamp(goal.zoom * factor, MIN_ZOOM, MAX_ZOOM)
    lastInteraction = performance.now()
  }

  /* ——— input ————————————————————————————————————————————————————————————— */

  const abort = new AbortController()
  const signal = abort.signal
  const pointers = new Map<number, { x: number; y: number }>()
  let dragging = false
  let moved = 0
  let lastX = 0
  let lastY = 0
  let pinchDistance = 0
  let needsPick = false

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    canvas.setPointerCapture?.(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size === 1) {
      dragging = true
      moved = 0
      lastX = event.clientX
      lastY = event.clientY
      canvas.style.cursor = 'grabbing'
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y)
    }
    lastInteraction = performance.now()
  }

  const onPointerMove = (event: PointerEvent) => {
    const point = pointerPosition(event)
    pointer.x = point.x
    pointer.y = point.y
    pointer.clientX = event.clientX
    pointer.clientY = event.clientY
    pointer.inside = true
    lastInteraction = performance.now()
    if (!dragging) needsPick = true

    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinchDistance > 0 && distance > 0) {
        zoomBy(distance / pinchDistance)
        goal.zoom = clamp(goal.zoom, MIN_ZOOM, MAX_ZOOM)
      }
      pinchDistance = distance
      return
    }

    if (!dragging) return
    const dx = event.clientX - lastX
    const dy = event.clientY - lastY
    moved += Math.abs(dx) + Math.abs(dy)
    lastX = event.clientX
    lastY = event.clientY
    if (moved > 5 && hovered) setHovered(null, null)
    goal.azimuth -= dx * 0.006
    goal.elevation = clamp(goal.elevation + dy * 0.0045, MIN_ELEVATION, MAX_ELEVATION)
    lastInteraction = performance.now()
  }

  const endPointer = (event: PointerEvent, commit: boolean) => {
    pointers.delete(event.pointerId)
    if (pointers.size < 2) pinchDistance = 0
    if (pointers.size === 0) {
      canvas.style.cursor = hovered ? 'pointer' : 'grab'
      if (commit && dragging && moved < 7) {
        const hit = pickAt(event.clientX, event.clientY)
        if (hit?.kind === 'skill') {
          options.onSelect(hit.id)
        } else if (hit?.kind === 'district') {
          options.onDistrict(hit.id)
        } else {
          options.onSelect(null)
          options.onDistrict(null)
        }
      }
      dragging = false
    }
    needsPick = true
    lastInteraction = performance.now()
  }

  const onPointerUp = (event: PointerEvent) => endPointer(event, true)
  const onPointerCancel = (event: PointerEvent) => endPointer(event, false)

  const onPointerLeave = () => {
    pointer.inside = false
    setHovered(null, null)
    options.onVehicle(null)
  }

  const onWheel = (event: WheelEvent) => {
    const next = clamp(goal.zoom * Math.exp(-event.deltaY * 0.0011), MIN_ZOOM, MAX_ZOOM)
    // At either end of the zoom the page keeps scrolling, so the section is
    // never a wheel trap.
    if (Math.abs(next - goal.zoom) < 0.0001) return
    event.preventDefault()
    event.stopPropagation()
    goal.zoom = next
    lastInteraction = performance.now()
  }

  canvas.addEventListener('pointerdown', onPointerDown, { signal })
  canvas.addEventListener('pointermove', onPointerMove, { signal })
  canvas.addEventListener('pointerup', onPointerUp, { signal })
  canvas.addEventListener('pointercancel', onPointerCancel, { signal })
  canvas.addEventListener('pointerleave', onPointerLeave, { signal })
  canvas.addEventListener('wheel', onWheel, { signal, passive: false })
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal })

  /* ——— render loop ——————————————————————————————————————————————————————— */

  const resizeObserver = new ResizeObserver(() => {
    resize()
    placeCamera()
  })
  resizeObserver.observe(host)

  let inView = true
  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      inView = entries[0]?.isIntersecting ?? true
      if (inView) lastInteraction = performance.now()
    },
    { rootMargin: '160px' },
  )
  intersectionObserver.observe(host)

  let visible = document.visibilityState !== 'hidden'
  const onVisibility = () => {
    visible = document.visibilityState !== 'hidden'
    last = performance.now()
  }
  document.addEventListener('visibilitychange', onVisibility, { signal })

  let raf = 0
  let last = performance.now()
  let disposed = false

  const frame = (now: number) => {
    if (disposed) return
    raf = requestAnimationFrame(frame)
    const dt = Math.min(64, now - last)
    last = now
    if (!inView || !visible) return
    island.tick(now * 0.001, dt * 0.001, window.matchMedia('(prefers-reduced-motion: reduce)').matches)

    // Idle turntable, slow enough to read as a model on a platter.
    if (
      !options.reducedMotion &&
      !dragging &&
      !selected &&
      !selectedDistrict &&
      !pointer.inside &&
      now - lastInteraction > 7000
    ) {
      goal.azimuth += dt * 0.00022
    }

    if (!options.reducedMotion) {
      const y = window.scrollY
      // 0 as the top of the section reaches the fold, 1 as its bottom leaves.
      const span = travel.height + view.height
      const p = THREE.MathUtils.clamp((y + view.height - travel.top) / span, 0, 1)
      const ease = 1 - Math.exp(-dt * 0.004)
      travel.progress += (p - travel.progress) * ease
      // The plate is heavy: it lags the page by a hair while you scroll, and
      // settles when you stop. px/ms in, a fraction of the frame out.
      const speed = THREE.MathUtils.clamp(((y - travel.lastY) / Math.max(dt, 1)) * 0.012, -0.014, 0.014)
      travel.glide += (-speed - travel.glide) * (1 - Math.exp(-dt * 0.006))
      travel.lastY = y
    }

    const smooth = 1 - Math.exp(-dt * 0.0075)
    cam.azimuth += (goal.azimuth - cam.azimuth) * smooth
    cam.elevation += (goal.elevation - cam.elevation) * smooth
    cam.zoom += (goal.zoom - cam.zoom) * smooth
    cam.shift += (goal.shift - cam.shift) * smooth
    cam.shiftY += (goal.shiftY - cam.shiftY) * smooth
    cam.target.lerp(goal.target, smooth)

    if (needsPick && pointer.inside && !dragging) {
      needsPick = false
      const hit = pickAt(pointer.clientX, pointer.clientY)
      if (hit?.kind === 'skill') {
        setHovered(hit.id, { x: pointer.x, y: pointer.y })
      } else {
        setHovered(null, null)
      }
      if (hit?.kind === 'car') {
        options.onVehicle({
          role: carRoles[hit.hit.role].label,
          title: hit.hit.entry.title,
          detail: hit.hit.entry.detail,
          x: pointer.x,
          y: pointer.y,
        })
      } else {
        options.onVehicle(null)
      }
    }

    traffic.update(dt / 1000)
    placeCamera()
    renderer.render(scene, camera)
  }

  applySelection()
  raf = requestAnimationFrame(frame)

  return {
    focusSkill,
    focusDistrict,
    clearFocus,
    zoomBy,
    dispose: () => {
      disposed = true
      cancelAnimationFrame(raf)
      abort.abort()
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      traffic.dispose()
      for (const item of disposables) item.dispose()
      renderer.dispose()
      if (canvas.parentElement === host) host.removeChild(canvas)
    },
  }
}
