import { describe, expect, it } from 'vitest'
import { calculateAts } from './ats'
import type { AtsFlow, AtsLink, NetworkNode } from './model'

const nodes: NetworkNode[] = [
  {
    id: 'source',
    type: 'network',
    position: { x: 0, y: 0 },
    data: { kind: 'end-system', label: 'Source' },
  },
  {
    id: 'switch',
    type: 'network',
    position: { x: 200, y: 0 },
    data: { kind: 'switch', label: 'Switch' },
  },
  {
    id: 'target',
    type: 'network',
    position: { x: 400, y: 0 },
    data: { kind: 'end-system', label: 'Target' },
  },
]

function link(id: string, source: string, target: string, capacityMbps = 100): AtsLink {
  return {
    id,
    source,
    target,
    data: {
      label: id,
      capacityMbps,
      priorityLevels: 8,
      propagationDelayMs: 0,
      processingDelayMs: 0,
    },
  }
}

function flow(id: string, pathLinkIds: string[], priority = 1): AtsFlow {
  return {
    id,
    name: id,
    sourceNodeId: 'source',
    targetNodeId: 'target',
    pathLinkIds,
    rateMbps: 1,
    burstBytes: 3000,
    maxFrameBytes: 1500,
    deadlineMs: 10,
    priority,
    priorityOverrides: {},
  }
}

describe('calculateAts', () => {
  it('computes one-hop WCQD and transmission delay', () => {
    const result = calculateAts(nodes, [link('egress', 'source', 'target')], [flow('control', ['egress'])])
    const calculated = result.flowResults.control

    expect(calculated.status).toBe('feasible')
    expect(calculated.hops[0]?.queueDelayMs).toBeCloseTo(0.24)
    expect(calculated.hops[0]?.transmissionDelayMs).toBeCloseTo(0.12)
    expect(calculated.totalDelayMs).toBeCloseTo(0.36)
  })

  it('adds lower-priority non-preemptive blocking to higher-priority WCQD', () => {
    const control = flow('control', ['egress'], 1)
    const event = {
      ...flow('event', ['egress'], 4),
      burstBytes: 1800,
      maxFrameBytes: 1200,
    }
    const result = calculateAts(nodes, [link('egress', 'source', 'target')], [control, event])

    expect(result.flowResults.control.hops[0]?.queueDelayMs).toBeCloseTo((3000 + 1200) / 12500)
  })

  it('sums multi-hop delay and applies per-link priority overrides', () => {
    const multiHop = flow('control', ['ingress', 'egress'])
    multiHop.priorityOverrides.egress = 2
    const result = calculateAts(
      nodes,
      [link('ingress', 'source', 'switch'), link('egress', 'switch', 'target')],
      [multiHop],
    )

    expect(result.flowResults.control.hops).toHaveLength(2)
    expect(result.flowResults.control.hops[1]?.priority).toBe(2)
    expect(result.flowResults.control.totalDelayMs).toBeCloseTo(0.72)
  })

  it('rejects invalid envelopes and oversubscribed links', () => {
    const invalidEnvelope = {
      ...flow('invalid-envelope', ['egress']),
      burstBytes: 1000,
    }
    const overloadA = {
      ...flow('overload-a', ['egress']),
      rateMbps: 70,
    }
    const overloadB = {
      ...flow('overload-b', ['egress']),
      rateMbps: 50,
    }
    const result = calculateAts(nodes, [link('egress', 'source', 'target')], [invalidEnvelope, overloadA, overloadB])

    expect(result.flowResults['invalid-envelope'].status).toBe('invalid')
    expect(result.linkResults.egress.feasible).toBe(false)
    expect(result.issues.map((entry) => entry.message).join(' ')).toContain('已超配')
  })
})
