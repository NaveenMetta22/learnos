// Journey 5 at 768x1024: layout, touch sizes, the Rebuild dialog, plus axe. Fake AI, no real key.
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { setup } from './fake.ts'
import { newCourse, openFirstLesson, shot } from './flow.ts'

test.beforeEach(async ({ page }) => { await setup(page) })

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
// Every visible, enabled-looking control that is not an inline text link, with its box.
const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, select, textarea, input:not([type=radio]):not([type=checkbox]):not([type=file]):not([type=hidden])')]
  .filter((e) => e.offsetParent && !e.classList.contains('link') && !e.closest('[hidden]'))
  .map((e) => ({ n: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40), h: Math.round(e.getBoundingClientRect().height) }))
  .filter((x) => x.h < 44))
const axeRun = async (page: Page) => {
  await page.addScriptTag({ path: path.resolve('node_modules/axe-core/axe.min.js') })
  return page.evaluate(async () => (await (window as any).axe.run(document, { resultTypes: ['violations'] })).violations.map((v: any) => `${v.id} (${v.impact}): ${v.nodes.length} e.g. ${v.nodes[0].target.join(' ')}`))
}

test('5a home: no trace link, no side scroll, no axe criticals', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('What do you want to learn?').first()).toBeVisible()
  await expect(page.getByText(/trace an everyday/i)).toHaveCount(0)
  await expect(page.getByRole('link', { name: /trace/i })).toHaveCount(0)
  expect(await noSideScroll(page)).toBe(true)
  await shot(page, 'j5-home')
  const v = await axeRun(page)
  fs.mkdirSync('test-results', { recursive: true }); fs.writeFileSync('test-results/axe-home.txt', v.join('\n'))
  expect(v.filter((x) => /\((critical|serious)\)/.test(x)), v.join('; ')).toEqual([])
})

test('5b course and lesson: no side scroll, radios 16px and alike', async ({ page }) => {
  await newCourse(page)
  expect(await noSideScroll(page)).toBe(true)
  await shot(page, 'j5-course')
  await openFirstLesson(page)
  expect(await noSideScroll(page)).toBe(true)
  await shot(page, 'j5-lesson')
  const radios = await page.locator('input[type=radio]:visible').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}` }))
  expect(radios.length).toBeGreaterThan(1)
  expect(new Set(radios).size, radios.join(',')).toBe(1)
  expect(radios[0]).toBe('16x16')
})

// Real bug (not fixed here): axe "listitem" (serious) on 7 nodes of the lesson page (li outside a list) and no h1 on that view. Evidence: test-results/axe-lesson.txt.
test('5b3 lesson page has no serious axe violations', async ({ page }) => {
  await newCourse(page)
  await openFirstLesson(page)
  const v = await axeRun(page)
  fs.writeFileSync('test-results/axe-lesson.txt', v.join('\n'))
  expect(v.filter((x) => /\((critical|serious)\)/.test(x)), v.join('; ')).toEqual([])
})

// Real bug (not fixed here): top bar Search/Archive/Focus 36px, dock buttons 40px, "Hide contents" 28px, contents "Show what..." toggles 40px at 768px. Evidence: test-results/small-controls.txt.
test('5b2 course and lesson controls are >= 44px tall', async ({ page }) => {
  await newCourse(page)
  const course = await small(page)
  await openFirstLesson(page)
  const all = [...course, ...(await small(page))]
  fs.writeFileSync('test-results/small-controls.txt', [...new Set(all.map((x) => `${x.n} ${x.h}px`))].join('\n'))
  expect(all, JSON.stringify(all)).toEqual([])
})

test('5c Rebuild this course dialog: opens, traps focus, Escape closes, focus returns', async ({ page }) => {
  await newCourse(page)
  const btn = page.getByRole('button', { name: 'Rebuild this course' })
  await btn.click()
  const dlg = page.getByRole('dialog', { name: 'Rebuild this course' })
  await expect(dlg).toBeVisible()
  await shot(page, 'j5-rebuild')
  // a native modal dialog makes the page inert: focus may leave for the browser's own UI (body), never for the page behind
  const inside = () => page.evaluate(() => { const a = document.activeElement; return !a || a === document.body || !!a.closest('dialog[open]') })
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); expect(await inside(), `Tab ${i + 1}`).toBe(true) }
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Shift+Tab'); expect(await inside(), `Shift+Tab ${i + 1}`).toBe(true) }
  await page.keyboard.press('Escape')
  await expect(dlg).toHaveCount(0)
  await expect(btn).toBeFocused()
})
