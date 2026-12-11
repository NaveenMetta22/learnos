import type { NextFunction, Request, Response } from 'express'

// Last-resort Express error handler. Never sends a stack or an internal message, whatever NODE_ENV is; the detail goes to the console only.
export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  const e = err as { status?: number; statusCode?: number; type?: string; stack?: string } | null
  console.error('server error:', (e && e.stack) || err)
  if (res.headersSent) return void next(err)
  const status = e?.status ?? e?.statusCode
  const bad = status === 400 || e?.type === 'entity.parse.failed'
  const url = req.originalUrl ?? req.url ?? ''
  const api = url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
  if (bad) {
    if (api) res.status(400).json({ error: 'Bad request body', code: 'BAD_BODY' })
    else res.status(400).type('text/plain').send('Bad request.')
    return
  }
  if (api) res.status(500).json({ error: 'Something went wrong on the server.', code: 'SERVER' })
  else res.status(500).type('text/plain').send('Something went wrong on the server.')
}

// Paths the app shell owns. Anything else without a file extension still gets the shell (so the app can say "Page not found") but with a 404 status.
export function shellStatus(pathname: string): 200 | 404 {
  return pathname === '/' || pathname === '/index.html' ? 200 : 404
}
