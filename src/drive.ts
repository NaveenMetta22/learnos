// Google Drive backup: client only. The token lives in memory and is gone on reload.
const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '') as string
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const NAME = 'learnos-backup.json'
const API = 'https://www.googleapis.com'

export const driveReady = () => CLIENT_ID.trim() !== ''

let token = ''
let expires = 0

// Multipart/related body: metadata part, then the JSON file part.
export function multipartBody(meta: object, json: string, boundary: string): string {
  return `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\ncontent-type: application/json\r\n\r\n${json}\r\n--${boundary}--`
}

function loadGis(): Promise<void> {
  const w = window as any
  if (w.google?.accounts?.oauth2) return Promise.resolve()
  return new Promise((ok, no) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.onload = () => ok()
    s.onerror = () => no(new Error('Could not load Google sign-in. Check your connection.'))
    document.head.appendChild(s)
  })
}

export async function connect(): Promise<void> {
  if (!driveReady()) throw new Error('Google sign-in is not set up on this copy yet.')
  await loadGis()
  token = await new Promise<string>((ok, no) => {
    const c = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r: any) => (r.access_token ? (expires = Date.now() + (Number(r.expires_in) || 3000) * 1000, ok(r.access_token)) : no(new Error('Google sign-in was not completed.'))),
      error_callback: () => no(new Error('Google sign-in was not completed.')),
    })
    c.requestAccessToken()
  })
}

async function authed(url: string, init: RequestInit = {}): Promise<Response> {
  if (!token || Date.now() > expires - 60_000) await connect()
  const r = await fetch(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error('Google Drive did not accept the request. Try again.')
  return r
}

async function find(): Promise<{ id: string; modifiedTime: string } | null> {
  const q = encodeURIComponent(`name='${NAME}'`)
  const r = await authed(`${API}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=1`)
  return (await r.json()).files?.[0] ?? null
}

export async function upload(backupJson: string): Promise<void> {
  const old = await find()
  const b = 'learnos' + Math.random().toString(36).slice(2)
  const meta = old ? {} : { name: NAME, parents: ['appDataFolder'] }
  await authed(`${API}/upload/drive/v3/files${old ? '/' + old.id : ''}?uploadType=multipart`, {
    method: old ? 'PATCH' : 'POST',
    headers: { 'content-type': `multipart/related; boundary=${b}` },
    body: multipartBody(meta, backupJson, b),
  })
}

export async function download(): Promise<string> {
  const f = await find()
  if (!f) throw new Error('There is no backup in your Google Drive yet.')
  return (await authed(`${API}/drive/v3/files/${f.id}?alt=media`)).text()
}

export async function lastModified(): Promise<Date | null> {
  const f = await find()
  return f ? new Date(f.modifiedTime) : null
}
