import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useCamera } from '@/camera/useCamera'
import { useSerial } from '@/hardware/useSerial'
import type { HitEvent } from '@/hardware/types'
import type { PieceId } from '@/settings/pieces'
import {
  classifyCameraHit,
  defaultCameraZones,
  patchCameraZones,
  type CameraZoneConfig,
} from './cameraZones'
import { loadMappingSettings, saveMappingSettings } from './mappingConfig'
import { MappingContext, type MappingContextValue } from './mappingContext'
import {
  DEFAULT_YAW_SECTORS,
  classifyHit,
  type MappingDecision,
  type MappingSettings,
  type MappingSource,
  type YawSector,
} from './yawZones'

export function MappingProvider({ children }: { children: ReactNode }) {
  const { subscribeCalibrations } = useSerial()
  const { tracker } = useCamera()
  const [settings, setSettings] = useState(loadMappingSettings)

  // A decisão é tomada UMA vez, no instante do golpe, e reaproveitada por quem
  // consultar depois (flash do kit, painel). No modo câmera, reclassificar no
  // render usaria a posição da mão de agora, não a do golpe.
  // O cache vale por configuração: trocar fonte/setores descarta as decisões.
  const decisions = useRef({
    settings,
    map: new WeakMap<HitEvent, MappingDecision>(),
  })

  useEffect(() => {
    saveMappingSettings(settings)
  }, [settings])

  // Só marca a calibração quando o firmware confirma com CAL ok. Firmware
  // antigo não manda yaw, então não serve para o modo A.
  useEffect(
    () =>
      subscribeCalibrations((result) => {
        if (result.yaw === undefined) return
        setSettings((prev) => ({ ...prev, lastCalibrationAt: Date.now() }))
      }),
    [subscribeCalibrations],
  )

  const setSource = useCallback((source: MappingSource) => {
    setSettings((prev) => ({ ...prev, source }))
  }, [])

  const setPedalPiece = useCallback((pedalPiece: PieceId) => {
    setSettings((prev) => ({ ...prev, pedalPiece }))
  }, [])

  const setSectors = useCallback((sectors: YawSector[]) => {
    setSettings((prev) => ({ ...prev, sectors }))
  }, [])

  const resetSectors = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      sectors: DEFAULT_YAW_SECTORS.map((sector) => ({ ...sector })),
    }))
  }, [])

  const setCameraZones = useCallback((patch: Partial<CameraZoneConfig>) => {
    setSettings((prev) => ({ ...prev, cameraZones: patchCameraZones(prev.cameraZones, patch) }))
  }, [])

  const resetCameraZones = useCallback(() => {
    setSettings((prev) => ({ ...prev, cameraZones: defaultCameraZones() }))
  }, [])

  const replaceSettings = useCallback((next: MappingSettings) => setSettings(next), [])

  const classify = useCallback(
    (hit: HitEvent, fallbackPiece: PieceId) => {
      if (decisions.current.settings !== settings) {
        decisions.current = { settings, map: new WeakMap() }
      }
      const cache = decisions.current.map
      const cached = cache.get(hit)
      if (cached) return cached

      const decision = classifyHit(hit, settings, fallbackPiece, (candidate) =>
        classifyCameraHit(candidate, tracker, tracker.getVideoAspect(), settings.cameraZones),
      )
      cache.set(hit, decision)
      return decision
    },
    [settings, tracker],
  )

  const value = useMemo<MappingContextValue>(
    () => ({
      source: settings.source,
      sectors: settings.sectors,
      lastCalibrationAt: settings.lastCalibrationAt,
      pedalPiece: settings.pedalPiece,
      setPedalPiece,
      setSource,
      setSectors,
      resetSectors,
      cameraZones: settings.cameraZones,
      setCameraZones,
      resetCameraZones,
      classify,
      snapshot: settings,
      replaceSettings,
    }),
    [
      settings,
      setPedalPiece,
      setSource,
      setSectors,
      resetSectors,
      setCameraZones,
      resetCameraZones,
      classify,
      replaceSettings,
    ],
  )

  return <MappingContext.Provider value={value}>{children}</MappingContext.Provider>
}
