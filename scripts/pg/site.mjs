import { cpSync, mkdirSync, rmSync } from 'node:fs'

const site = '.yjb/site'
rmSync(site, { recursive: true, force: true })
mkdirSync(site, { recursive: true })
for (const path of ['index.html', '_next/static', 'brand.svg', 'vendor/LICENSE.txt']) {
  cpSync('out/' + path, site + '/' + path, { recursive: true })
}
