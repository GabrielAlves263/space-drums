export type HandSide = 'left' | 'right'

export interface Point2D {
  /** 0..1, origem no canto superior esquerdo; x cresce para a direita. */
  x: number
  /** 0..1; y cresce para baixo. */
  y: number
  /** Profundidade relativa opcional (mão mais perto = negativo). */
  z?: number
  /** 0..1; visibilidade do landmark. */
  visibility?: number
}

export interface HandSample {
  /** Lado anatômico da mão, independente do espelhamento da imagem. */
  side: HandSide
  /** Punho (MediaPipe Pose: landmark 15/16). */
  wrist: Point2D
  /** Cotovelo (landmark 13/14); necessário para estimar a ponta da baqueta. */
  elbow: Point2D
  /** Ponta estimada da baqueta (opcional; o app também sabe calcular). */
  stickTip?: Point2D
  /** 0..1; use o mínimo entre a visibilidade de cotovelo e punho. */
  confidence: number
  /** performance.now() no instante da captura do frame. */
  timestampMs: number
  /** Velocidade em unidades normalizadas por ms, para extrapolação. */
  vx: number
  vy: number
}

export interface BodyAnchor {
  /** Centro do peito = ponto médio dos ombros (11 e 12). */
  chest: Point2D
  /** Distância normalizada entre os ombros; escala das zonas. */
  shoulderWidth: number
  confidence: number
}

export interface CameraFrame {
  timestampMs: number
  hands: HandSample[]
  /** null quando os ombros não estão visíveis. */
  body: BodyAnchor | null
  /** Tempo entre a captura do frame e o resultado, em ms. */
  latencyMs: number
  /** true se o frame está atrasado, escuro ou instável. */
  degraded: boolean
}

export interface CameraTracker {
  readonly ready: boolean
  readonly error: string | null

  start(video: HTMLVideoElement): Promise<void>
  stop(): void

  /** Frame mais recente, ou null antes do primeiro resultado. */
  getLatest(): CameraFrame | null

  /**
   * Frame mais próximo de timestampMs (mesma base de performance.now()).
   * Retorna null se não houver frame dentro de toleranceMs.
   */
  getFrameAt(timestampMs: number, toleranceMs?: number): CameraFrame | null

  /** Últimos durationMs de frames, em ordem cronológica. */
  getHistory(durationMs: number): CameraFrame[]

  /** Assina novos frames; retorna a função de cancelamento. */
  onFrame(listener: (frame: CameraFrame) => void): () => void
}

export interface CameraTrackerOptions {
  /** Caminho local do modelo (.task). */
  modelPath?: string
  /** Caminho local dos arquivos WASM do MediaPipe. */
  wasmPath?: string
  /** 'GPU' (padrão) ou 'CPU'. */
  delegate?: 'GPU' | 'CPU'
  /** Fator de extensão cotovelo→punho para estimar a ponta. Padrão: 1.5. */
  stickExtension?: number
}

/*
 * `createCameraTracker(options?: CameraTrackerOptions): CameraTracker` é a
 * fábrica do contrato. Fica em poseTracker.ts (re-exportada por index.ts):
 * types.ts contém apenas tipos, sem implementação.
 */
