// 試験用の開始時の世界を、ワーカー間で受け渡す一時フォルダ。
// 1回の実行だけで使い、終了時に消す。計算を変えた後に古い世界が残ることはない。
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deserialize, serialize } from 'node:v8'

// vitest.config.ts の globalSetup から呼ばれる。
export default function setup(project) {
  const dir = mkdtempSync(join(tmpdir(), 'solar-sim-worlds-'))
  project.provide('worldStore', dir)
  // 監視モードでは、ソースの変更後に作り直す。
  project.onTestsRerun(() => {
    for (const file of readdirSync(dir)) rmSync(join(dir, file))
  })
  return () => rmSync(dir, { recursive: true, force: true })
}

export function shared(dir, key, make) {
  const file = join(dir, key)
  if (existsSync(file)) return deserialize(readFileSync(file))
  const world = make()
  // 書きかけのファイルを他のワーカーに読ませない。
  const draft = `${file}.${randomUUID()}`
  writeFileSync(draft, serialize(world))
  renameSync(draft, file)
  return world
}
