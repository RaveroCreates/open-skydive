import {
  cpSync,
  existsSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs'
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
