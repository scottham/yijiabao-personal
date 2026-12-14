import { expect, test } from '@playwright/test'

test('local archive serves only the selected version and public UI assets', async ({ request }) => {
  const catalog = await request.get('/api/v1/catalog')
  expect(catalog.headers()['cache-control']).toBe('private, no-store')
  const { funds, version } = await catalog.json()
  expect(funds).toHaveLength(4)
  expect(funds[0].demo).toBe(true)
  expect(funds[0].rows).toHaveLength(260)
  for (const path of ['/data.json', '/minutes.json', '/api/v1/premiums', '/.yjb/demo/data.json']) {
    expect((await request.get(path)).status()).toBe(404)
  }
  const url = '/api/v1/series?interval=1d&codes='
  expect((await request.get(url + '000000')).status()).toBe(404)
  expect((await request.get(url + '900001&version=' + (version + 1))).status()).toBe(409)
  const last = (await (await request.get('/api/v1/live')).json()).data['900001']
  expect(last.rows).toHaveLength(240)
  const daily = (await (await request.get(url + '900001')).json()).data['900001'][last.date]
  expect(daily[4]).toBe(
    last.rows.reduce((sum: number, row: { volume: number }) => sum + row.volume, 0),
  )
})

test('demo loads, computes a two-fund spread, switches periods and exports locally', async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = []
  page.on('pageerror', (error) => unexpected.push(error.message))
  page.on('request', (r) => {
    if (r.url().startsWith('http') && new URL(r.url()).origin !== baseURL) unexpected.push(r.url())
  })
  await page.goto('/')
  await expect(page.locator('#fundRows tr')).toHaveCount(4)
  await expect(page.locator('.chart-pane')).toHaveCount(4)
  await expect(page.locator('.hud-stamp').first()).toContainText('2025-12-12')
  await expect(page.getByText('YJB · 模拟')).toBeVisible()
  await page.locator('[data-layout-btn="1x1"]').click()
  const pane = page.locator('.chart-pane')
  await pane.locator('.pane-formula').click()
  await page.locator('#formulaForm textarea').fill('900001.close - 900002.close')
  await page.locator('#formulaForm [name=name]').fill('价差')
  await page.locator('#formulaForm .apply').click()
  await expect(pane.locator('.formula-heading small')).toHaveText('900001 / 900002')
  await pane.locator('.pane-period-sel').selectOption('5')
  await expect(pane.locator('.hud-stamp')).toContainText('15:00')
  await page.locator('#languageSelect').selectOption('en')
  await expect(page.getByText('YJB · Demo')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.locator('#export').click()
  expect((await download).suggestedFilename()).toMatch(/\.csv$/)
  expect(unexpected).toEqual([])
})
