import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion'

export interface PhilosophyDeckItem {
  src: string
  caption: string
}

export interface FloorZoneItem {
  id: string
  label: string
  caption: string
  src: string
}

const SPRING_CONFIG = { stiffness: 120, damping: 26, mass: 0.35 }

interface CrossfadeImageProps {
  src: string
  alt: string
  aspectClass: string
  scrimClass: string
  reduceMotion: boolean | null
}

function CrossfadeImage({
  src,
  alt,
  aspectClass,
  scrimClass,
  reduceMotion,
}: CrossfadeImageProps) {
  return (
    <div className={`relative overflow-hidden ${aspectClass}`}>
      <AnimatePresence initial={false}>
        <motion.img
          key={src}
          src={src}
          alt={alt}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.28, ease: 'easeOut' }}
          className="absolute inset-0 w-full h-full object-cover"
        />
      </AnimatePresence>
      <div className={`pointer-events-none absolute inset-0 ${scrimClass}`} />
    </div>
  )
}

interface PhilosophyDeckGalleryProps {
  items: ReadonlyArray<PhilosophyDeckItem>
  activeIndex: number
  onAdvance: () => void
  isLight: boolean
}

export function PhilosophyDeckGallery({
  items,
  activeIndex,
  onAdvance,
  isLight,
}: PhilosophyDeckGalleryProps) {
  const deckRef = useRef<HTMLDivElement>(null)
  const reduceMotion = useReducedMotion()
  const { scrollYProgress } = useScroll({
    target: deckRef,
    offset: ['start 92%', 'end 18%'],
  })
  const smoothProgress = useSpring(scrollYProgress, SPRING_CONFIG)

  // Peek card #1 (middle layer) fans outward slightly ahead of card #2
  const layer1X = useTransform(smoothProgress, [0, 0.55, 1], [-14, 14, 22])
  const layer1Scale = useTransform(smoothProgress, [0, 0.55, 1], [0.95, 0.99, 1])
  const layer1Opacity = useTransform(smoothProgress, [0, 0.55, 1], [0.3, 0.78, 0.85])

  // Peek card #2 (outer back layer) travels further outward as section scrolls through
  const layer2X = useTransform(smoothProgress, [0, 0.55, 1], [-28, 28, 44])
  const layer2Scale = useTransform(smoothProgress, [0, 0.55, 1], [0.91, 0.96, 0.98])
  const layer2Opacity = useTransform(smoothProgress, [0, 0.55, 1], [0.18, 0.52, 0.6])

  const activeDeckCard = items[activeIndex] ?? items[0]
  const middleCard = items[(activeIndex + 1) % items.length] ?? items[0]
  const backCard = items[(activeIndex + 2) % items.length] ?? items[0]

  return (
    <div ref={deckRef} className="relative pr-6 sm:pr-10 pb-2">
      {/* Background peek card #2 (outer back layer) */}
      <motion.div
        aria-hidden="true"
        style={
          reduceMotion
            ? undefined
            : { x: layer2X, scale: layer2Scale, opacity: layer2Opacity }
        }
        className={`absolute inset-y-4 right-0 left-10 z-0 rounded-none border overflow-hidden brightness-50 will-change-transform ${
          reduceMotion ? 'opacity-45 ' : ''
        }${isLight ? 'border-zinc-300 bg-zinc-200' : 'border-white/10 bg-surface'}`}
      >
        <img src={backCard.src} alt="" className="w-full h-full object-cover" />
      </motion.div>

      {/* Background peek card #1 (middle layer) */}
      <motion.div
        aria-hidden="true"
        style={
          reduceMotion
            ? undefined
            : { x: layer1X, scale: layer1Scale, opacity: layer1Opacity }
        }
        className={`absolute inset-y-2 right-3 sm:right-5 left-5 z-10 rounded-none border overflow-hidden brightness-75 will-change-transform ${
          reduceMotion ? 'opacity-70 ' : ''
        }${isLight ? 'border-zinc-300 bg-zinc-200' : 'border-white/15 bg-surface'}`}
      >
        <img src={middleCard.src} alt="" className="w-full h-full object-cover" />
      </motion.div>

      {/* Active Front Card */}
      <button
        type="button"
        onClick={onAdvance}
        className="group relative z-20 w-full block text-left cursor-pointer border border-white/15 bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
        aria-label={`Cycle training showcase image (${activeIndex + 1} of ${items.length})`}
      >
        <CrossfadeImage
          src={activeDeckCard.src}
          alt={activeDeckCard.caption}
          aspectClass="aspect-[16/10]"
          scrimClass="bg-gradient-to-t from-black/75 via-transparent to-transparent"
          reduceMotion={reduceMotion}
        />
        <div className="absolute bottom-4 left-5 right-5 flex items-center justify-between gap-4 z-10 text-xs">
          <span className="uppercase tracking-[0.16em] text-white font-medium">
            {activeDeckCard.caption}
          </span>
          <span className="tabular-nums text-neutral-300 shrink-0">
            0{activeIndex + 1} / 0{items.length}
          </span>
        </div>
      </button>
    </div>
  )
}

