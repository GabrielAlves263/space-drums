import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CAMERA_ZONES } from '@/mapping/cameraZones'
import { CameraZoneSliders } from '../CameraZoneSliders'

function render(zones = DEFAULT_CAMERA_ZONES) {
  return renderToStaticMarkup(
    createElement(CameraZoneSliders, { zones, onChange: () => {}, onReset: () => {} }),
  )
}

describe('CameraZoneSliders', () => {
  it('mostra os três controles e o botão de restaurar', () => {
    const html = render()
    expect(html).toContain('Largura do snare')
    expect(html).toContain('Altura da linha crash/ride')
    expect(html).toContain('Compensação da ponta')
    expect(html).toContain('Restaurar padrão')
    expect(html.match(/type="range"/g)).toHaveLength(3)
  })

  it('exibe os valores da config (a linha alta como altura positiva)', () => {
    const html = render({ dxSide: 0.72, dyHigh: -0.45, stickOffsetY: 0.18 })
    expect(html).toContain('±0,72')
    expect(html).toContain('0,45') // −dyHigh
    expect(html).toContain('0,18')
  })

  it('"Restaurar padrão" fica desabilitado quando já está no padrão', () => {
    // `disabled=""` é o atributo; `disabled:` nas classes do Tailwind não conta.
    expect(render()).toContain('disabled=""')
    expect(render({ ...DEFAULT_CAMERA_ZONES, dxSide: 0.9 })).not.toContain('disabled=""')
  })
})
