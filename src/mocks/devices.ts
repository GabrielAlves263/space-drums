export interface MockDevice {
  id: string
  label: string
  status: 'connected' | 'disconnected'
}

export const mockDevices: MockDevice[] = [
  { id: 'left', label: 'Baqueta esquerda', status: 'disconnected' },
  { id: 'right', label: 'Baqueta Direita', status: 'disconnected' },
  { id: 'pedal', label: 'Pedal Bumbo', status: 'disconnected' },
]

export const mockKits = ['Standard', 'Rock', 'Jazz', 'Electronic']
export const mockPieces = ['KICK 1', 'SNARE 1', 'HI-HAT', 'CRASH 1', 'TOM 1']
export const mockSamples = [
  'Kick_Acoustic_01.wav',
  'Kick_Deep_02.wav',
  'Snare_Crack_01.wav',
  'HiHat_Closed_01.wav',
]

export const defaultSampleSettings = {
  volume: 75,
  threshold: 75,
  pitch: 0,
  pan: 0, // -64..64, 0 = Center
}