interface ShutterEchoSliceProps {
  progress: MotionValue<number>
  xRange: [number, number, number]
  scaleRange: [number, number, number]
  opacityRange: [number, number, number]
  pulseX: number
  pulseDelay: number
  slideVersion: number
  reduceMotion: boolean | null
  src: string
  borderClass: string
}

function ShutterEchoSlice({
  progress,
  xRange,
  scaleRange,
  opacityRange,
  pulseX,
  pulseDelay,
  slideVersion,
  reduceMotion,
  src,
  borderClass,
}: ShutterEchoSliceProps) {
  const x = useTransform(progress, [0, 0.55, 1], xRange)
  const scale = useTransform(progress, [0, 0.55, 1], scaleRange)
  const opacity = useTransform(progress, [0, 0.55, 1], opacityRange)
  const shouldPulse = !reduceMotion && slideVersion > 0

  return (
    <motion.div
      style={reduceMotion ? undefined : { x, scale, opacity }}
      className={`h-full will-change-transform ${reduceMotion ? 'opacity-45' : ''}`}
    >
      <motion.div
        key={slideVersion}
        initial={{ x: 0, scale: 1 }}
        animate={shouldPulse ? { x: [0, pulseX, 0], scale: [1, 1.03, 1] } : { x: 0, scale: 1 }}
        transition={
          shouldPulse
            ? { duration: 0.6, delay: pulseDelay, times: [0, 0.4, 1], ease: [0.22, 1, 0.36, 1] }
            : { duration: 0 }
        }
        className={`w-full h-full overflow-hidden border will-change-transform ${borderClass}`}
      >
        <img src={src} alt="" className="w-full h-full object-cover" />
      </motion.div>
    </motion.div>
  )
}

interface FloorShutterGalleryProps {
  zones: ReadonlyArray<FloorZoneItem>
  activeIndex: number
  onSelectZone: (index: number) => void
  isLight: boolean
}

