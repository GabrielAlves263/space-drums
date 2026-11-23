import { createReadStream } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'

/** Interface para trocar o disco por S3/MinIO sem mexer nas rotas. */
export interface Storage {
  save(name: string, data: Buffer): Promise<void>
  read(name: string): Promise<Buffer>
  stream(name: string): Readable
  delete(name: string): Promise<void>
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.wav$/

export class DiskStorage implements Storage {
  private readonly root: string
  constructor(dir: string) {
    this.root = path.resolve(dir)
  }

  /** Nomes vêm do servidor (uuid ou slug do seed), mas conferimos mesmo assim. */
  private resolve(name: string): string {
    if (!SAFE_NAME.test(name)) throw new Error(`Nome de arquivo inválido: ${name}`)
    return path.join(this.root, name)
  }

  async save(name: string, data: Buffer): Promise<void> {
    await mkdir(this.root, { recursive: true })
    await writeFile(this.resolve(name), data)
  }

  read(name: string): Promise<Buffer> {
    return readFile(this.resolve(name))
  }

  stream(name: string): Readable {
    return createReadStream(this.resolve(name))
  }

  async delete(name: string): Promise<void> {
    await rm(this.resolve(name), { force: true })
  }
}
