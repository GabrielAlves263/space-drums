import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { CameraProvider } from './CameraProvider'
import { useCamera } from './useCamera'
import { buildFixture, downloadJson } from './fixture'
import { HAND_COLOR, SIDE_LABEL, drawCameraOverlay } from './overlay'
import type { CameraDiagnostics } from './poseTracker'
import type { CameraFrame, HandSide } from './types'
import { pieceLabel } from '@/settings/pieces'
import { CameraZoneSliders } from '@/components/camera/CameraZoneSliders'
import { loadMappingSettings, persistCameraZones } from '@/mapping/mappingConfig'
import {
  ZONE_PIECE,
  defaultCameraZones,
  patchCameraZones,
  zoneOfPoint,
} from '@/mapping/cameraZones'
import type { CameraZoneId } from '@/mapping/cameraZones'

const RECORD_MS = 10_000

interface Snapshot {
  diag: CameraDiagnostics
  degraded: boolean
  bodyVisible: boolean
  hands: Array<{ side: HandSide; confidence: number; zone: CameraZoneId | null }>
}

function DemoInner() {
  const { tracker, status, error, start, stop } = useCamera()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const recordingRef = useRef<CameraFrame[] | null>(null)
  const lastRecordingRef = useRef<CameraFrame[] | null>(null)
  const [recording, setRecording] = useState(false)
  const [hasRecording, setHasRecording] = useState(false)
  const [snap, setSnap] = useState<Snapshot | null>(null)
  // Sem MappingProvider aqui: parte do que está salvo e grava de volta, então a
  // demo serve para calibrar e o dashboard recebe os valores ao abrir.
  const [zones, setZones] = useState(() => loadMappingSettings().cameraZones)
  const zonesRef = useRef(zones)
  useEffect(() => {
    zonesRef.current = zones
  }, [zones])
  const changeZones = (patch: Partial<typeof zones>) => {
    const next = patchCameraZones(zones, patch)
    setZones(next)
    persistCameraZones(next)
  }
  const resetZones = () => {
    const next = defaultCameraZones()
    setZones(next)
    persistCameraZones(next)
  }

  const finishRecording = useCallback(() => {
    const rec = recordingRef.current
    recordingRef.current = null
    setRecording(false)
    if (rec && rec.length > 1) {
      lastRecordingRef.current = rec
      setHasRecording(true)
      downloadJson('camera-session.json', buildFixture(rec))
    }
  }, [])

  // Desenho e gravação direto no callback de frame (sem re-render por frame).
  useEffect(() => {
    return tracker.onFrame((frame) => {
      const video = videoRef.current
      const canvas = canvasRef.current
      if (video && canvas) drawCameraOverlay(canvas, video, frame, zonesRef.current)
      const rec = recordingRef.current
      if (rec) {
        rec.push(frame)
        const first = rec[0]
        if (first && frame.timestampMs - first.timestampMs >= RECORD_MS) finishRecording()
      }
    })
  }, [tracker, finishRecording])

  // Painel de estatísticas a 4 Hz.
  useEffect(() => {
    const id = window.setInterval(() => {
      const latest = tracker.getLatest()
      const stale = !latest || performance.now() - latest.timestampMs > 500
      const aspect = tracker.getVideoAspect()
      setSnap({
        diag: tracker.getDiagnostics(),
        degraded: latest?.degraded ?? false,
        bodyVisible: !stale && latest?.body != null,
        hands:
          !stale && latest
            ? latest.hands.map((h) => ({
                side: h.side,
                confidence: h.confidence,
                zone: latest.body
                  ? zoneOfPoint(h.stickTip ?? h.wrist, latest.body, aspect, zones).zone
                  : null,
              }))
            : [],
      })
    }, 250)
    return () => window.clearInterval(id)
  }, [tracker, zones])

  useEffect(() => {
    if (status !== 'running') {
      const canvas = canvasRef.current
      canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [status])

  const onStart = () => {
    if (videoRef.current) void start(videoRef.current)
  }
  const onRecord = () => {
    recordingRef.current = []
    setRecording(true)
  }
  const onExport = () => {
    const frames = lastRecordingRef.current ?? tracker.getHistory(1000)
    if (frames.length > 1) downloadJson('camera-session.json', buildFixture(frames))
  }

  const running = status === 'running'
  const d = snap?.diag
  return (
    <div style={styles.page}>
      <h1 style={styles.h1}>Camera demo</h1>
      <div style={styles.row}>
        <button onClick={onStart} disabled={status === 'starting' || running}>
          {status === 'starting' ? 'Iniciando…' : 'Iniciar câmera'}
        </button>
        <button onClick={stop} disabled={status === 'idle'}>
          Parar
        </button>
        <button onClick={onRecord} disabled={!running || recording}>
          {recording ? 'Gravando…' : 'Gravar 10 s (fixture)'}
        </button>
        <button onClick={onExport} disabled={!running && !hasRecording}>
          Exportar JSON
        </button>
      </div>
      {error && (
        <p style={styles.error} role="alert">
          {error}
        </p>
      )}
      {running && snap?.diag.lowLight && (
        <p style={styles.warn}>
          Pouca luz: o rastreamento pode degradar. Ilumine o rosto/tronco de frente.
        </p>
      )}
      <div style={styles.layout}>
        <div style={styles.stage}>
          <video ref={videoRef} muted playsInline style={styles.video} />
          <canvas ref={canvasRef} style={styles.canvas} />
        </div>
        <dl style={styles.stats}>
          <dt>FPS</dt>
          <dd>{d ? d.fps.toFixed(1) : '—'}</dd>
          <dt>Latência p50 / p95</dt>
          <dd>
            {d && d.latencySamples > 0
              ? `${d.latencyP50.toFixed(0)} / ${d.latencyP95.toFixed(0)} ms`
              : '—'}
          </dd>
          <dt>Delegate</dt>
          <dd>{d?.delegate ?? '—'}</dd>
          <dt>Vídeo</dt>
          <dd>{d && d.videoWidth > 0 ? `${d.videoWidth}×${d.videoHeight}` : '—'}</dd>
          <dt>Luminância</dt>
          <dd>{d?.luma != null ? d.luma.toFixed(0) : '—'}</dd>
          <dt>Degradado</dt>
          <dd>{running ? (snap?.degraded ? 'sim' : 'não') : '—'}</dd>
          <dt>Ombros (body)</dt>
          <dd>{running ? (snap?.bodyVisible ? 'visíveis' : 'null') : '—'}</dd>
          <dt>Mãos</dt>
          <dd>
            {snap && snap.hands.length > 0
              ? snap.hands.map((h) => (
                  <div key={h.side} style={{ color: HAND_COLOR[h.side] }}>
                    {SIDE_LABEL[h.side]} · conf {h.confidence.toFixed(2)} ·{' '}
                    {h.zone ? pieceLabel(ZONE_PIECE[h.zone]) : 'sem zona'}
                  </div>
                ))
              : '—'}
          </dd>
        </dl>
      </div>
      <div style={styles.zones}>
        <h2 style={styles.h2}>Ajuste das zonas</h2>
        <CameraZoneSliders zones={zones} onChange={changeZones} onReset={resetZones} />
      </div>
      <p style={styles.note}>
        O vídeo é exibido espelhado (selfie); os dados do tracker são crus (sem espelhamento). As
        zonas são as do app (<code>src/mapping/cameraZones.ts</code>), as mesmas usadas no modo
        Câmera do mapeamento.
      </p>
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  page: { maxWidth: 1100, margin: '0 auto', padding: 16, fontFamily: 'system-ui, sans-serif' },
  h1: { fontSize: 20, margin: '0 0 12px' },
  row: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 },
  layout: { display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' },
  stage: {
    position: 'relative',
    flex: '1 1 640px',
    minWidth: 320,
    background: '#111',
    borderRadius: 8,
    overflow: 'hidden',
  },
  video: { display: 'block', width: '100%', transform: 'scaleX(-1)' },
  canvas: { position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' },
  stats: {
    flex: '0 0 260px',
    display: 'grid',
    gridTemplateColumns: 'auto 1fr',
    gap: '6px 12px',
    margin: 0,
    fontSize: 14,
  },
  error: { color: '#c0392b', margin: '0 0 8px' },
  warn: { color: '#b7791f', margin: '0 0 8px' },
  note: { fontSize: 12, opacity: 0.7, marginTop: 12 },
  h2: { fontSize: 14, margin: '0 0 8px' },
  zones: { maxWidth: 360, marginTop: 16 },
}

/** Página autônoma (`/camera-demo`): traz seu próprio CameraProvider. */
export function CameraDemoPage() {
  return (
    <CameraProvider>
      <DemoInner />
    </CameraProvider>
  )
}
