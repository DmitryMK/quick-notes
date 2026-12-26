import { getDeviceInfo, SCREEN_SHAPE_ROUND } from '@zos/device'
import { createKeyboard, event, getTextLayout, inputType, widget } from '@zos/ui'
import { scrollTo } from '@zos/page'
import { showToast } from '@zos/interaction'
import type { ThemeColors } from '../shared/types'

const info = getDeviceInfo()

export const SCREEN_WIDTH = info.width || 480
export const SCREEN_HEIGHT = info.height || 480
export const IS_ROUND =
  typeof SCREEN_SHAPE_ROUND === 'number'
    ? info.screenShape === SCREEN_SHAPE_ROUND
    : info.screenShape === 1

const BASE = Math.min(SCREEN_WIDTH, SCREEN_HEIGHT)

export const SIDE_PAD = Math.round(SCREEN_WIDTH * (IS_ROUND ? 0.085 : 0.025))
export const CONTENT_WIDTH = SCREEN_WIDTH - SIDE_PAD * 2
export const TOP_PAD = Math.round(SCREEN_HEIGHT * (IS_ROUND ? 0.07 : 0.025))
export const BOTTOM_PAD = Math.round(SCREEN_HEIGHT * (IS_ROUND ? 0.11 : 0.03))

export const GAP = Math.round(SCREEN_HEIGHT * 0.024)
export const HALF_WIDTH = Math.floor((CONTENT_WIDTH - GAP) / 2)
export const THIRD_WIDTH = Math.floor((CONTENT_WIDTH - GAP * 2) / 3)
export const FOURTH_WIDTH = Math.floor((CONTENT_WIDTH - GAP * 3) / 4)

export const DARK_COLORS: ThemeColors = {
  bg: 0x000000,
  surface: 0x161b26,
  surfacePress: 0x242c3d,
  cardAlt: 0x111620,
  wheelHighlight: 0x1e293b,
  notePrimary: 0x0d9488,
  notePress: 0x0f766e,
  noteAccent: 0x5eead4,
  remPrimary: 0xd97706,
  remPress: 0xb45309,
  remAccent: 0xfcd34d,
  success: 0x22c55e,
  successPress: 0x16a34a,
  danger: 0xdc2626,
  dangerPress: 0xb91c1c,
  text: 0xffffff,
  onPrimary: 0xffffff,
  muted: 0x9aa0a6,
  warn: 0xfdd663,
  error: 0xf87171,
  border: 0x2d3748,
}

export const LIGHT_COLORS: ThemeColors = {
  bg: 0xf1f5f9,
  surface: 0xffffff,
  surfacePress: 0xe2e8f0,
  cardAlt: 0xe2e8f0,
  wheelHighlight: 0xdbeafe,
  notePrimary: 0x0d9488,
  notePress: 0x0f766e,
  noteAccent: 0x0f766e,
  remPrimary: 0xd97706,
  remPress: 0xb45309,
  remAccent: 0xb45309,
  success: 0x16a34a,
  successPress: 0x15803d,
  danger: 0xdc2626,
  dangerPress: 0xb91c1c,
  text: 0x0f172a,
  onPrimary: 0xffffff,
  muted: 0x475569,
  warn: 0xb45309,
  error: 0xb91c1c,
  border: 0xcbd5e1,
}

export const COLORS = DARK_COLORS

export function getThemeColors(theme?: string): ThemeColors {
  return theme === 'light' ? LIGHT_COLORS : DARK_COLORS
}

export function createBgWidget(
  addWidget: (type: number, props: Record<string, unknown>) => unknown,
  colors: ThemeColors,
  totalHeight = SCREEN_HEIGHT
): unknown {
  return addWidget(widget.FILL_RECT, {
    x: 0,
    y: 0,
    w: SCREEN_WIDTH,
    h: Math.max(SCREEN_HEIGHT, totalHeight),
    color: colors.bg,
  })
}

export const FONT = {
  title: Math.round(BASE * 0.088),
  schedule: Math.round(BASE * 0.09),
  alertTitle: Math.round(BASE * 0.082),
  button: Math.round(BASE * 0.072),
  body: Math.round(BASE * 0.07),
  cardTitle: Math.round(BASE * 0.066),
  chip: Math.round(BASE * 0.06),
  status: Math.round(BASE * 0.052),
  meta: Math.round(BASE * 0.048),
}

