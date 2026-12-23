import {
  cpSync,
  existsSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs'
import {
  prepareCodexBinary,
  codexAssetInfo,
} from '../desktop/codex-bootstrap.mjs'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
const source = resolve(process.argv[2] || 'portable')
const output = resolve('out/installer')
const payload = join(output, 'payload')
mkdirSync(output, { recursive: true })
if (existsSync(payload))
  throw Error('Start with a clean out/installer directory.')
cpSync(source, payload, {
  recursive: true,
  filter: (p) => !/(Start-.*\.cmd|check-munito\.mjs|READ-ME\.txt)$/i.test(p),
})
cpSync('ravero/installer.nsi', join(output, 'installer.nsi'))
// Include only the official, verified x64 CLI. Login needs no separate download.
const userDataDir = join(payload, 'resources', 'codex')
mkdirSync(userDataDir, { recursive: true })
if (process.platform === 'win32') {
  await prepareCodexBinary({ userDataDir })
} else {
  const archive = process.env.RAVERO_CLI_ARCHIVE
  const asset = codexAssetInfo('win32', 'x64')
  if (
    createHash('sha256').update(readFileSync(archive)).digest('hex') !==
    asset.sha256
  )
    throw Error('Unexpected Codex archive')
  const dir = join(userDataDir, 'bin')
  mkdirSync(dir)
  const name = asset.file.slice(0, -4)
  execFileSync('unzip', ['-q', archive, name, '-d', dir])
  const { renameSync } = await import('node:fs')
  renameSync(join(dir, name), join(dir, 'codex.exe'))
}
cpSync('ravero/Codex-NOTICE.txt', join(userDataDir, 'NOTICE.txt'))
cpSync('LICENSE', join(userDataDir, 'LICENSE.txt'))
const remove = []
function visit(dir) {
  for (const entry of readdirSync(join(payload, dir), {
    withFileTypes: true,
  })) {
    const name = join(dir, entry.name)
    const path = name.replaceAll('/', '\\').replaceAll('$', '$$$$')
    if (entry.isDirectory()) visit(name)
    remove.push(
      (entry.isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR\\' + path + '"',
    )
  }
}
visit('')
writeFileSync(join(output, 'remove.nsh'), remove.join('\r\n'))
const binary = process.env.MAKENSIS || 'makensis'
execFileSync(
  binary,
  [process.platform === 'win32' ? '/V2' : '-V2', 'installer.nsi'],
  { cwd: output, stdio: 'inherit' },
)
