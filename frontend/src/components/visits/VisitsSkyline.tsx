import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { Box, Grid2x2 } from 'lucide-react'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { AnimatedCounter } from '@/components/ui/AnimatedCounter'
import { CursorTooltip, type CursorCoords } from '@/components/ui/CursorTooltip'
import { prefersReducedMotion } from '@/utils/motion'
import {
  barHeight,
  buildGrid,
  camera,
  clamp01,
  computeStats,
  dayMs,
  easeInOutCubic,
  ELEV_3D,
  ELEV_RANGE,
  hexToRgb,
  lerp,
  mixRGB,
  monthLabels,
  pointInQuad,
  project,
  resolvePaletteHexes,
  rgbCss,
  riseAt,
  smoothstep,
  YAW_3D,
  YAW_RANGE,
  type Cam,
  type PaletteInput,
  type RGB,
  type VisitCell,
  type VisitDay,
} from '@/components/visits/visitsSkylineMath'

interface VisitsSkylineProps {
  data: VisitDay[]
  endDate?: string
  palette?: PaletteInput
  unit?: string
  unitPlural?: string
  loading?: boolean
  className?: string
}

interface ProjectedCellPoly {
  cell: VisitCell
  polys: [number, number][][]
}

const MONTH_DAY_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

const FULL_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

