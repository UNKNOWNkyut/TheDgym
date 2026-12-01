import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useGSAP } from '@gsap/react'
import { gsap } from 'gsap'
import { Camera, CheckCircle2, RefreshCw, ShieldCheck, Upload, AlertCircle } from 'lucide-react'
import { useDotTheme } from '@/components/ui/dot-pattern'
import { QuarterRing } from '@/components/ui/quarter-ring'
import {
  authLabelClass,
  authPillInputClass,
  authPrimaryPillBtnClass,
  authSecondaryPillBtnClass,
} from '@/components/auth/onboardingStyles'
import { api } from '@/services/api'
import type { OcrScanResponse, SupportedIdType } from '@/types/auth'
import { describeCameraError, extractIdFaceDescriptor, toCompressedJpegDataUrl } from '@/utils/faceBiometrics'
import {
  ID_TYPE_OPTIONS,
  assessIdImageQuality,
  compareAccountAndIdNames,
  parsePhilippineIdText,
  scanPhilippineId,
  validateSelectedIdType,
} from '@/utils/phIdOcr'

gsap.registerPlugin()

type VerifyStage = 'idle' | 'quality' | 'ocr' | 'face' | 'done'

export interface IdScanCompletedData {
  idType: SupportedIdType
  fullName: string
  idNumber: string
  idOcrName: string
  idDescriptor: number[]
  idImageBase64?: string
}

interface IdScannerStepProps {
  stepBadge?: string
  title?: string
  subtitle?: string
  hideHeader?: boolean
  initialFullName?: string
  expectedFullName?: string
  initialIdType?: SupportedIdType
  onConfirm: (data: IdScanCompletedData) => void
  onBack?: () => void
  confirmLabel?: string
}

function renderStageIndicator(idx: number, currentIdx: number, isLight: boolean) {
  if (idx < currentIdx) {
    return (
      <CheckCircle2
        className={`w-3.5 h-3.5 shrink-0 ${isLight ? 'text-emerald-700' : 'text-white'}`}
      />
    )
  }
  if (idx === currentIdx) {
    return (
      <span
        className={`w-2.5 h-2.5 rounded-full animate-pulse shrink-0 ml-0.5 ${
          isLight ? 'bg-red' : 'bg-white'
        }`}
      />
    )
  }
  return (
    <span
      className={`w-2.5 h-2.5 rounded-full shrink-0 ml-0.5 ${
        isLight ? 'bg-zinc-300' : 'bg-white/20'
      }`}
    />
  )
}

const VERIFY_STAGE_ORDER: Record<VerifyStage, number> = {
  idle: -1,
  quality: 0,
  ocr: 1,
  face: 2,
  done: 3,
}

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return
  for (const track of stream.getTracks()) {
    track.stop()
  }
}

function extractScanErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim()
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim()
  }
  if (err && typeof err === 'object') {
    for (const key of ['detail', 'message', 'error'] as const) {
      const value = (err as Record<string, unknown>)[key]
      if (typeof value === 'string' && value.trim()) {
        return value.trim()
      }
    }
  }
  return `Unexpected ID scan error: ${String(err)}`
}

