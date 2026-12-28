// node scripts/city-bench.mjs world.json [world.json ...]
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const dir = await mkdtemp(join(tmpdir(), 'city215-'))
const chrome = process.env.CHROME || 'google-chrome'
try {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: dir,
      emptyOutDir: false,
      lib: {
        entry: 'scripts/city-view.tsx',
        name: 'view',
        formats: ['iife'],
        fileName: () => 'view.js',
        cssFileName: 'view',
      },
    },
  })
  for (const path of process.argv.slice(2)) {
    const raw = await readFile(path, 'utf8')
    const input = JSON.parse(raw)
    const { chronicle, bases, ships, movementHistory } = input.world ?? input
    if (!Array.isArray(chronicle)) throw new Error('Missing chronicle')
    const data = JSON.stringify({
      chronicle,
      bases,
      ships,
      movementHistory,
    }).replaceAll('<', '\\u003c')
    const page = join(dir, 'index.html')
    await writeFile(
      page,
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="view.css"><div id="root" class="an"></div><script id="world" type="application/json">' +
        data +
        '</script><script src="view.js"></script>',
    )
    for (const mode of ['journal', 'city']) {
      const html = execFileSync(
        chrome,
        [
          '--headless',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-networking',
          '--enable-precise-memory-info',
          '--window-size=1280,960',
          '--user-data-dir=' + join(dir, 'profile'),
          '--dump-dom',
          pathToFileURL(page).href + '#' + mode,
        ],
        {
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          timeout: 120000,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      const match = html.match(/CITY215 (\{[^<]+\})/)
      if (!match) throw new Error('No result for ' + mode)
      console.log('CITY215', path, Buffer.byteLength(raw), match[1])
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
