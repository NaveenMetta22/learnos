import { useEffect, useState } from 'react'
import { HOSTED } from '../keys.ts'
import { keepThisDevice, onNewerOnDisk, onSaveError, takeDiskCopy } from '../localdata.ts'

// Only Home and Settings ask the 'load newer?' question (newerToo); everywhere else a failed save is still shown. Local mode: shown when another device (for example the laptop, seen from a tablet) saved newer progress to the shared copy on the computer.
export default function DiskNotice({ newerToo = true, errors = true }: { newerToo?: boolean; errors?: boolean }) {
  const [newer, setNewer] = useState('')
  const [err, setErr] = useState('')
  const [saveErr, setSaveErr] = useState('')
  useEffect(() => (HOSTED ? undefined : onNewerOnDisk(setNewer)), [])
  useEffect(() => (HOSTED ? undefined : onSaveError(setSaveErr)), [])
  if (!newer || !newerToo) return saveErr && errors ? <div className="notice err" role="alert"><p>{saveErr}</p></div> : null
  return (
    <div className="notice" role="status">
      <p>Newer progress was saved from another device. Load it?</p>
      <div className="row">
        <button className="primary" onClick={() => takeDiskCopy().catch((e) => setErr(e.message))}>Load</button>
        <button onClick={keepThisDevice}>Keep this device's</button>
      </div>
      <p className="muted small">Load replaces the progress in this browser with the saved copy. Keeping this device's replaces the saved copy at the next save.</p>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
}
