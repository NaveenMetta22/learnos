import { describe, expect, it } from 'vitest'
import { splitParts } from './richparts.ts'

describe('splitParts', () => {
  it('keeps parts that already have blank lines', () => expect(splitParts('**What it is** A.\n\n**Why** B.')).toEqual(['**What it is** A.', '**Why** B.']))
  it('splits parts run together on one line or separated by one newline', () => {
    expect(splitParts('**What it is** A thing. **Why it happens** Because. **How it works** Like so.')).toEqual(['**What it is** A thing.', '**Why it happens** Because.', '**How it works** Like so.'])
    expect(splitParts('**One** x\n**Two** y')).toEqual(['**One** x', '**Two** y'])
  })
  it('leaves bold inside a sentence alone', () => expect(splitParts('It is **very** big.')).toEqual(['It is **very** big.']))
})
