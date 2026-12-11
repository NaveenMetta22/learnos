// What goes into a bug report: the error message, app version, browser and view name. Never notes, answers or keys.
declare const __APP_VERSION__: string | undefined
export const appVersion = (): string => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'unknown')

let viewName = 'unknown'
export const setCrashView = (n: string) => { viewName = n }
export const getCrashView = () => viewName

/** The message is shown to the learner only when it is a plain user-facing ApiError message (has a string code). */
export function friendly(e: unknown): string {
  if (e instanceof Error && typeof (e as { code?: unknown }).code === 'string' && e.message.length < 200) return e.message
  return 'This screen hit a problem. Your saved courses and progress are not affected.'
}

export function reportText(e: unknown, view: string, ua: string, version: string): string {
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300)
  return ['learnos bug report', `Error: ${msg}`, `Version: ${version}`, `View: ${view}`, `Browser: ${ua}`].join('\n')
}