export const SIZES = {
  buttonH: Math.round(SCREEN_HEIGHT * 0.16),
  chipH: Math.round(SCREEN_HEIGHT * 0.14),
  tabH: Math.round(SCREEN_HEIGHT * 0.13),
  smallBtnH: Math.round(SCREEN_HEIGHT * 0.13),
  radius: Math.round(SCREEN_HEIGHT * 0.08),
  chipRadius: Math.round(SCREEN_HEIGHT * 0.07),
  cardRadius: Math.round(BASE * 0.048),
  barW: Math.max(7, Math.round(BASE * 0.018)),
  cardPadX: Math.round(BASE * 0.042),
  cardPadY: Math.round(BASE * 0.034),
}

export function measureTextHeight(
  text: string,
  fontSize: number,
  width: number,
  minHeight = 0
): number {
  const safeText = String(text || ' ')
  if (typeof getTextLayout === 'function') {
    try {
      const layout = getTextLayout(safeText, {
        text_size: fontSize,
        text_width: width,
        wrapped: 1,
      })
      if (layout && layout.height) {
        return Math.max(layout.height + 8, minHeight, Math.ceil(fontSize * 1.4))
      }
    } catch (_) {}
  }

  const charsPerLine = Math.max(10, Math.floor(width / (fontSize * 0.58)))
  const lines = safeText.split('\n').reduce((sum, line) => {
    return sum + Math.max(1, Math.ceil(line.length / charsPerLine))
  }, 0)
  return Math.max(lines * Math.ceil(fontSize * 1.42) + 8, minHeight, Math.ceil(fontSize * 1.4))
}

export function truncateText(text: string, maxLen = 64): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trim()}…`
}

export function hasSystemKeyboard(): boolean {
  return typeof createKeyboard === 'function' && typeof inputType !== 'undefined'
}

/**
 * Drag-safe tap listener for card widgets so vertical scrolling does not
 * accidentally trigger taps.
 */
export function bindTap(
  widgetObj: { addEventListener?: (ev: number, cb: (infoObj?: { x?: number; y?: number }) => void) => void } | null | undefined,
  onTap: () => void,
  maxMovePx = 12
): void {
  if (!widgetObj || typeof widgetObj.addEventListener !== 'function') return
  let downX = 0
  let downY = 0
  let active = false
  let dragged = false

  widgetObj.addEventListener(event.CLICK_DOWN, (infoObj) => {
    active = true
    dragged = false
    downX = infoObj && typeof infoObj.x === 'number' ? infoObj.x : 0
    downY = infoObj && typeof infoObj.y === 'number' ? infoObj.y : 0
  })

  widgetObj.addEventListener(event.MOVE, (infoObj) => {
    if (!active) return
    const x = infoObj && typeof infoObj.x === 'number' ? infoObj.x : downX
    const y = infoObj && typeof infoObj.y === 'number' ? infoObj.y : downY
    if (Math.abs(x - downX) > maxMovePx || Math.abs(y - downY) > maxMovePx) {
      dragged = true
    }
  })

  widgetObj.addEventListener(event.CLICK_UP, () => {
    if (active && !dragged && typeof onTap === 'function') {
      onTap()
    }
    active = false
    dragged = false
  })
}

export function toast(message: string): void {
  try {
    showToast({ content: String(message || '') })
  } catch (_) {}
}

export function parseRouteParams(raw: unknown): Record<string, any> {
  if (!raw) return {}
  if (typeof raw === 'object') return raw as Record<string, any>
  const str = String(raw).trim()
  if (!str) return {}
  try {
    return JSON.parse(str) as Record<string, any>
  } catch (_) {
    return { raw: str }
  }
}

export function resetPageScroll(): void {
  if (typeof scrollTo === 'function') {
    try {
      scrollTo({ y: 0 })
    } catch (_) {}
  }
}

export function getNotesViewMode(): 'notes' | 'bin' {
  try {
    const app = typeof getApp === 'function' ? (getApp() as any) : null
    const gd = app && app._options && app._options.globalData
    return gd && gd.notesViewMode === 'bin' ? 'bin' : 'notes'
  } catch (_) {
    return 'notes'
  }
}

export function setNotesViewMode(mode: 'notes' | 'bin'): void {
  try {
    const app = typeof getApp === 'function' ? (getApp() as any) : null
    if (app && app._options && app._options.globalData) {
      app._options.globalData.notesViewMode = mode === 'bin' ? 'bin' : 'notes'
    }
  } catch (_) {}
}
