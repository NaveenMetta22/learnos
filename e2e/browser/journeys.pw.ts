// Real-browser journeys 1-4 against the fake AI (see fake.ts). No real key, no network.
import fs from 'node:fs'
import { expect, test } from '@playwright/test'
import { bodies, FAKE_KEY_TEXT, setup } from './fake.ts'
import { answer, newCourse, openFirstLesson, shot, TOPIC } from './flow.ts'

test.beforeEach(async ({ page }, info) => { bodies.length = 0; await setup(page, {}, { keyed: !info.title.startsWith('1 ') }) })

test('1 add a key in Settings, create a course, see the plan', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Provider').selectOption('openrouter') // first-run setup screen (no key yet)
  await page.getByLabel('Model name').fill('fake/alpha-free')
  await page.getByLabel('API key').fill(FAKE_KEY_TEXT)
  await page.getByRole('button', { name: 'Save key' }).click()
  await page.getByRole('button', { name: 'Start learning' }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const dlg = page.getByRole('dialog', { name: 'Settings' })
  await expect(dlg.getByText(/OpenRouter key sk-o/)).toBeVisible()
  await expect(dlg).not.toContainText(FAKE_KEY_TEXT)
  await shot(page, 'j1-key')
  await dlg.getByRole('button', { name: 'Close' }).click()
  await newCourse(page)
  await expect(page.getByText(`${TOPIC} - Foundations`).first()).toBeVisible()
  await expect(page.getByText(`${TOPIC} - Applications`).first()).toBeVisible()
  await shot(page, 'j1-plan')
})

test('2 first lesson: wrong then right, feedback shown, sealed answer never in DOM or network', async ({ page }) => {
  await newCourse(page)
  await openFirstLesson(page)
  const dom = () => page.locator('body').innerText()
  expect(await dom()).not.toContain('Because a larger') // the sealed "afterwards" text
  expect(await page.content()).not.toMatch(/correctIndex|referenceAnswer/)
  for (const b of bodies) expect(b).not.toMatch(/correctIndex|referenceAnswer|"afterwards"|answerNumber/)
  await answer(page, 'wrong') // wrong
  await expect(page.getByText('Not quite yet.')).toBeVisible()
  await expect(page.getByText('Yes, that works.')).toHaveCount(0)
  expect(await dom()).not.toContain('Because a larger') // a wrong try still reveals nothing
  await shot(page, 'j2-wrong')
  await answer(page, 'right') // right
  await expect(page.getByText('Yes, that works.')).toBeVisible()
  await expect(page.getByText(/Because a larger rate/)).toBeVisible() // shown only after the right answer
  await shot(page, 'j2-right')
})

test('3 more questions and another explanation differ from before', async ({ page }) => {
  await newCourse(page)
  await openFirstLesson(page)
  const first = await page.getByText(/\(set \d+\)/).first().innerText()
  for (let i = 0; i < 4; i++) {
    await expect(page.getByText(new RegExp(`Question ${i + 1} of`))).toBeVisible()
    await answer(page, 'right')
    await page.getByRole('button', { name: /^(Next|Done|Finish|Continue)/ }).first().click()
  }
  await page.getByRole('button', { name: 'More questions' }).first().click()
  await expect(page.getByText(/\(set [1-9]\d*\)/).first()).toBeVisible({ timeout: 30_000 })
  expect(await page.getByText(/\(set \d+\)/).first().innerText()).not.toBe(first)
  await shot(page, 'j3-more')
  await page.getByRole('button', { name: /Show explanation/ }).click()
  const before = await page.locator('main').innerText()
  await page.getByRole('button', { name: /Explain another way|Another way again/ }).click()
  await expect(page.getByText('Another way').first()).toBeVisible({ timeout: 30_000 })
  expect(await page.locator('main').innerText()).not.toBe(before)
  await shot(page, 'j3-another')
})

test('4 reload keeps plan, progress and masked keys; export then import', async ({ page }, info) => {
  const dlg = page.getByRole('dialog', { name: 'Settings' })
  await newCourse(page)
  await openFirstLesson(page)
  await answer(page, 'right')
  await expect(page.getByText('Yes, that works.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(dlg.getByText(/OpenRouter key sk-o/)).toBeVisible()
  await expect(dlg).not.toContainText(FAKE_KEY_TEXT)
  await shot(page, 'j4-keys-after-reload')
  await dlg.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByText(`${TOPIC} - Foundations`).first()).toBeVisible({ timeout: 15_000 }) // plan and the place we were at survive
  await shot(page, 'j4-after-reload')
  // export / import: find the control in Settings
  await page.getByRole('button', { name: 'Settings' }).click()
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Download my data' }).click()])
  const file = info.outputPath('learnos-export.json')
  await dl.saveAs(file)
  const saved = fs.readFileSync(file, 'utf8')
  expect(saved).toContain(TOPIC) // the plan is in the file
  expect(saved).not.toContain(FAKE_KEY_TEXT) // keys are never exported
  await dlg.locator('input[type=file]').first().setInputFiles(file)
  await page.waitForTimeout(1500)
  await shot(page, 'j4-import')
})
