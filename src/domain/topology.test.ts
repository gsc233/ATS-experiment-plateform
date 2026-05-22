import { describe, expect, it } from 'vitest'
import { generateTopology } from './topology'

describe('generateTopology', () => {
  it('creates full-duplex ring links and terminal attachments', () => {
    const topology = generateTopology({
      kind: 'ring',
      switchCount: 4,
      terminalCount: 2,
      erdosProbability: 0.2,
      defaultCapacityMbps: 100,
    })

    expect(topology.nodes).toHaveLength(6)
    expect(topology.links).toHaveLength(12)
    expect(topology.links.every((link) => link.data.duplexId)).toBe(true)
  })

  it('creates line links with generated default capacity', () => {
    const topology = generateTopology({
      kind: 'line',
      switchCount: 4,
      terminalCount: 0,
      erdosProbability: 0,
      defaultCapacityMbps: 1000,
    })

    expect(topology.links).toHaveLength(6)
    expect(topology.links.every((link) => link.data.capacityMbps === 1000)).toBe(true)
  })
})
