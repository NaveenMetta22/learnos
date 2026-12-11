// One thin line through a topic's steps: a dot per step, filled when passed. Plain markup, one colour.
export default function Steps({ steps }: { steps: { label: string; done: boolean }[] }) {
  const n = steps.filter((s) => s.done).length
  return (
    <ol className="steps" role="group" aria-label={`${n} of ${steps.length} steps passed`}>
      {steps.map((s, i) => (
        <li key={i} className={s.done ? 'on' : ''} title={s.label}><span className="sr">{`Step ${i + 1} of ${steps.length}, ${s.label}: ${s.done ? 'passed' : 'not yet'}`}</span></li>
      ))}
    </ol>
  )
}
