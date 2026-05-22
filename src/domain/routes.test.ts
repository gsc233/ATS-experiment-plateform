import { describe, expect, it } from 'vitest'
import { enumerateSimpleRoutes } from './routes'
import type { AtsLink } from './model'

function link(id: string, source: string, target: string): AtsLink {
  return {
    id,
    source,
    target,
    data: {
      label: id,
      capacityMbps: 100,
      priorityLevels: 8,
      propagationDelayMs: 0,
      processingDelayMs: 0,
    },
  }
}

describe('enumerateSimpleRoutes', () => {
  it('lists directed acyclic source-to-target routes', () => {
    const routes = enumerateSimpleRoutes(
      [
        link('direct', 'a', 'd'),
        link('ab', 'a', 'b'),
        link('bd', 'b', 'd'),
        link('bc', 'b', 'c'),
        link('cb', 'c', 'b'),
        link('cd', 'c', 'd'),
      ],
      'a',
      'd',
    )

    expect(routes.map((route) => route.linkIds)).toEqual([
      ['direct'],
      ['ab', 'bd'],
      ['ab', 'bc', 'cd'],
    ])
  })
})
