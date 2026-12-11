export interface Report { id: string; conceptId: string; courseTitle: string; conceptTitle: string; part: string; text: string; promptVersion: string; model: string; at: number }

export const REPORTS_KEY = 'learnos.reports'
export const MAX_REPORTS = 200

// Pure: append, clip the text to 500 chars, keep the newest 200.
export function addReport(list: Report[], r: Report): Report[] {
  return [...list, { ...r, text: r.text.slice(0, 500) }].slice(-MAX_REPORTS)
}

export function saveReport(r: Omit<Report, 'id' | 'at'>): void {
  let list: Report[] = []
  try { const v = JSON.parse(localStorage.getItem(REPORTS_KEY) || '[]'); if (Array.isArray(v)) list = v } catch { /* start fresh */ }
  const at = Date.now()
  localStorage.setItem(REPORTS_KEY, JSON.stringify(addReport(list, { ...r, id: `${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at })))
}