function formatDateSpan(startIso: string | null, endIso: string | null): string {
  if (!startIso || !endIso) return '—'
  const start = new Date(dayMs(startIso))
  const end = new Date(dayMs(endIso))
  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${MONTH_DAY_FMT.format(start)} — ${MONTH_DAY_FMT.format(end)}`
  }
  return `${FULL_DATE_FMT.format(start)} — ${FULL_DATE_FMT.format(end)}`
}

function formatSingleDate(iso: string | null): string {
  if (!iso) return '—'
  return MONTH_DAY_FMT.format(new Date(dayMs(iso)))
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawPolygonPath(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  if (!pts.length) return
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i][0], pts[i][1])
  }
  ctx.closePath()
}

export function VisitsSkyline({
  data,
  endDate,
  palette = 'crimson',
  unit = 'visit',
  unitPlural = 'visits',
  loading = false,
  className = '',
}: VisitsSkylineProps) {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const modeKey: 'light' | 'dark' = isLight ? 'light' : 'dark'

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d')
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null)
  const [isolatedLevel, setIsolatedLevel] = useState<number | null>(null)
  const [pinnedLevel, setPinnedLevel] = useState<number | null>(null)
  const [cursor, setCursor] = useState<CursorCoords | null>(null)
  const [fallbackTodayMs] = useState<number>(() => {
    const now = new Date()
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  })

  const endMs = useMemo(
    () => (endDate ? dayMs(endDate) : fallbackTodayMs),
    [endDate, fallbackTodayMs],
  )
  const grid = useMemo(() => buildGrid(data, endMs, 0), [data, endMs])
  const stats = useMemo(() => computeStats(grid.cells), [grid.cells])
  const months = useMemo(() => monthLabels(grid.cells, grid.weeks), [grid.cells, grid.weeks])

  const paletteHexes = useMemo(() => resolvePaletteHexes(palette, modeKey), [palette, modeKey])
  const emptyColorHex = isLight ? '#e5e7eb' : '#18181b'
  const legendSwatches = useMemo(
    () => [emptyColorHex, ...paletteHexes],
    [emptyColorHex, paletteHexes],
  )
  const levelRgbs = useMemo<RGB[]>(
    () => legendSwatches.map(hexToRgb),
    [legendSwatches],
  )

  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hitPolysRef = useRef<ProjectedCellPoly[]>([])
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 920, height: 220 })

  // Mutable animation state inside refs so idle CPU sits at 0%
  const animStateRef = useRef({
    morph: viewMode === '3d' ? 1 : 0,
    targetMorph: viewMode === '3d' ? 1 : 0,
    rise: 1,
    dYaw: 0,
    dElev: 0,
    targetDYaw: 0,
    targetDElev: 0,
  })
  const interactionRef = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    startDYaw: 0,
    startDElev: 0,
  })

  const effectiveIsolated = pinnedLevel !== null ? pinnedLevel : isolatedLevel
  const activeIdx = selectedIdx !== null ? selectedIdx : hoveredIdx
  const activeCell =
    activeIdx !== null && activeIdx >= 0 && activeIdx < grid.cells.length
      ? grid.cells[activeIdx]
      : null

  const stateSnapshotRef = useRef({
    grid,
    months,
    levelRgbs,
    isLight,
    hoveredIdx,
    selectedIdx,
    isolatedLevel: effectiveIsolated,
  })

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { width: cssW, height: cssH } = canvasSizeRef.current
    if (cssW <= 0 || cssH <= 0) return

    const dpr = Math.min(2, window.devicePixelRatio || 1)
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr)
      canvas.height = Math.round(cssH * dpr)
    }

    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, cssW, cssH)

    const {
      grid: curGrid,
      months: curMonths,
      levelRgbs: rgbs,
      isLight: lightMode,
      hoveredIdx: hov,
      selectedIdx: sel,
      isolatedLevel: isoLvl,
    } = stateSnapshotRef.current

    const weeks = Math.max(1, curGrid.weeks)
    const { morph, rise, dYaw, dElev } = animStateRef.current
    const e = easeInOutCubic(morph)
    const cam: Cam = camera(e, dYaw, dElev)

    // Compute clean 2D scale & center
    const padLeft2D = 34
    const padRight2D = 12
    const padTop2D = 26
    const padBottom2D = 14
    const scale2D = Math.min(
      (cssW - padLeft2D - padRight2D) / Math.max(1, weeks),
      (cssH - padTop2D - padBottom2D) / 7,
    )
    const originX2D = padLeft2D + (cssW - padLeft2D - padRight2D) / 2
    const originY2D = padTop2D + (cssH - padTop2D - padBottom2D) / 2

    // Compute canonical 3D scale & center using fixed YAW_3D/ELEV_3D bounds so orbit never zooms
    const baseCam3D = camera(1, 0, 0)
    const halfW = weeks / 2
    const halfD = 3.5
    const maxPeakZ = 7.8
    const sampleCorners: [number, number, number][] = [
      [-halfW, -halfD, 0],
      [halfW, -halfD, 0],
      [-halfW, halfD, 0],
      [halfW, halfD, 0],
      [-halfW, -halfD, maxPeakZ],
      [halfW, -halfD, maxPeakZ],
      [-halfW, halfD, maxPeakZ],
      [halfW, halfD, maxPeakZ],
    ]
    let minPX = Infinity
    let maxPX = -Infinity
    let minPY = Infinity
    let maxPY = -Infinity
    for (const [cx, cy, cz] of sampleCorners) {
      const [px, py] = project(baseCam3D, cx, cy, cz)
      minPX = Math.min(minPX, px)
      maxPX = Math.max(maxPX, px)
      minPY = Math.min(minPY, py)
      maxPY = Math.max(maxPY, py)
    }
    const spanPX = Math.max(1, maxPX - minPX)
    const spanPY = Math.max(1, maxPY - minPY)
    const padX3D = 28
    const padY3D = 24
    const scale3D = Math.min((cssW - padX3D * 2) / spanPX, (cssH - padY3D * 2) / spanPY)
    const midPX = (minPX + maxPX) / 2
    const midPY = (minPY + maxPY) / 2
    const originX3D = cssW / 2 - midPX * scale3D
    const originY3D = cssH / 2 - midPY * scale3D

    const scale = lerp(scale2D, scale3D, e)
    const originX = lerp(originX2D, originX3D, e)
    const originY = lerp(originY2D, originY3D, e)

    const toScreen = (wx: number, wy: number, wz: number): [number, number] => {
      const [px, py] = project(cam, wx, wy, wz)
      return [originX + px * scale, originY + py * scale]
    }

    const halfCell = 0.39
    const orderedCells = curGrid.cells.map((cell, idx) => {
      const cx = cell.week - (weeks - 1) / 2
      const cy = cell.day - 3
      const depth = cx * cam.sn + cy * cam.cs
      return { cell, idx, cx, cy, depth }
    })

    if (e > 0.01) {
      orderedCells.sort((a, b) => a.depth - b.depth)
    }

    const axisAlpha2D = 1 - smoothstep(0.05, 0.38, e)
    const labelColor = lightMode ? 'rgba(63, 63, 70, 0.85)' : 'rgba(163, 163, 163, 0.82)'
    ctx.font = '500 10.5px Inter, system-ui, sans-serif'

    // 2D Weekday labels (Mon, Wed, Fri)
    if (axisAlpha2D > 0.02) {
      ctx.save()
      ctx.globalAlpha = axisAlpha2D
      ctx.fillStyle = labelColor
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      const weekdayLabels: [number, string][] = [
        [1, 'Mon'],
        [3, 'Wed'],
        [5, 'Fri'],
      ]
      for (const [dIdx, txt] of weekdayLabels) {
        const [, sy] = toScreen(-(weeks - 1) / 2 - 0.8, dIdx - 3, 0)
        const sx = padLeft2D - 8
        ctx.fillText(txt, sx, sy)
      }
      ctx.restore()
    }

    // 2D / 3D Month labels
    ctx.save()
    ctx.fillStyle = labelColor
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const m of curMonths) {
      const mCx = m.week - (weeks - 1) / 2
      if (axisAlpha2D > 0.02) {
        const [sx2d, sy2d] = toScreen(mCx, -3.5, 0)
        ctx.globalAlpha = axisAlpha2D
        ctx.fillText(m.label, sx2d + halfCell * scale, sy2d - 11)
      }
      const alpha3D = smoothstep(0.45, 0.9, e)
      if (alpha3D > 0.02) {
        const [sx3d, sy3d] = toScreen(mCx, 4.1, 0)
        ctx.globalAlpha = alpha3D
        ctx.fillText(m.label, sx3d, sy3d + 10)
      }
    }
    ctx.restore()

    const projectedHits: ProjectedCellPoly[] = []
    const darkTintTarget: RGB = lightMode ? [120, 120, 130] : [8, 8, 11]

    for (const item of orderedCells) {
      const { cell, idx, cx, cy } = item
      const isFocused = hov === idx || sel === idx
      const isDimmed = isoLvl !== null && cell.level !== isoLvl
      const baseRgb = rgbs[cell.level] ?? rgbs[0]
      const alpha = isDimmed ? 0.18 : 1

      if (e <= 0.02) {
        // Pure crisp rounded 2D tile
        const [x0, y0] = toScreen(cx - halfCell, cy - halfCell, 0)
        const [x1, y1] = toScreen(cx + halfCell, cy + halfCell, 0)
        const tileX = Math.min(x0, x1)
        const tileY = Math.min(y0, y1)
        const tileW = Math.max(2, Math.abs(x1 - x0))
        const tileH = Math.max(2, Math.abs(y1 - y0))
        const radius = Math.min(3.5, tileW * 0.24)

        ctx.save()
        ctx.globalAlpha = alpha
        drawRoundedRectPath(ctx, tileX, tileY, tileW, tileH, radius)
        ctx.fillStyle = rgbCss(baseRgb)
        ctx.fill()

        if (isFocused) {
          ctx.lineWidth = 1.75
          ctx.strokeStyle = lightMode ? '#111113' : '#ffffff'
          ctx.stroke()
        } else {
          ctx.lineWidth = 0.75
          ctx.strokeStyle = lightMode ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)'
          ctx.stroke()
        }
        ctx.restore()

        projectedHits.push({
          cell,
          polys: [
            [
              [tileX, tileY],
              [tileX + tileW, tileY],
              [tileX + tileW, tileY + tileH],
              [tileX, tileY + tileH],
            ],
          ],
        })
        continue
      }

      // 3D Isometric prism (or smooth morph mid-transition)
      const hRaw = barHeight(cell.count, Math.max(1, curGrid.max), 1)
      const waveMult = e < 0.05 ? 0 : riseAt(rise, cell.week, weeks, cell.day)
      const zH = Math.max(0.08, hRaw * waveMult * e)

      const xL = cx - halfCell
      const xR = cx + halfCell
      const yB = cy - halfCell
      const yF = cy + halfCell

      // 4 top corners & 3 visible bottom corners
      const tBL = toScreen(xL, yB, zH)
      const tBR = toScreen(xR, yB, zH)
      const tFR = toScreen(xR, yF, zH)
      const tFL = toScreen(xL, yF, zH)

      const bBR = toScreen(xR, yB, 0)
      const bFR = toScreen(xR, yF, 0)
      const bFL = toScreen(xL, yF, 0)

      const topPoly: [number, number][] = [tBL, tBR, tFR, tFL]
      const leftPoly: [number, number][] = [tFL, tFR, bFR, bFL] // +y face (viewer left)
      const rightPoly: [number, number][] = [tBR, tFR, bFR, bBR] // +x face (viewer right)

      const topColor = isFocused
        ? mixRGB(baseRgb, lightMode ? [0, 0, 0] : [255, 255, 255], 0.16)
        : baseRgb
      const leftColor = mixRGB(baseRgb, darkTintTarget, cell.count > 0 ? 0.28 : 0.36)
      const rightColor = mixRGB(baseRgb, darkTintTarget, cell.count > 0 ? 0.46 : 0.54)

      ctx.save()
      ctx.globalAlpha = alpha

      // Draw left (+y) face
      drawPolygonPath(ctx, leftPoly)
      ctx.fillStyle = rgbCss(leftColor)
      ctx.fill()

      // Draw right (+x) face
      drawPolygonPath(ctx, rightPoly)
      ctx.fillStyle = rgbCss(rightColor)
      ctx.fill()

      // Draw top face
      drawPolygonPath(ctx, topPoly)
      ctx.fillStyle = rgbCss(topColor)
      ctx.fill()

      if (isFocused) {
        ctx.lineWidth = 1.6
        ctx.strokeStyle = lightMode ? '#111113' : '#ffffff'
        ctx.stroke()
      } else {
        ctx.lineWidth = 0.5
        ctx.strokeStyle = lightMode ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)'
        ctx.stroke()
      }

      ctx.restore()

      projectedHits.push({
        cell,
        polys: [topPoly, leftPoly, rightPoly],
      })
    }

    hitPolysRef.current = projectedHits
    ctx.restore()
  }, [])

  // Resize observer keeps canvas crisp without polling
  useEffect(() => {
    const el = frameRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const sync = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        canvasSizeRef.current = { width: rect.width, height: rect.height }
        drawScene()
      }
    }
    sync()
    const obs = new ResizeObserver(sync)
    obs.observe(el)
    return () => obs.disconnect()
  }, [drawScene, viewMode])

  // Sync latest snapshot & redraw when data/theme/selection/isolation changes
  useEffect(() => {
    stateSnapshotRef.current = {
      grid,
      months,
      levelRgbs,
      isLight,
      hoveredIdx,
      selectedIdx,
      isolatedLevel: effectiveIsolated,
    }
    drawScene()
  }, [drawScene, grid, months, levelRgbs, isLight, hoveredIdx, selectedIdx, effectiveIsolated])

  // Drive morph/wave/orbit spring only while transitioning (stops at 0% idle CPU)
  useEffect(() => {
    const targetMorph = viewMode === '3d' ? 1 : 0
    animStateRef.current.targetMorph = targetMorph

    if (prefersReducedMotion()) {
      animStateRef.current.morph = targetMorph
      animStateRef.current.rise = 1
      animStateRef.current.dYaw = animStateRef.current.targetDYaw
      animStateRef.current.dElev = animStateRef.current.targetDElev
      drawScene()
      return
    }

    if (targetMorph === 1 && animStateRef.current.morph < 0.05) {
      animStateRef.current.rise = 0
    }

    let rafId = 0
    let lastTs = performance.now()

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      const st = animStateRef.current

      let active = false
      const morphDiff = st.targetMorph - st.morph
      if (Math.abs(morphDiff) > 0.002) {
        st.morph = clamp01(st.morph + Math.sign(morphDiff) * Math.min(Math.abs(morphDiff), dt * 2.1))
        active = true
      } else {
        st.morph = st.targetMorph
      }

      if (st.targetMorph === 1 && st.rise < 1) {
        st.rise = Math.min(1, st.rise + dt * 1.4)
        active = true
      } else if (st.targetMorph === 0) {
        st.rise = 1
      }

      const yawDiff = st.targetDYaw - st.dYaw
      if (Math.abs(yawDiff) > 0.001) {
        st.dYaw += yawDiff * Math.min(1, dt * 12)
        active = true
      } else {
        st.dYaw = st.targetDYaw
      }

      const elevDiff = st.targetDElev - st.dElev
      if (Math.abs(elevDiff) > 0.001) {
        st.dElev += elevDiff * Math.min(1, dt * 12)
        active = true
      } else {
        st.dElev = st.targetDElev
      }

      drawScene()
      if (active) {
        rafId = window.requestAnimationFrame(step)
      }
    }

    rafId = window.requestAnimationFrame(step)
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [viewMode, drawScene])

  const animateOrbitTo = (targetYaw: number, targetElev: number) => {
    animStateRef.current.targetDYaw = targetYaw
    animStateRef.current.targetDElev = targetElev
    if (prefersReducedMotion()) {
      animStateRef.current.dYaw = targetYaw
      animStateRef.current.dElev = targetElev
      drawScene()
      return
    }
    const tick = () => {
      const st = animStateRef.current
      const dy = st.targetDYaw - st.dYaw
      const de = st.targetDElev - st.dElev
      st.dYaw += dy * 0.25
      st.dElev += de * 0.25
      drawScene()
      if (Math.abs(dy) > 0.002 || Math.abs(de) > 0.002) {
        window.requestAnimationFrame(tick)
      } else {
        st.dYaw = st.targetDYaw
        st.dElev = st.targetDElev
        drawScene()
      }
    }
    window.requestAnimationFrame(tick)
  }

  const pickCellAt = (relX: number, relY: number): VisitCell | null => {
    const hits = hitPolysRef.current
    // Search front-to-back (reverse painter's order)
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const item = hits[i]
      if (item.polys.some((poly) => pointInQuad(relX, relY, poly))) {
        return item.cell
      }
    }
    return null
  }

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (viewMode !== '3d') return
    interactionRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startDYaw: animStateRef.current.dYaw,
      startDElev: animStateRef.current.dElev,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const relX = e.clientX - rect.left
    const relY = e.clientY - rect.top

    if (interactionRef.current.dragging && viewMode === '3d') {
      const dx = e.clientX - interactionRef.current.startX
      const dy = e.clientY - interactionRef.current.startY
      if (Math.hypot(dx, dy) > 4) interactionRef.current.moved = true

      const nextYaw = Math.min(
        YAW_RANGE[1] - YAW_3D,
        Math.max(YAW_RANGE[0] - YAW_3D, interactionRef.current.startDYaw - dx * 0.0055),
      )
      const nextElev = Math.min(
        ELEV_RANGE[1] - ELEV_3D,
        Math.max(ELEV_RANGE[0] - ELEV_3D, interactionRef.current.startDElev + dy * 0.0045),
      )
      animStateRef.current.dYaw = nextYaw
      animStateRef.current.dElev = nextElev
      animStateRef.current.targetDYaw = nextYaw
      animStateRef.current.targetDElev = nextElev
      drawScene()
      return
    }

    const hit = pickCellAt(relX, relY)
    if (hit) {
      const cellIndex = hit.week * 7 + hit.day
      setHoveredIdx(cellIndex)
      setSelectedIdx(null)
      setCursor({
        x: relX,
        y: relY,
        containerWidth: rect.width,
        containerHeight: rect.height,
      })
    } else {
      setHoveredIdx(null)
      setCursor(null)
    }
  }

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (interactionRef.current.dragging) {
      interactionRef.current.dragging = false
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    }
  }

  const handleDoubleClick = () => {
    if (viewMode === '3d') {
      animateOrbitTo(0, 0)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const totalCells = grid.cells.length
    if (!totalCells) return
    const cur = activeIdx ?? totalCells - 1
    let next: number | null = null

    if (e.key === 'ArrowRight') next = Math.min(totalCells - 1, cur + 7)
    else if (e.key === 'ArrowLeft') next = Math.max(0, cur - 7)
    else if (e.key === 'ArrowDown') next = Math.min(totalCells - 1, cur + 1)
    else if (e.key === 'ArrowUp') next = Math.max(0, cur - 1)
    else if (e.key === 'Escape') {
      setSelectedIdx(null)
      setHoveredIdx(null)
      setCursor(null)
      return
    } else {
      return
    }

    e.preventDefault()
    setSelectedIdx(next)
    setHoveredIdx(next)
    const hit = hitPolysRef.current.find(
      (h) => h.cell.week * 7 + h.cell.day === next,
    )
    if (hit && hit.polys[0]?.[0]) {
      const [px, py] = hit.polys[0][0]
      setCursor({
        x: px,
        y: py,
        containerWidth: canvasSizeRef.current.width,
        containerHeight: canvasSizeRef.current.height,
      })
    }
  }

  const yearSpanLabel = formatDateSpan(stats.first, stats.last)
  const busiestDateLabel = formatSingleDate(stats.busiest.date)
  const longestSpanLabel = formatDateSpan(stats.longest.start, stats.longest.end)
  const currentSpanLabel = formatDateSpan(stats.current.start, stats.current.end)

  const statItems = [
    {
      id: 'total',
      label: '1 year total',
      value: stats.total,
      suffix: stats.total === 1 ? unit : unitPlural,
      sub: yearSpanLabel,
    },
    {
      id: 'busiest',
      label: 'Busiest day',
      value: stats.busiest.count,
      suffix: stats.busiest.count === 1 ? unit : unitPlural,
      sub: busiestDateLabel,
    },
    {
      id: 'longest',
      label: 'Longest streak',
      value: stats.longest.days,
      suffix: stats.longest.days === 1 ? 'day' : 'days',
      sub: longestSpanLabel,
    },
    {
      id: 'current',
      label: 'Current streak',
      value: stats.current.days,
      suffix: stats.current.days === 1 ? 'day' : 'days',
      sub: currentSpanLabel,
    },
  ]

  const primaryHighlightText =
    palette === 'crimson' || typeof palette === 'string'
      ? isLight
        ? 'text-[#b91c1c]'
        : 'text-red-400'
      : 'text-emerald-400'

  return (
    <section
      aria-label="Annual gym attendance skyline"
      className={`rounded-2xl border border-white/[0.08] bg-transparent p-5 space-y-4 ${className}`}
    >
      {/* Top Bar: Total Visits + 2D / 3D Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-body text-sm sm:text-base font-semibold text-white tabular-nums">
            {loading ? (
              'Loading annual gym visits…'
            ) : (
              <>
                <span className="font-bold">
                  <AnimatedCounter value={stats.total} />
                </span>{' '}
                {stats.total === 1 ? unit : unitPlural} in the last year
              </>
            )}
          </h2>
        </div>

        <div
          role="group"
          aria-label="Skyline view mode"
          className="inline-flex items-center p-1 rounded-xl border border-white/[0.08] bg-transparent"
        >
          <button
            type="button"
            aria-pressed={viewMode === '2d'}
            aria-label="2D Flat Heat Map"
            onClick={() => setViewMode('2d')}
            className={`px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === '2d'
                ? 'bg-black text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Grid2x2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">2D</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === '3d'}
            aria-label="3D Isometric Skyline"
            onClick={() => setViewMode('3d')}
            className={`px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === '3d'
                ? 'bg-black text-white dark:bg-white dark:text-zinc-950 shadow-xs'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Box className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">3D</span>
          </button>
        </div>
      </div>

      {/* Inner Framed Scene Card */}
      <div
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="rounded-xl border border-white/[0.08] bg-transparent p-4 space-y-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-red"
      >
        <div
          ref={frameRef}
          className={`relative w-full transition-[height] duration-300 ${
            viewMode === '3d' ? 'h-[300px] sm:h-[360px]' : 'h-[190px] sm:h-[220px]'
          }`}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            onMouseLeave={() => {
              setHoveredIdx(null)
              setCursor(null)
            }}
            className={`w-full h-full block touch-none ${
              viewMode === '3d' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
          />

          <CursorTooltip
            visible={activeCell !== null && cursor !== null}
            coords={cursor}
            className="min-w-[164px]"
          >
            {activeCell && (
              <div className="space-y-0.5 font-body text-xs tabular-nums">
                <p className="font-semibold text-white">
                  {activeCell.count === 0
                    ? `No ${unitPlural}`
                    : `${activeCell.count} ${activeCell.count === 1 ? unit : unitPlural}`}
                </p>
                <p className="text-[11px] text-neutral-400">
                  {FULL_DATE_FMT.format(new Date(dayMs(activeCell.date)))}
                </p>
              </div>
            )}
          </CursorTooltip>

          {/* 3D Isometric Corner Stat Overlays on sm:+ screens */}
          {viewMode === '3d' && (
            <>
              <div className="pointer-events-none hidden sm:flex flex-col items-end gap-4 absolute top-1 right-1 text-right">
                {statItems.slice(0, 2).map((stat) => (
                  <div key={stat.id}>
                    <p className="text-[11px] text-neutral-400">{stat.label}</p>
                    <p className="text-xl sm:text-2xl font-bold leading-tight tabular-nums">
                      <span className={primaryHighlightText}>
                        <AnimatedCounter value={stat.value} />
                      </span>{' '}
                      <span className="text-xs font-medium text-white">{stat.suffix}</span>
                    </p>
                    <p className="text-[11px] text-neutral-400 tabular-nums">{stat.sub}</p>
                  </div>
                ))}
              </div>

              <div className="pointer-events-none hidden sm:flex flex-col items-start gap-4 absolute bottom-1 left-1 text-left">
                {statItems.slice(2, 4).map((stat) => (
                  <div key={stat.id}>
                    <p className="text-[11px] text-neutral-400">{stat.label}</p>
                    <p className="text-xl sm:text-2xl font-bold leading-tight tabular-nums">
                      <span className={primaryHighlightText}>
                        <AnimatedCounter value={stat.value} />
                      </span>{' '}
                      <span className="text-xs font-medium text-white">{stat.suffix}</span>
                    </p>
                    <p className="text-[11px] text-neutral-400 tabular-nums">{stat.sub}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 2D Stat Row (or mobile fallback in 3D mode) */}
        <div
          className={`grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-white/[0.08] ${
            viewMode === '3d' ? 'sm:hidden' : ''
          }`}
        >
          {statItems.map((stat) => (
            <div key={stat.id} className="space-y-0.5 min-w-0">
              <p className="text-[11px] text-neutral-400">{stat.label}</p>
              <p className="text-lg sm:text-xl font-bold leading-tight tabular-nums truncate">
                <span className={primaryHighlightText}>
                  <AnimatedCounter value={stat.value} />
                </span>{' '}
                <span className="text-xs font-medium text-white">{stat.suffix}</span>
              </p>
              <p className="text-[11px] text-neutral-400 tabular-nums truncate">{stat.sub}</p>
            </div>
          ))}
        </div>

        {/* Footer Hints + Interactive Level Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08] text-[11px] text-neutral-400">
          <span>
            {viewMode === '3d'
              ? 'Drag to orbit · double-click to reset'
              : 'Hover a day for details · arrow keys to explore'}
          </span>

          <div className="inline-flex items-center gap-1.5 select-none">
            <span className="mr-0.5">Less</span>
            {legendSwatches.map((hex, lvl) => {
              const isSelected = pinnedLevel === lvl
              const isDim = effectiveIsolated !== null && effectiveIsolated !== lvl
              return (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={lvl === 0 ? 'Isolate zero-visit days' : `Isolate visit intensity level ${lvl}`}
                  onMouseEnter={() => setIsolatedLevel(lvl)}
                  onMouseLeave={() => setIsolatedLevel(null)}
                  onClick={() => setPinnedLevel((prev) => (prev === lvl ? null : lvl))}
                  style={{ backgroundColor: hex }}
                  className={`w-3.5 h-3.5 rounded-[3px] transition-all cursor-pointer ${
                    isSelected
                      ? 'ring-2 ring-zinc-900 dark:ring-white scale-110'
                      : isDim
                        ? 'opacity-30'
                        : 'hover:scale-110'
                  }`}
                />
              )
            })}
            <span className="ml-0.5">More</span>
          </div>
        </div>
      </div>
    </section>
  )
}
