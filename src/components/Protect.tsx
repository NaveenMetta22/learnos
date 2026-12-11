import { useState } from 'react'
import { canProtect, changePassphrase, isUnlocked, protectionOn, setup, turnOff, unlock } from '../protect.ts'
import { allowPlainOnce, saveToDisk } from '../localdata.ts'

// Settings block for the optional passphrase. The passphrase is only ever used in this browser.
export function Protect() {
  const [on, setOn] = useState(protectionOn())
  const [open, setOpen] = useState(isUnlocked())
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [cur, setCur] = useState('')
  const [code, setCode] = useState('')
  const [saved, setSaved] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); setMsg(''); try { await f() } catch (e: any) { setErr(e.message) } finally { setBusy(false) } }
  const clear = () => { setP1(''); setP2(''); setCur('') }
  const turnOn = () => run(async () => {
    if (p1 !== p2) throw new Error('The two passphrases are not the same.')
    setCode(await setup(p1)); setOn(true); setOpen(true); setSaved(false); clear(); await saveToDisk()
  })
  const unlockNow = () => run(async () => { await unlock(cur); setOpen(true); clear(); await saveToDisk(); setMsg('Unlocked for this session.') })
  const change = () => run(async () => {
    if (p1 !== p2) throw new Error('The two new passphrases are not the same.')
    await changePassphrase(cur, p1); clear(); await saveToDisk(); setMsg('Passphrase changed. Your recovery code still works.')
  })
  const off = () => run(async () => { await unlock(cur); turnOff(); allowPlainOnce(); setOn(false); setOpen(false); setCode(''); clear(); await saveToDisk(); setMsg('Protection is off. New copies are saved as plain files.') })
  const pw = (id: string, label: string, v: string, set: (s: string) => void) => (<><label className="lbl" htmlFor={id}>{label}</label><input id={id} type="password" autoComplete="off" value={v} onChange={(e) => set(e.target.value)} /></>)
  return (
    <>
      <h3 className="shelfh">Protect my saved data with a passphrase</h3>
      <p className="muted small">Off by default. When on, the copy saved on this computer, downloaded backup files and Google Drive backups are encrypted with your passphrase. The passphrase never leaves this browser. The data saved in this browser is not encrypted, so anyone using this browser profile can still see the app. There is no app lock in this version.</p>
      {!on && !canProtect() && <p className="err" role="alert">Passphrase protection is not available here. Your browser only allows it on https or on this computer (localhost), not on a plain http address such as a tablet on your home network. Turn it on from this computer instead.</p>}
      {!on && canProtect() && (
        <>
          {pw('pp1', 'New passphrase (at least 8 characters)', p1, setP1)}
          {pw('pp2', 'Repeat the passphrase', p2, setP2)}
          <div className="row"><button disabled={busy || p1.length < 8} onClick={turnOn}>Turn on protection</button></div>
        </>
      )}
      {on && code && (
        <div role="alert">
          <p className="small">Your recovery code, shown once. Write it down and keep it somewhere safe:</p>
          <p><code>{code}</code></p>
          <p className="err">If you lose both your passphrase and this recovery code, your saved copy cannot be recovered.</p>
          <label className="small"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my recovery code</label>
          <div className="row"><button disabled={!saved} onClick={() => setCode('')}>Done</button></div>
        </div>
      )}
      {on && !code && (
        <>
          <p className="small">{open ? 'Protection is on and unlocked for this session.' : 'Protection is on. Enter your passphrase once to keep saving this session; until then the protected copy is left as it is.'}</p>
          {pw('ppc', open ? 'Current passphrase or recovery code (to change or turn off)' : 'Passphrase or recovery code', cur, setCur)}
          <div className="row">
            {!open && <button disabled={busy || !cur} onClick={unlockNow}>Unlock</button>}
            <button disabled={busy || !cur} onClick={off}>Turn off protection</button>
          </div>
          {pw('ppn', 'New passphrase (to change it)', p1, setP1)}
          {pw('ppn2', 'Repeat the new passphrase', p2, setP2)}
          <div className="row"><button disabled={busy || !cur || p1.length < 8} onClick={change}>Change passphrase</button></div>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {msg && <p className="small" role="status">{msg}</p>}
    </>
  )
}
