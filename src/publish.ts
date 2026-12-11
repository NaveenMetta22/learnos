import type { Stroke } from './types.ts'
import { cleanUrl } from './studypack.ts'

// One self-contained web page of the learner's own book: inline CSS, no scripts, no external requests.
export interface PubPart { heading: string; meta?: string; paras: string[]; sources?: { title: string; url: string }[]; sketches?: Stroke[][] }

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const num = (n: unknown, lo: number, hi: number) => (typeof n === 'number' && isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo)

export function strokesToSvg(strokes: Stroke[]): string {
  const W = 1000, H = 600
  const paths = strokes.filter((s) => Array.isArray(s.pts) && s.pts.length).map((s) => {
    const d = s.pts.map((p, i) => `${i ? 'L' : 'M'}${(num(p[0], 0, 1) * W).toFixed(1)} ${(num(p[1], 0, 1) * H).toFixed(1)}`).join('')
    return `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${num(s.w, 1, 12).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="A sketch">${paths.join('')}</svg>`
}

export function buildHtml(title: string, subtitle: string, parts: PubPart[]): string {
  const body = parts.map((p) => {
    const paras = p.paras.filter(Boolean).map((t) => `<p>${esc(t).replace(/\n+/g, '<br>')}</p>`).join('')
    const src = (p.sources ?? []).flatMap((s) => { const u = cleanUrl(s.url); return u ? [`<li><a href="${esc(u)}" rel="noopener nofollow">${esc(s.title || u)}</a></li>`] : [] })
    const sk = (p.sketches ?? []).filter((s) => s.length).map((s) => `<figure>${strokesToSvg(s)}</figure>`).join('')
    return `<section><h2>${esc(p.heading)}</h2>${p.meta ? `<p class="m">${esc(p.meta)}</p>` : ''}${paras}${sk}${src.length ? `<p class="m">Sources</p><ul>${src.join('')}</ul>` : ''}</section>`
  }).join('\n')
  const css = 'body{font:17px/1.6 Georgia,serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#222;background:#fff}h1{font-size:1.8rem}h2{font-size:1.3rem;margin-top:2rem;border-top:1px solid #222;padding-top:1rem}.m{color:#555;font-size:.9rem}a{color:#222}svg{width:100%;height:auto;border:1px solid #222;color:#222}figure{margin:1rem 0}footer{margin-top:3rem;color:#555;font-size:.85rem}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}a,svg{color:#eee}h2,svg{border-color:#eee}.m,footer{color:#aaa}}'
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(title)}</title><style>${css}</style></head><body><h1>${esc(title)}</h1><p class="m">${esc(subtitle)}</p>\n${body}\n<footer>Written by the learner in their own words with LearnOS.</footer></body></html>\n`
}
