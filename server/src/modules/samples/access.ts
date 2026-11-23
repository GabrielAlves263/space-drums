import type { Db } from '../../db'
import { HttpError } from '../../shared/errors'
import { PIECE_IDS, type PieceSettingsMap } from '../../shared/pieces'

/**
 * RF-12: cada `sampleId` precisa existir, ser acessível a quem usa (sistema ou do
 * próprio dono) e pertencer à peça. Inexistente/inacessível -> 404; peça errada -> 422.
 *
 * `ownerId = null` valida para um kit do sistema (só samples do sistema).
 */
export async function assertPieceSamples(
  db: Db,
  ownerId: string | null,
  pieces: PieceSettingsMap,
  basePath = 'pieces',
): Promise<void> {
  const ids = [...new Set(PIECE_IDS.map((piece) => pieces[piece].sampleId))]
  const found = await db.sample.findMany({
    where: {
      id: { in: ids },
      OR: ownerId ? [{ ownerId: null }, { ownerId }] : [{ ownerId: null }],
    },
    select: { id: true, piece: true },
  })
  const byId = new Map(found.map((sample) => [sample.id, sample.piece]))

  const missing = PIECE_IDS.filter((piece) => !byId.has(pieces[piece].sampleId))
  if (missing.length) {
    throw new HttpError(
      'NOT_FOUND',
      'Sample não encontrado',
      missing.map((piece) => ({
        path: `${basePath}.${piece}.sampleId`,
        message: `Sample "${pieces[piece].sampleId}" não existe`,
      })),
    )
  }

  const wrong = PIECE_IDS.filter((piece) => byId.get(pieces[piece].sampleId) !== piece)
  if (wrong.length) {
    throw new HttpError(
      'VALIDATION_ERROR',
      'Sample de outra peça',
      wrong.map((piece) => ({
        path: `${basePath}.${piece}.sampleId`,
        message: `Sample "${pieces[piece].sampleId}" não pertence à peça ${piece}`,
      })),
    )
  }
}

/** Onde um sample está em uso: kits (com nome) e ajustes de usuários. */
export async function sampleUsage(db: Db, sampleId: string) {
  const kitRows = await db.kitPiece.findMany({
    where: { sampleId },
    select: { kit: { select: { id: true, name: true } } },
  })
  const kits = new Map(kitRows.map((row) => [row.kit.id, row.kit.name]))

  const settingsRows = await db.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM user_settings
    WHERE jsonb_path_exists(pieces, '$.* ? (@.sampleId == $id)', jsonb_build_object('id', ${sampleId}::text))`
  const settingsCount = Number(settingsRows[0]?.n ?? 0)

  const details: Record<string, unknown>[] = [...kits].map(([kitId, kitName]) => ({ kitId, kitName }))
  if (settingsCount > 0) details.push({ usedIn: 'settings', count: settingsCount })
  return details
}
