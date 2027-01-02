// Pinned official archives from https://ziglang.org/download/index.json.
// npm's @zigc packages do not publish the 0.17.1 patch release.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'

const version = '0.17.1'
const checksums = {
  'x86_64-linux':
    '3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a',
  'aarch64-linux':
    'a1546d5646eb184437918d6635ca6b762a0e889eac09cef720ee7a1ed3fe7795',
  'x86_64-macos':
    '9af07b20319fbd0c92ee46ad23e81d6a782b1aaea2cfb8dcbff35f1d2c7ddbb7',
  'aarch64-macos':
    '75f1bc7a1e9852f17ec9a0c1895f767c4ec56d46bc8a834920eece1d0359dd8d',
  'x86_64-windows':
    'b03f477a1943673e02aca0f570e8030dffd536ce1f45cbc4d3326ec31159562e',
  'aarch64-windows':
    '4789895bdb1e312a2ea73b2a7c0a0cc8d2ab62ba6976e834a7c54cf443377c15',
}
// ziglang.orgは混雑すると約2分かかるため、CIと同じLinux x64ではZig公式のPyPI版を先に試す。
// https://pypi.org/project/ziglang/0.17.1/#files
const wheel = {
  url: 'https://files.pythonhosted.org/packages/59/e3/2a34676370a11c36b7cd04ffb2439c1089c0530cf4b01408c77cf7f8d9c3/ziglang-0.17.1-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64.whl',
  sha256: 'ea6cc5d87b033cf0aedfbc8f9549a908cae6c50ac31f1698188fa48a74524b54',
}
const os = { linux: 'linux', win32: 'windows', darwin: 'macos' }[
  process.platform
]
const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch]
const target = arch + '-' + os
if (!checksums[target])
  throw new Error(
    'Unsupported Zig host: ' + process.platform + '/' + process.arch,
  )
const name = `zig-${target}-${version}`
const cache = join('node_modules', '.cache')
const binary = join(cache, name, os === 'windows' ? 'zig.exe' : 'zig')

function verify(archive, sha256) {
  const actual = createHash('sha256').update(readFileSync(archive)).digest('hex')
  if (actual !== sha256) throw new Error('Zig SHA-256 mismatch: ' + archive)
}

function install() {
  mkdirSync(cache, { recursive: true })
  const tmp = mkdtempSync(join(cache, 'zig-'))
  const file = name + (os === 'windows' ? '.zip' : '.tar.xz')
  const archive = join(tmp, file)
  const download = (url) =>
    execFileSync('curl', ['-fsSL', '--max-time', '120', '-o', archive, url], {
      stdio: 'inherit',
    })
  try {
    if (target === 'x86_64-linux')
      try {
        download(wheel.url)
        verify(archive, wheel.sha256)
        execFileSync('unzip', ['-q', archive, 'ziglang/*', '-d', tmp], {
          stdio: 'inherit',
        })
        chmodSync(join(tmp, 'ziglang', 'zig'), 0o755)
        renameSync(join(tmp, 'ziglang'), join(cache, name))
        return
      } catch (error) {
        console.warn('PyPI版を使えないため公式サイトから取得します:', error.message)
      }
    try {
      download(`https://ziglang.org/download/${version}/${file}`)
    } catch {
      // https://ziglang.org/download/community-mirrors.txt
      download('https://pkg.hexops.org/zig/' + file)
    }
    verify(archive, checksums[target])
    execFileSync('tar', ['-xf', archive, '-C', tmp], { stdio: 'inherit' })
    renameSync(join(tmp, name), join(cache, name))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (!existsSync(binary)) install()
if (execFileSync(binary, ['version'], { encoding: 'utf8' }).trim() !== version)
  throw new Error('Zig version mismatch')
console.log('Zig', version, target)
execFileSync(binary, process.argv.slice(2), { stdio: 'inherit' })
