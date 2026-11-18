import type { PoseLandmarker } from '@mediapipe/tasks-vision'
import { estimateStickTip, extractRawBody, extractRawHands } from './poseMath'
import { BodySmoother, HandSmoother } from './smoothing'
import { percentile } from './stats'
import { TimeBuffer } from './timeBuffer'
import type {
  BodyAnchor,
  CameraFrame,
  CameraTracker,
  CameraTrackerOptions,
  HandSample,
} from './types'

export interface CameraDiagnostics {
  fps: number
  latencyP50: number
  latencyP95: number
  latencySamples: number
  /** Luminância média 0..255 (amostrada ~2×/s), ou null antes da 1ª amostra. */
  luma: number | null
  lowLight: boolean
  /** Delegate efetivamente em uso (pode cair de GPU para CPU). */
  delegate: 'GPU' | 'CPU' | null
  videoWidth: number
  videoHeight: number
}

/** CameraTracker + diagnósticos para a demo/medições. */
export interface PoseCameraTracker extends CameraTracker {
  getDiagnostics(): CameraDiagnostics
  /** altura/largura do vídeo (9/16 em 1280×720). Barato: pode ser chamado a cada golpe. */
  getVideoAspect(): number
}

export const DEFAULT_VIDEO_ASPECT = 9 / 16

const DEFAULT_MODEL_PATH = '/models/pose_landmarker_lite.task'
const DEFAULT_WASM_PATH = '/wasm'
const DEFAULT_STICK_EXTENSION = 1.5
const DEFAULT_TOLERANCE_MS = 50

const BUFFER_RETENTION_MS = 1000 // contrato exige >= 500 ms
const LATENCY_WINDOW = 300
const DEGRADED_LATENCY_MS = 150
const STALL_GAP_MS = 120
const DEGRADED_CONFIDENCE = 0.4
const MIN_HAND_CONFIDENCE = 0.2
const MIN_SHOULDER_VISIBILITY = 0.5
/** Falhas de inferência seguidas toleradas antes de desligar a câmera. */
const MAX_CONSECUTIVE_ERRORS = 5
const LUMA_INTERVAL_MS = 500
const LOW_LIGHT_LUMA = 45
const LUMA_W = 32
const LUMA_H = 18

type LoopHandle = { kind: 'video' | 'raf'; id: number } | null
type Stage = 'camera' | 'model'

function describeError(e: unknown, stage: Stage): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : ''
  const detail = e instanceof Error ? e.message : String(e)
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Permissão da câmera negada. Libere o acesso à câmera nas configurações do navegador (e use localhost ou HTTPS).'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Nenhuma câmera compatível foi encontrada.'
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Não foi possível ler a câmera: ela pode estar em uso por outro aplicativo.'
  }
  if (stage === 'model') {
    return `Falha ao carregar o modelo de pose (confira modelPath/wasmPath e o WebGL): ${detail}`
  }
  return `Erro ao iniciar a câmera: ${detail}`
}

function waitForData(v: HTMLVideoElement): Promise<void> {
  if (v.readyState >= 2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const onData = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('Falha ao carregar o vídeo da câmera.'))
    }
    const cleanup = () => {
      v.removeEventListener('loadeddata', onData)
      v.removeEventListener('error', onError)
    }
    v.addEventListener('loadeddata', onData)
    v.addEventListener('error', onError)
  })
}

/**
 * Timestamp de captura em performance.now(). `captureTime` do
 * requestVideoFrameCallback é o instante real da captura (webcams, Chrome/Edge).
 * Sem ele, usa o instante da chamada (latência subestimada).
 */
function resolveCaptureTime(meta?: VideoFrameCallbackMetadata): number {
  const nowTs = performance.now()
  const c = meta?.captureTime
  if (c !== undefined && c <= nowTs && nowTs - c < 1000) return c
  return nowTs
}