export function FloorShutterGallery({
  zones,
  activeIndex,
  onSelectZone,
  isLight,
}: FloorShutterGalleryProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const reduceMotion = useReducedMotion()
  const [slideVersion, setSlideVersion] = useState(0)
  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ['start 92%', 'end 18%'],
  })
  const smoothProgress = useSpring(scrollYProgress, SPRING_CONFIG)

  const activeZone = zones[activeIndex] ?? zones[0]
  const sliceBorderClass = isLight ? 'border-zinc-300' : 'border-white/10'

  const selectZone = (nextIndex: number) => {
    if (nextIndex === activeIndex) return
    setSlideVersion((v) => v + 1)
    onSelectZone(nextIndex)
  }

  const handlePrev = () => selectZone((activeIndex - 1 + zones.length) % zones.length)
  const handleNext = () => selectZone((activeIndex + 1) % zones.length)

  return (
    <div>
      <div ref={stageRef} className="relative grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
        {/* Left Shutter Echo Slices — expand outward from center frame */}
        <div aria-hidden="true" className="hidden md:grid md:col-span-2 grid-cols-3 gap-1.5 relative z-0">
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[56, -16, -30]}
            scaleRange={[0.88, 0.94, 0.96]}
            opacityRange={[0.1, 0.42, 0.5]}
            pulseX={-28}
            pulseDelay={0.08}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[36, -8, -18]}
            scaleRange={[0.92, 0.97, 0.99]}
            opacityRange={[0.16, 0.56, 0.64]}
            pulseX={-20}
            pulseDelay={0.04}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[18, -3, -8]}
            scaleRange={[0.95, 1, 1.01]}
            opacityRange={[0.24, 0.72, 0.8]}
            pulseX={-12}
            pulseDelay={0}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <div
            className={`pointer-events-none absolute -left-8 inset-y-0 right-0 z-10 bg-gradient-to-r ${
              isLight
                ? 'from-[#f4f4f6] to-transparent'
                : 'from-[#09080a] via-[#09080a]/45 to-transparent'
            }`}
          />
        </div>

        {/* Center Main Wide Visual */}
        <div className="md:col-span-8 relative z-20 border border-white/15 bg-surface overflow-hidden">
          <CrossfadeImage
            src={activeZone.src}
            alt={`${activeZone.label} — ${activeZone.caption}`}
            aspectClass="aspect-[16/9]"
            scrimClass="bg-gradient-to-t from-black/80 via-black/20 to-transparent"
            reduceMotion={reduceMotion}
          />
          <div className="absolute bottom-5 left-6 right-6 z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-red">
                {activeZone.label}
              </p>
              <p className="text-sm text-neutral-100 max-w-xl mt-1">{activeZone.caption}</p>
            </div>
          </div>
        </div>

        {/* Right Shutter Echo Slices — mirror outward expansion */}
        <div aria-hidden="true" className="hidden md:grid md:col-span-2 grid-cols-3 gap-1.5 relative z-0">
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[-18, 3, 8]}
            scaleRange={[0.95, 1, 1.01]}
            opacityRange={[0.24, 0.72, 0.8]}
            pulseX={12}
            pulseDelay={0}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[-36, 8, 18]}
            scaleRange={[0.92, 0.97, 0.99]}
            opacityRange={[0.16, 0.56, 0.64]}
            pulseX={20}
            pulseDelay={0.04}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <ShutterEchoSlice
            progress={smoothProgress}
            xRange={[-56, 16, 30]}
            scaleRange={[0.88, 0.94, 0.96]}
            opacityRange={[0.1, 0.42, 0.5]}
            pulseX={28}
            pulseDelay={0.08}
            slideVersion={slideVersion}
            reduceMotion={reduceMotion}
            src={activeZone.src}
            borderClass={sliceBorderClass}
          />
          <div
            className={`pointer-events-none absolute left-0 inset-y-0 -right-8 z-10 bg-gradient-to-l ${
              isLight
                ? 'from-[#f4f4f6] to-transparent'
                : 'from-[#09080a] via-[#09080a]/45 to-transparent'
            }`}
          />
        </div>
      </div>

      {/* Outside Carousel Controls (< • • • >) — transparent, borderless canvas controls */}
      <div className="mt-5 flex items-center justify-center">
        <div className="inline-flex items-center gap-3 bg-transparent border-0 shadow-none">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Previous zone"
            className={`p-1.5 rounded-full bg-transparent border-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
              isLight ? 'text-zinc-500 hover:text-zinc-950' : 'text-white/60 hover:text-white'
            }`}
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div role="tablist" aria-label="Facility zones" className="flex items-center gap-1.5">
            {zones.map((zone, idx) => {
              const isActive = idx === activeIndex
              return (
                <button
                  key={zone.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Show ${zone.label}`}
                  onClick={() => selectZone(idx)}
                  className="p-1.5 flex items-center justify-center rounded-full bg-transparent border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
                >
                  <motion.span
                    initial={false}
                    animate={{
                      scale: isActive ? 1.3 : 0.72,
                      opacity: isActive ? 1 : 0.4,
                    }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 420, damping: 28, mass: 0.7 }
                    }
                    className={`block w-2.5 h-2.5 rounded-full will-change-transform transition-colors duration-200 ${
                      isActive
                        ? 'bg-red'
                        : isLight
                          ? 'bg-zinc-900'
                          : 'bg-white'
                    }`}
                  />
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={handleNext}
            aria-label="Next zone"
            className={`p-1.5 rounded-full bg-transparent border-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
              isLight ? 'text-zinc-500 hover:text-zinc-950' : 'text-white/60 hover:text-white'
            }`}
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}
