import { describe, it, expect } from 'vitest'
import { byScore, worklist, pending, pct, route } from './shared'
import { patientPath } from './Explorer'
import type { Row } from './types'
describe('queue rules', () => {
  it('orders low scores before high and suppressed cases', () => {
    const rows = [null, 0.1, 0.06, 0].map((probability, id) => ({ probability, id }) as Row)
    expect(rows.sort(byScore).map((r) => r.id)).toEqual([3, 2, 1, 0])
  })
  it('restricts reviews to test and intake', () => {
    expect(['gap', 'training', 'test', 'intake'].map((split) => worklist({ split } as Row))).toEqual([
      false,
      false,
      true,
      true,
    ])
    expect(pending({ status: 'Need information' } as Row)).toBe(true)
    expect(pending({ status: 'Patient declined' } as Row)).toBe(false)
    expect(route({ owner: null, linked: false } as Row)).toBe('Missing link')
  })
  it('keeps an unavailable estimate distinct from zero', () => {
    expect(pct(null)).toBe('—')
    expect(pct(0, 2)).toBe('0.00%')
    expect(pct(0.069833, 2)).toBe('6.98%')
  })
  it('draws only the active path through splits', () => {
    const n = { n: 5, id: 0, value: 0, active: true }
    expect(
      patientPath({
        ...n,
        children: [
          { ...n, id: 1, active: false },
          { ...n, id: 2 },
        ],
      }).map((a) => a.id),
    ).toEqual([0, 2])
  })
})
