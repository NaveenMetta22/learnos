import { useEffect, useState } from 'react'
import { HOSTED } from '../keys.ts'
import { clearSyncNotice, eraseThisDevice, keepAndReupload, keepThisDevice, onErasedElsewhere, onNewerOnDisk, onSaveError, onSyncNotice, takeDiskCopy } from '../localdata.ts'

// Shown on every screen: a failed or skipped save, a sync that just happened, and (only when a protected copy cannot be opened automatically) the 'load newer?' question. Local mode: shown when another device (for example the laptop, seen from a tablet) saved newer progress to the shared copy on the computer.
export default function DiskNotice({ newerToo = true, errors = true, sync = true }: { newerToo?: boolean; errors?: boolean; sync?: boolean }) {
  const [newer, setNewer] = useState('')
  const [err, setErr] = useState('')
  const [saveErr, setSaveErr] = useState('')
  const [synced, setSynced] = useState('')
  useEffect(() => (HOSTED ? undefined : onSyncNotice(setSynced)), [])
  useEffect(() => (HOSTED ? undefined : onNewerOnDisk(setNewer)), [])
  useEffect(() => (HOSTED ? undefined : onSaveError(setSaveErr)), [])
  const [erased, setErased] = useState(false)
  useEffect(() => (HOSTED ? undefined : onErasedElsewhere(setErased)), [])
  if (erased && errors) return ( // the computer's copy was erased from another device: never re-upload without asking
    <div className="notice err" role="alert">
      <p>The copy saved on this computer was erased from another device. Erase this device too, or keep this device's data and save it to the computer again?</p>
      <div className="row">
        <button onClick={() => { eraseThisDevice().catch((e) => setErr(e.message)) }}>Erase this device too</button>
        <button className="primary" onClick={() => { keepAndReupload().catch((e) => setErr(e.message)) }}>Keep and save again</button>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
  if (!newer || !newerToo) return (
    <>
      {synced && sync && <div className="notice" role="status"><p>{synced}</p><div className="row"><button onClick={clearSyncNotice}>Dismiss</button></div></div>}
      {saveErr && errors && <div className="notice err" role="alert"><p>{saveErr}</p></div>}
    </>
  )
  return (
    <div className="notice" role="status">
      <p>Newer progress was saved from another device, and this device could not open it by itself. Load it?</p>
      <div className="row">
        <button className="primary" onClick={() => takeDiskCopy().catch((e) => setErr(e.message))}>Load</button>
        <button onClick={keepThisDevice}>Keep this device's</button>
      </div>
      <p className="muted small">Load replaces the progress in this browser with the saved copy. Keeping this device's replaces the saved copy at the next save.</p>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
}
