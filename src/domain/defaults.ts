import { MarkerType } from '@vue-flow/core'
import {
  PROJECT_SCHEMA_VERSION,
  type AtsFlow,
  type AtsLink,
  type AtsProject,
  type NetworkNode,
  type NetworkNodeKind,
} from './model'

export function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`
}

export function createNetworkNode(kind: NetworkNodeKind, x: number, y: number, index: number): NetworkNode {
  const label = kind === 'switch' ? `交换机-${index}` : `终端-${index}`

  return {
    id: createId(kind === 'switch' ? 'sw' : 'es'),
    type: 'network',
    position: { x, y },
    data: { kind, label },
  }
}

export function createAtsLink(source: string, target: string, index: number): AtsLink {
  return createDirectionalAtsLink(source, target, `链路-${index}`, createId('duplex'))
}

export function createDirectionalAtsLink(
  source: string,
  target: string,
  label: string,
  duplexId = createId('duplex'),
  capacityMbps = 100,
): AtsLink {
  return {
    id: createId('link'),
    source,
    target,
    type: 'smoothstep',
    markerEnd: MarkerType.ArrowClosed,
    label: `${label} · ${capacityMbps} Mbps`,
    data: {
      label,
      duplexId,
      capacityMbps,
      priorityLevels: 8,
      propagationDelayMs: 0,
      processingDelayMs: 0,
    },
  }
}

export function createDuplexAtsLinks(source: string, target: string, label: string, capacityMbps = 100) {
  const duplexId = createId('duplex')

  return [
    createDirectionalAtsLink(source, target, label, duplexId, capacityMbps),
    createDirectionalAtsLink(target, source, label, duplexId, capacityMbps),
  ]
}

export function createFlow(index: number): AtsFlow {
  return {
    id: createId('flow'),
    name: `流 ${index}`,
    sourceNodeId: '',
    targetNodeId: '',
    pathLinkIds: [],
    rateMbps: 2,
    burstBytes: 3000,
    maxFrameBytes: 1500,
    deadlineMs: 2,
    priority: 3,
    priorityOverrides: {},
  }
}

export function createDemoProject(): AtsProject {
  const nodes: NetworkNode[] = [
    {
      id: 'es-sensor',
      type: 'network',
      position: { x: 80, y: 180 },
      data: { kind: 'end-system', label: '传感器' },
    },
    {
      id: 'sw-a',
      type: 'network',
      position: { x: 350, y: 180 },
      data: { kind: 'switch', label: '交换机-A' },
    },
    {
      id: 'sw-b',
      type: 'network',
      position: { x: 630, y: 180 },
      data: { kind: 'switch', label: '交换机-B' },
    },
    {
      id: 'es-controller',
      type: 'network',
      position: { x: 920, y: 180 },
      data: { kind: 'end-system', label: '控制器' },
    },
  ]

  const duplexLinks = [
    ['es-sensor', 'sw-a', '传感器-交换机-A', 'link-ingress'],
    ['sw-a', 'sw-b', '交换机-A-交换机-B', 'link-core'],
    ['sw-b', 'es-controller', '交换机-B-控制器', 'link-egress'],
  ] as const
  const links: AtsLink[] = duplexLinks.flatMap(([source, target, label, forwardId], index) => {
    const duplexId = `duplex-demo-${index + 1}`
    const forward = createDirectionalAtsLink(source, target, label, duplexId)
    const reverse = createDirectionalAtsLink(target, source, label, duplexId)

    forward.id = forwardId
    reverse.id = `${forwardId}-reverse`

    for (const link of [forward, reverse]) {
      link.data.propagationDelayMs = 0.01
      link.data.processingDelayMs = 0.02
    }

    return [forward, reverse]
  })

  const flows: AtsFlow[] = [
    {
      id: 'flow-control',
      name: '控制流',
      sourceNodeId: 'es-sensor',
      targetNodeId: 'es-controller',
      pathLinkIds: ['link-ingress', 'link-core', 'link-egress'],
      rateMbps: 6,
      burstBytes: 3000,
      maxFrameBytes: 1000,
      deadlineMs: 1.2,
      priority: 2,
      priorityOverrides: {},
    },
    {
      id: 'flow-event',
      name: '事件流',
      sourceNodeId: 'es-sensor',
      targetNodeId: 'es-controller',
      pathLinkIds: ['link-ingress', 'link-core', 'link-egress'],
      rateMbps: 12,
      burstBytes: 1800,
      maxFrameBytes: 600,
      deadlineMs: 3,
      priority: 4,
      priorityOverrides: {},
    },
  ]

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    nodes,
    links,
    flows,
  }
}