export function IdScannerStep({
  stepBadge = 'Step 1 • Valid ID & OCR Scan',
  title = 'Scan Valid ID',
  subtitle = 'Philippine National ID (PhilSys), Driver’s License, School ID, or any valid government ID.',
  hideHeader = false,
  initialFullName = '',
  expectedFullName,
  initialIdType = 'philsys',
  onConfirm,
  onBack,
  confirmLabel = 'Continue to Face Scan →',
}: IdScannerStepProps) {
  const { theme } = useDotTheme()
  const isLight = theme === 'light'
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment')
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [verifyStage, setVerifyStage] = useState<VerifyStage>('idle')
  const [scanError, setScanError] = useState<string | null>(null)

  const [idType, setIdType] = useState<SupportedIdType>(initialIdType)
  const [fullName, setFullName] = useState(initialFullName)
  const [idNumber, setIdNumber] = useState('')
  const [idOcrName, setIdOcrName] = useState('')
  const [idDescriptor, setIdDescriptor] = useState<number[] | null>(null)
  const [idImageBase64, setIdImageBase64] = useState<string | null>(null)
  const [ocrStatusMsg, setOcrStatusMsg] = useState<string | null>(null)
  const [nameMismatchWarning, setNameMismatchWarning] = useState<string | null>(null)
  const [needsReview, setNeedsReview] = useState(false)

  useGSAP(
    () => {
      if (!containerRef.current) return
      gsap.fromTo(
        containerRef.current,
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' },
      )
    },
    { scope: containerRef },
  )

  const connectCamera = useCallback(async (preferredFacing: 'environment' | 'user') => {
    stopMediaStream(streamRef.current)
    streamRef.current = null
    await Promise.resolve()

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraReady(false)
      setCameraError('Camera access is unavailable in this browser. Upload a clear photo of your ID below.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setCameraError(null)
      setCameraReady(true)
    } catch (err) {
      setCameraReady(false)
      setCameraError(describeCameraError(err, 'id'))
    }
  }, [])

  useEffect(() => {
    if (!previewDataUrl) {
      void connectCamera(facingMode)
    }
    return () => {
      stopMediaStream(streamRef.current)
      streamRef.current = null
    }
  }, [facingMode, previewDataUrl, connectCamera])

  const processIdCanvas = async (canvas: HTMLCanvasElement) => {
    setScanning(true)
    setVerifyStage('quality')
    setScanError(null)
    setOcrStatusMsg(null)
    setNameMismatchWarning(null)
    setIdDescriptor(null)

    const compressedJpeg = toCompressedJpegDataUrl(canvas, 1400, 0.82, 950_000)
    setPreviewDataUrl(compressedJpeg)
    setIdImageBase64(compressedJpeg)

    stopMediaStream(streamRef.current)
    streamRef.current = null

    try {
      const quality = assessIdImageQuality(canvas)
      if (!quality.ok) {
        setScanError(quality.reason || 'ID photo is not clear enough. Please retake.')
        return
      }

      setVerifyStage('ocr')
      const facePromise = extractIdFaceDescriptor(canvas)
      let cloudOcr: OcrScanResponse
      try {
        cloudOcr = await api.ocrScanId(compressedJpeg)
      } catch (ocrErr) {
        console.error('[IdScannerStep] OCR API request failed:', ocrErr)
        await facePromise.catch(() => null)
        setScanError(extractScanErrorMessage(ocrErr))
        return
      }

      let ocrResult
      if (cloudOcr.used_external_api && cloudOcr.raw_text) {
        ocrResult = parsePhilippineIdText(cloudOcr.raw_text, 88, idType)
      } else {
        console.error(
          '[IdScannerStep] Cloud OCR fallback:',
          cloudOcr.detail || 'No text returned from cloud OCR',
        )
        try {
          ocrResult = await scanPhilippineId(canvas, idType)
        } catch (localErr) {
          console.error('[IdScannerStep] Local OCR fallback failed:', localErr)
          await facePromise.catch(() => null)
          const localMessage = extractScanErrorMessage(localErr)
          setScanError(
            cloudOcr.detail
              ? `Cloud OCR failed (${cloudOcr.detail}); local OCR fallback also failed: ${localMessage}`
              : localMessage,
          )
          return
        }
      }

      const typeValidation = validateSelectedIdType(
        ocrResult.rawText,
        idType,
        ocrResult.idNumber,
      )
      if (!typeValidation.matched) {
        await facePromise.catch(() => null)
        const baseReason =
          typeValidation.reason || 'Scanned document does not match the selected ID Type.'
        setScanError(
          cloudOcr.detail ? `Cloud OCR error (${cloudOcr.detail}). ${baseReason}` : baseReason,
        )
        return
      }

      setVerifyStage('face')
      const faceResult = await facePromise
      if (!faceResult) {
        setScanError(
          'No clear face was detected on your ID photo. Retake in bright lighting and avoid glare over the photo.',
        )
        return
      }

      setIdDescriptor(faceResult.descriptor)
      setIdOcrName(ocrResult.fullName)
      setFullName(ocrResult.fullName || expectedFullName || initialFullName || '')
      setIdNumber(ocrResult.idNumber || '')
      setNeedsReview(ocrResult.needsReview)

      if (expectedFullName && ocrResult.fullName) {
        const nameMatch = compareAccountAndIdNames(expectedFullName, ocrResult.fullName)
        if (!nameMatch.matched && nameMatch.warning) {
          setNameMismatchWarning(nameMatch.warning)
        }
      }

      const sourceLabel = cloudOcr.used_external_api
        ? 'OCR.space Cloud API'
        : `${ocrResult.confidence}% local OCR`
      setOcrStatusMsg(
        ocrResult.needsReview
          ? `ID photo verified (${sourceLabel}). Please confirm or edit your name below.`
          : `Auto-filled from ID (${sourceLabel}). Confirm details before continuing.`,
      )
      setVerifyStage('done')
    } catch (err) {
      console.error('[IdScannerStep] ID scan error:', err)
      setScanError(extractScanErrorMessage(err))
    } finally {
      setScanning(false)
    }
  }

  const handleCaptureFrame = async () => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      setScanError('Camera feed is still warming up. Please wait a second.')
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    await processIdCanvas(canvas)
  }

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = async () => {
      try {
        const longestSide = Math.max(img.naturalWidth, img.naturalHeight, 1)
        const scale = Math.min(1, 1400 / longestSide)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        await processIdCanvas(canvas)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setScanError('Selected file could not be loaded as an image.')
    }
    img.src = objectUrl
  }

  const handleRetake = () => {
    setPreviewDataUrl(null)
    setIdDescriptor(null)
    setIdImageBase64(null)
    setScanError(null)
    setOcrStatusMsg(null)
    setNameMismatchWarning(null)
    setVerifyStage('idle')
  }

  const handleConfirm = () => {
    if (!idDescriptor) {
      setScanError('Please capture or upload a valid ID showing your face photo first.')
      return
    }
    if (fullName.trim().length < 2) {
      setScanError('Please enter or confirm your full name as shown on your ID.')
      return
    }
    onConfirm({
      idType,
      fullName: fullName.trim(),
      idNumber: idNumber.trim(),
      idOcrName: (idOcrName || fullName).trim(),
      idDescriptor,
      idImageBase64: idImageBase64 || undefined,
    })
  }

  return (
    <div ref={containerRef} className="space-y-5">
      {!hideHeader && (
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-widest text-red font-semibold">
            {stepBadge}
          </p>
          <h2
            className={`font-display text-xl font-bold uppercase tracking-tight ${
              isLight ? 'text-zinc-950' : 'text-white'
            }`}
          >
            {title}
          </h2>
          <p className={`text-xs leading-relaxed ${isLight ? 'text-zinc-600' : 'text-white/55'}`}>
            {subtitle}
          </p>
        </div>
      )}

      {/* ID Type Selector */}
      <div>
        <label htmlFor="id-type-select" className={`${authLabelClass(isLight)} mb-2`}>
          ID Type
        </label>
        <select
          id="id-type-select"
          value={idType}
          onChange={(e) => setIdType(e.target.value as SupportedIdType)}
          className={`${authPillInputClass(isLight)} cursor-pointer`}
        >
          {ID_TYPE_OPTIONS.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              className={isLight ? 'bg-white text-zinc-950' : 'bg-[#121214] text-zinc-100'}
            >
              {opt.label} — {opt.hint}
            </option>
          ))}
        </select>
      </div>

      {/* Camera / Preview Frame */}
      <div
        className={`relative rounded-2xl overflow-hidden border bg-black aspect-[16/10] flex items-center justify-center ${
          isLight ? 'border-zinc-900/20' : 'border-white/15'
        }`}
      >
        {previewDataUrl ? (
          <img
            src={previewDataUrl}
            alt="Captured Valid ID preview"
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {cameraReady && (
              <div
                className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-white/35 flex items-end justify-center pb-3"
                aria-hidden="true"
              >
                <span className="px-3 py-1 rounded-full bg-black/75 text-[11px] text-white/85">
                  Align front of ID inside frame
                </span>
              </div>
            )}
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-white/65 text-xs">
                <QuarterRing className="w-8 h-8 text-red" />
                <span>Starting ID camera...</span>
              </div>
            )}
            {cameraError && (
              <div
                className={`absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center ${
                  isLight ? 'bg-zinc-900/95' : 'bg-[#0B0B0D]/95'
                }`}
              >
                <Camera className="w-8 h-8 text-neutral-400" />
                <p className="text-xs text-white/75 max-w-xs leading-relaxed">{cameraError}</p>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void connectCamera(facingMode)}
                  className="h-9 px-4 rounded-full border border-white/20 bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry Camera</span>
                </button>
              </div>
            )}
          </>
        )}

        {scanning && (
          <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-4 text-center">
            <QuarterRing className="w-10 h-10 text-white" />
            <p className="text-xs uppercase tracking-widest text-white">
              Verifying ID Document...
            </p>
          </div>
        )}
      </div>

      {/* Capture / Upload Controls */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileUpload}
      />

      {!previewDataUrl ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!cameraReady || scanning}
            onClick={handleCaptureFrame}
            className={`${authPrimaryPillBtnClass(isLight)} flex-1 min-w-[180px]`}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>Capture &amp; Scan ID</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => fileInputRef.current?.click()}
            className={authSecondaryPillBtnClass(isLight)}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload Photo</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            title="Switch camera"
            aria-label="Switch camera"
            className={`${authSecondaryPillBtnClass(isLight)} !px-3.5`}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={scanning}
            onClick={handleRetake}
            className={`${authSecondaryPillBtnClass(isLight)} !h-10 !px-4 !text-xs`}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retake ID Photo</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => fileInputRef.current?.click()}
            className={`text-xs font-medium inline-flex items-center gap-1.5 px-3 py-2 rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
              isLight ? 'text-zinc-600 hover:text-zinc-950' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload Different File</span>
          </button>
        </div>
      )}

      {/* White / Monochrome Skeleton Loading & Verification Checklist */}
      {scanning && (
        <div
          role="status"
          aria-live="polite"
          className={`p-4 rounded-2xl border space-y-4 ${
            isLight
              ? 'border-zinc-900/15 bg-white/80'
              : 'border-white/15 bg-[#0B0B0D]'
          }`}
        >
          <div className="space-y-2">
            {(
              [
                { id: 'quality', label: '1. Checking image clarity & lighting' },
                { id: 'ocr', label: '2. Matching ID type & extracting OCR text' },
                { id: 'face', label: '3. Detecting reference face photo on ID' },
              ] as const
            ).map((item, idx) => {
              const currentIdx = VERIFY_STAGE_ORDER[verifyStage]
              const isDoneOrCurrent = idx <= currentIdx
              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-2.5 text-xs ${
                    isDoneOrCurrent
                      ? isLight
                        ? 'text-zinc-950 font-medium'
                        : 'text-white'
                      : isLight
                        ? 'text-zinc-500'
                        : 'text-neutral-400'
                  }`}
                >
                  {renderStageIndicator(idx, currentIdx, isLight)}
                  <span>{item.label}</span>
                </div>
              )
            })}
          </div>

          <div
            className={`space-y-2.5 pt-2 border-t ${
              isLight ? 'border-zinc-900/10' : 'border-white/10'
            }`}
          >
            <div
              className={`h-3 w-28 rounded animate-pulse ${
                isLight ? 'bg-zinc-300' : 'bg-white/15'
              }`}
            />
            <div
              className={`h-10 w-full rounded-full animate-pulse ${
                isLight ? 'bg-zinc-200' : 'bg-white/10'
              }`}
            />
            <div
              className={`h-3 w-36 rounded animate-pulse ${
                isLight ? 'bg-zinc-300' : 'bg-white/15'
              }`}
            />
            <div
              className={`h-10 w-full rounded-full animate-pulse ${
                isLight ? 'bg-zinc-200' : 'bg-white/10'
              }`}
            />
          </div>
        </div>
      )}

      {/* Status / Errors */}
      {scanError && (
        <div
          role="alert"
          className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
            isLight
              ? 'border-red/30 bg-red/8 text-red-800'
              : 'border-red/30 bg-red/10 text-red-300'
          }`}
        >
          <AlertCircle className="w-4 h-4 text-red shrink-0 mt-0.5" aria-hidden="true" />
          <span>{scanError}</span>
        </div>
      )}

      {nameMismatchWarning && idDescriptor && (
        <div
          role="alert"
          className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
            isLight
              ? 'border-amber-600/35 bg-amber-50 text-amber-900'
              : 'border-amber-400/35 bg-amber-400/10 text-amber-200'
          }`}
        >
          <AlertCircle
            className={`w-4 h-4 shrink-0 mt-0.5 ${isLight ? 'text-amber-700' : 'text-amber-300'}`}
            aria-hidden="true"
          />
          <span>{nameMismatchWarning}</span>
        </div>
      )}

      {ocrStatusMsg && idDescriptor && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
            needsReview
              ? isLight
                ? 'border-amber-600/35 bg-amber-50 text-amber-900'
                : 'border-amber-400/30 bg-amber-400/10 text-amber-200'
              : isLight
                ? 'border-emerald-600/35 bg-emerald-50 text-emerald-900'
                : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
          }`}
        >
          {needsReview ? (
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{ocrStatusMsg}</span>
        </div>
      )}

      {/* Extracted & Editable Details (Manual Fallback Always Available) */}
      {idDescriptor && (
        <div
          className={`space-y-4 pt-3 border-t ${
            isLight ? 'border-zinc-900/10' : 'border-white/10'
          }`}
        >
          <div>
            <label htmlFor="ocr-full-name" className={`${authLabelClass(isLight)} mb-2`}>
              Full Name (as shown on ID) *
            </label>
            <input
              id="ocr-full-name"
              type="text"
              name="ocr_full_name"
              placeholder="Juan Dela Cruz"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              className={authPillInputClass(isLight)}
            />
          </div>
          <div>
            <label htmlFor="ocr-id-number" className={`${authLabelClass(isLight)} mb-2`}>
              ID Number (Optional — masked &amp; hashed on server)
            </label>
            <input
              id="ocr-id-number"
              type="text"
              name="ocr_id_number"
              placeholder="Auto-detected or leave blank"
              value={idNumber}
              onChange={(e) => setIdNumber(e.target.value)}
              className={authPillInputClass(isLight)}
            />
          </div>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between gap-3 pt-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className={`${authSecondaryPillBtnClass(isLight)} !px-5`}
          >
            ← Back
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          disabled={!idDescriptor || scanning}
          onClick={handleConfirm}
          className={authPrimaryPillBtnClass(isLight)}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  )
}
