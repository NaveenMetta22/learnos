// Height (px from the top of a topic) that the dark part of its single left line reaches:
// all steps passed = the full length; otherwise down to the centre of the last passed step's row; none passed = the title block.
export function lineEnd(titleH: number, rows: { top: number; height: number }[], passed: boolean[], total: number): number {
  if (passed.length > 0 && passed.every(Boolean)) return total
  const last = passed.lastIndexOf(true)
  const row = rows[last]
  return last < 0 || !row ? titleH : row.top + row.height / 2
}