export function createPoseCameraTracker(options: CameraTrackerOptions = {}): PoseCameraTracker {
  const modelPath = options.modelPath ?? DEFAULT_MODEL_PATH
  const wasmPath = options.wasmPath ?? DEFAULT_WASM_PATH
  const preferredDelegate = options.delegate ?? 'GPU'
  const stickExtension = options.stickExtension ?? DEFAULT_STICK_EXTENSION

  const buffer = new TimeBuffer<CameraFrame>(BUFFER_RETENTION_MS)
  const listeners = new Set<(frame: CameraFrame) => void>()
  let latencies: number[] = []

  let ready = false
  let error: string | null = null
  let runToken = 0

  let video: HTMLVideoElement | null = null
  let stream: MediaStream | null = null
  let landmarker: PoseLandmarker | null = null
  let handle: LoopHandle = null
  let delegateUsed: 'GPU' | 'CPU' | null = null

  let handSmoother = new HandSmoother()
  let bodySmoother = new BodySmoother()
  let lastInferenceTs = 0
  let lastVideoTime = -1
  let consecutiveErrors = 0

  let lumaCanvas: HTMLCanvasElement | null = null
  let lastLumaAt = Number.NEGATIVE_INFINITY
  let luma: number | null = null
  let lowLight = false

  function teardown(): void {
    if (handle) {
      if (handle.kind === 'video' && video && typeof video.cancelVideoFrameCallback === 'function') {
        video.cancelVideoFrameCallback(handle.id)
      } else if (handle.kind === 'raf') {
        cancelAnimationFrame(handle.id)
      }
      handle = null
    }
    if (landmarker) {
      try {
        landmarker.close()
      } catch {
        /* já fechado */
      }
      landmarker = null
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      if (video && video.srcObject === stream) {
        video.pause()
        video.srcObject = null
      }
      stream = null
    }
    video = null
    ready = false
    delegateUsed = null
  }

  async function createLandmarker(): Promise<PoseLandmarker> {
    // Import dinâmico: o MediaPipe (~500 kB) só carrega quando a câmera é ligada.
    const { FilesetResolver, PoseLandmarker: Landmarker } = await import('@mediapipe/tasks-vision')
    const vision = await FilesetResolver.forVisionTasks(wasmPath)
    const make = (delegate: 'GPU' | 'CPU') =>
      Landmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      })
    if (preferredDelegate === 'GPU') {
      try {
        const lm = await make('GPU')
        delegateUsed = 'GPU'
        return lm
      } catch {
        // WebGL indisponível ou modelo inacessível: tenta CPU; se também falhar, propaga.
      }
    }
    const lm = await make('CPU')
    delegateUsed = 'CPU'
    return lm
  }

  function sampleLuma(v: HTMLVideoElement, nowTs: number): void {
    if (nowTs - lastLumaAt < LUMA_INTERVAL_MS) return
    lastLumaAt = nowTs
    try {
      if (!lumaCanvas) {
        lumaCanvas = document.createElement('canvas')
        lumaCanvas.width = LUMA_W
        lumaCanvas.height = LUMA_H
      }
      const ctx = lumaCanvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(v, 0, 0, LUMA_W, LUMA_H)
      const d = ctx.getImageData(0, 0, LUMA_W, LUMA_H).data
      let sum = 0
      for (let i = 0; i + 2 < d.length; i += 4) {
        sum += 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0)
      }
      luma = sum / (d.length / 4)
      lowLight = luma < LOW_LIGHT_LUMA
    } catch {
      /* amostragem é opcional */
    }
  }

  function fail(e: unknown, stage: Stage): void {
    error = describeError(e, stage)
    teardown()
  }

  function processFrame(v: HTMLVideoElement, captureTs: number): void {
    const lm = landmarker
    if (!lm || v.readyState < 2 || v.videoWidth === 0) return
    const prev = buffer.latest()
    if (prev && captureTs <= prev.timestampMs) return // frame repetido

    // O modelo exige timestamps estritamente crescentes.
    const inferTs = Math.max(performance.now(), lastInferenceTs + 0.001)
    lastInferenceTs = inferTs
    const result = lm.detectForVideo(v, inferTs)
    const latencyMs = Math.max(0, performance.now() - captureTs)

    sampleLuma(v, captureTs)

    const landmarks = result.landmarks[0]
    const hands: HandSample[] = []
    let body: BodyAnchor | null = null
    if (landmarks) {
      const rawBody = extractRawBody(landmarks, MIN_SHOULDER_VISIBILITY)
      body = rawBody ? bodySmoother.update(rawBody, captureTs) : null
      for (const h of extractRawHands(landmarks, MIN_HAND_CONFIDENCE)) {
        const s = handSmoother.update(h.side, h.wrist, h.elbow, captureTs)
        hands.push({
          side: h.side,
          wrist: s.wrist,
          elbow: s.elbow,
          stickTip: estimateStickTip(s.elbow, s.wrist, stickExtension),
          confidence: h.confidence,
          timestampMs: captureTs,
          vx: s.vx,
          vy: s.vy,
        })
      }
    }

    const gapMs = prev ? captureTs - prev.timestampMs : 0
    const bestConfidence = hands.reduce((m, h) => Math.max(m, h.confidence), 0)
    const degraded =
      latencyMs > DEGRADED_LATENCY_MS ||
      gapMs > STALL_GAP_MS ||
      lowLight ||
      hands.length === 0 ||
      bestConfidence < DEGRADED_CONFIDENCE

    const frame: CameraFrame = { timestampMs: captureTs, hands, body, latencyMs, degraded }
    buffer.push(frame)
    latencies.push(latencyMs)
    if (latencies.length > LATENCY_WINDOW) latencies = latencies.slice(-LATENCY_WINDOW)

    for (const listener of listeners) {
      try {
        listener(frame)
      } catch (e) {
        console.error('[camera] listener falhou', e)
      }
    }
  }

  function schedule(v: HTMLVideoElement, token: number): void {
    const tick = (meta?: VideoFrameCallbackMetadata) => {
      if (token !== runToken) return
      try {
        if (meta !== undefined || v.currentTime !== lastVideoTime) {
          lastVideoTime = v.currentTime
          processFrame(v, resolveCaptureTime(meta))
          consecutiveErrors = 0
        }
      } catch (e) {
        // Um erro isolado de inferência não derruba a câmera; só uma sequência.
        consecutiveErrors++
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          fail(e, 'model')
          return
        }
        console.warn('[camera] falha de inferência (ignorada)', e)
      }
      schedule(v, token)
    }
    if (typeof v.requestVideoFrameCallback === 'function') {
      handle = { kind: 'video', id: v.requestVideoFrameCallback((_now, meta) => tick(meta)) }
    } else {
      handle = { kind: 'raf', id: requestAnimationFrame(() => tick()) }
    }
  }

  async function start(v: HTMLVideoElement): Promise<void> {
    stop()
    const token = ++runToken
    error = null
    buffer.clear()
    latencies = []
    handSmoother = new HandSmoother()
    bodySmoother = new BodySmoother()
    lastInferenceTs = 0
    lastVideoTime = -1
    consecutiveErrors = 0
    luma = null
    lowLight = false
    lastLumaAt = Number.NEGATIVE_INFINITY
    let stage: Stage = 'camera'
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador não oferece getUserMedia (use Chrome/Edge em localhost ou HTTPS).')
      }
      const s = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720, frameRate: { ideal: 60, max: 60 } },
        audio: false,
      })
      if (token !== runToken) {
        for (const track of s.getTracks()) track.stop()
        return
      }
      stream = s
      video = v
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (token !== runToken) return
        error = 'A câmera foi desconectada.'
        teardown()
      })
      v.srcObject = s
      v.muted = true
      v.playsInline = true
      await waitForData(v)
      await v.play()
      if (token !== runToken) return

      stage = 'model'
      const lm = await createLandmarker()
      if (token !== runToken) {
        lm.close()
        return
      }
      landmarker = lm
      ready = true
      schedule(v, token)
    } catch (e) {
      if (token !== runToken) return
      const message = describeError(e, stage)
      teardown()
      error = message
      throw new Error(message)
    }
  }

  function stop(): void {
    runToken++
    teardown()
  }

  function getHistory(durationMs: number): CameraFrame[] {
    const latest = buffer.latest()
    return latest ? buffer.since(latest.timestampMs - durationMs) : []
  }

  function getDiagnostics(): CameraDiagnostics {
    const recent = getHistory(1000)
    const first = recent[0]
    const last = recent[recent.length - 1]
    const span = first && last ? last.timestampMs - first.timestampMs : 0
    return {
      fps: recent.length > 1 && span > 0 ? ((recent.length - 1) / span) * 1000 : 0,
      latencyP50: percentile(latencies, 50),
      latencyP95: percentile(latencies, 95),
      latencySamples: latencies.length,
      luma,
      lowLight,
      delegate: delegateUsed,
      videoWidth: video?.videoWidth ?? 0,
      videoHeight: video?.videoHeight ?? 0,
    }
  }

  return {
    get ready() {
      return ready
    },
    get error() {
      return error
    },
    start,
    stop,
    getLatest: () => buffer.latest(),
    getFrameAt: (timestampMs, toleranceMs = DEFAULT_TOLERANCE_MS) =>
      buffer.nearest(timestampMs, toleranceMs),
    getHistory,
    getVideoAspect: () =>
      video && video.videoWidth > 0 ? video.videoHeight / video.videoWidth : DEFAULT_VIDEO_ASPECT,
    onFrame(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getDiagnostics,
  }
}

/** Fábrica do contrato (camera-integration.md §3). */
export function createCameraTracker(options?: CameraTrackerOptions): CameraTracker {
  return createPoseCameraTracker(options)
}
