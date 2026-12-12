import { expect, type Page } from '@playwright/test'

export const TOPIC = 'Calculus: derivatives for first-year undergraduates'
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: false })

export async function newCourse(page: Page, topic = TOPIC) {
  await page.goto('/')
  await page.getByPlaceholder('Say it in your own words: level, subject, place, topic').fill(topic)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('heading', { name: new RegExp(topic.slice(0, 20)) }).first()).toBeVisible({ timeout: 30_000 })
}

export async function openFirstLesson(page: Page) {
  await page.getByRole('button', { name: 'Start', exact: true }).last().click()
  await page.getByRole('button', { name: 'Start the lesson' }).click()
  await page.getByPlaceholder('Your best guess, in your own words').fill('I think it grows')
  await page.getByRole('button', { name: 'Show me the idea' }).click()
  await page.getByRole('button', { name: 'Got it, try questions' }).click()
  await expect(page.getByText(/Question 1 of/)).toBeVisible()
}

// Answers the item on screen: the multiple-choice option that starts "a larger" (right) or "a smaller" (wrong), or a typed answer for a written item.
export async function answer(page: Page, which: 'right' | 'wrong', check = true) {
  const o = page.getByText(which === 'right' ? /^a larger / : /^a smaller /).first()
  if (await o.count()) await o.click()
  else await page.locator('main textarea').first().fill('Because a larger rate leads to a larger change.')
  if (check) await page.getByRole('button', { name: 'Check' }).click()
}
