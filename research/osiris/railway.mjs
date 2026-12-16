// Private Railway worker. Leave the dashboard on loopback, even if PORT is set.
import { chownSync, chmodSync, mkdirSync, readFileSync, realpathSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function validate(env, mounts) {
  if (env.RAILWAY_GIT_BRANCH !== 'research/osiris-observations')
    throw Error('Expected the EAE research branch')
  if (env.RAILWAY_PUBLIC_DOMAIN || env.RAILWAY_TCP_PROXY_DOMAIN)
    throw Error('Remove external networking before running this private service')
  if (env.RAILWAY_VOLUME_MOUNT_PATH !== '/data' ||
      !mounts.split('\n').some(line => line.split(' ')[4] === '/data'))
    throw Error('A dedicated persistent volume at /data is required')
}

export function prepare(home) {
  const dir = join(home, '.eae-observations')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (realpathSync(dir) !== dir) throw Error('Unexpected volume path')
  if (process.getuid() === 0) {
    chownSync(dir, 1000, 1000)
    process.setgroups([])
    process.setgid(1000)
    process.setuid(1000)
  }
  chmodSync(dir, 0o700)
  process.env.HOME = home
  const space = statfsSync(dir)
  if (space.bavail * space.bsize < 64 * 1024 ** 2) throw Error('Insufficient volume space')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  validate(process.env, readFileSync('/proc/self/mountinfo', 'utf8'))
  prepare('/data')
  await import('./start.mjs')
}
