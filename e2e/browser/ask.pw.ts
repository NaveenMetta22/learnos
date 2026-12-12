// Ask-instead-of-guess in a real browser: the model asks first, the learner says "not sure", the plan shows the assumption.
import { expect, test } from '@playwright/test'
import { bodies, fake, setup } from './fake.ts'

let outlines = 0
test.beforeEach(async ({ page }) => {
  bodies.length = 0; outlines = 0; fake.tweak = undefined
  fake.tweak = (kind, json) => {
    if (kind !== 'outline') return json
    return outlines++ === 0
      ? { ok: true, concepts: [], questions: [{ id: 'level', ask: 'What level is this for?', why: 'Mercury has several meanings', options: ['School', 'University'], freeText: false }] }
      : { ...json, assumed: [{ id: 'level', choice: 'First-year university' }] }
  }
  await setup(page)
})
test.afterEach(() => { fake.tweak = undefined })

test('ask, answer "not sure", plan shows the assumption, survives reload', async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Say it in your own words: level, subject, place, topic').fill('Mercury')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByText('What level is this for?')).toBeVisible({ timeout: 30_000 })
  const n = bodies.length
  await dlg.getByRole('radio', { name: 'Not sure, use your best judgement' }).check({ force: true })
  await dlg.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: /Mercury/ }).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/Assumption:/).first()).toContainText('First-year university')
  for (const b of bodies.slice(n)) expect(b).not.toContain('"asks"')
  await page.reload()
  await expect(page.getByText(/Assumption:/).first()).toContainText('First-year university', { timeout: 15_000 })
})
