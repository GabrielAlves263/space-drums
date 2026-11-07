export interface MockDevice {
  id: string
  label: string
  status: 'connected' | 'disconnected'
}

/**
 * Slots da interface. Cada slot corresponde a uma placa ESP32-C3; o firmware
 * manda o próprio id (`left`, `right`, `pedal`) no handshake.
 */
export const mockDevices: MockDevice[] = [
  { id: 'left', label: 'Baqueta esquerda', status: 'disconnected' },
  { id: 'right', label: 'Baqueta direita', status: 'disconnected' },
  { id: 'pedal', label: 'Pedal bumbo', status: 'disconnected' },
]

export const mockKits = ['Standard', 'Rock', 'Jazz', 'Electronic']
