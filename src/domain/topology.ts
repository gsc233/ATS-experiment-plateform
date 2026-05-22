import { createDuplexAtsLinks, createNetworkNode } from './defaults'
import type { AtsLink, NetworkNode } from './model'

export type TopologyKind = 'line' | 'ring' | 'star' | 'tree' | 'erdos'

export interface TopologyGenerationOptions {
  kind: TopologyKind
  switchCount: number
  terminalCount: number
  erdosProbability: number
  defaultCapacityMbps: number
}

function connect(nodes: NetworkNode[], links: AtsLink[], leftIndex: number, rightIndex: number, capacityMbps: number) {
  const left = nodes[leftIndex]
  const right = nodes[rightIndex]

  if (!left || !right || left.id === right.id) {
    return
  }

  links.push(...createDuplexAtsLinks(left.id, right.id, `${left.data.label}-${right.data.label}`, capacityMbps))
}

function backbonePositions(kind: TopologyKind, switchCount: number) {
  if (kind === 'line') {
    return Array.from({ length: switchCount }, (_, index) => ({
      x: 180 + index * 210,
      y: 330,
    }))
  }

  if (kind === 'tree') {
    return Array.from({ length: switchCount }, (_, index) => {
      const level = Math.floor(Math.log2(index + 1))
      const levelStart = 2 ** level - 1
      const levelIndex = index - levelStart
      const levelSize = 2 ** level

      return {
        x: 200 + ((levelIndex + 1) * 720) / (levelSize + 1),
        y: 120 + level * 170,
      }
    })
  }

  if (kind === 'star') {
    return Array.from({ length: switchCount }, (_, index) => {
      if (index === 0) {
        return { x: 560, y: 330 }
      }

      const angle = ((index - 1) / Math.max(switchCount - 1, 1)) * Math.PI * 2 - Math.PI / 2
      return { x: 560 + Math.cos(angle) * 280, y: 330 + Math.sin(angle) * 230 }
    })
  }

  return Array.from({ length: switchCount }, (_, index) => {
    const angle = (index / Math.max(switchCount, 1)) * Math.PI * 2 - Math.PI / 2
    return { x: 560 + Math.cos(angle) * 310, y: 330 + Math.sin(angle) * 240 }
  })
}

function connectBackbone(
  kind: TopologyKind,
  switchNodes: NetworkNode[],
  links: AtsLink[],
  probability: number,
  capacityMbps: number,
) {
  if (kind === 'line') {
    for (let index = 1; index < switchNodes.length; index += 1) {
      connect(switchNodes, links, index - 1, index, capacityMbps)
    }
    return
  }

  if (kind === 'star') {
    for (let index = 1; index < switchNodes.length; index += 1) {
      connect(switchNodes, links, 0, index, capacityMbps)
    }
    return
  }

  if (kind === 'tree') {
    for (let index = 1; index < switchNodes.length; index += 1) {
      connect(switchNodes, links, Math.floor((index - 1) / 2), index, capacityMbps)
    }
    return
  }

  if (kind === 'ring') {
    for (let index = 0; index < switchNodes.length; index += 1) {
      connect(switchNodes, links, index, (index + 1) % switchNodes.length, capacityMbps)
    }
    return
  }

  for (let index = 1; index < switchNodes.length; index += 1) {
    connect(switchNodes, links, Math.floor(Math.random() * index), index, capacityMbps)
  }

  for (let left = 0; left < switchNodes.length; left += 1) {
    for (let right = left + 1; right < switchNodes.length; right += 1) {
      const alreadyConnected = links.some(
        (link) =>
          (link.source === switchNodes[left]?.id && link.target === switchNodes[right]?.id) ||
          (link.source === switchNodes[right]?.id && link.target === switchNodes[left]?.id),
      )

      if (!alreadyConnected && Math.random() <= probability) {
        connect(switchNodes, links, left, right, capacityMbps)
      }
    }
  }
}

export function generateTopology(options: TopologyGenerationOptions) {
  const switchCount = Math.max(Math.floor(options.switchCount), options.kind === 'ring' ? 3 : 1)
  const terminalCount = Math.max(Math.floor(options.terminalCount), 0)
  const defaultCapacityMbps = Number.isFinite(options.defaultCapacityMbps)
    ? Math.max(options.defaultCapacityMbps, 0)
    : 100
  const positions = backbonePositions(options.kind, switchCount)
  const switches = positions.map((position, index) =>
    createNetworkNode('switch', position.x, position.y, index + 1),
  )
  const terminals = Array.from({ length: terminalCount }, (_, index) => {
    const switchNode = switches[index % switches.length]
    const rowOffset = Math.floor(index / switches.length)
    const direction = index % 2 === 0 ? -1 : 1

    return createNetworkNode(
      'end-system',
      (switchNode?.position.x ?? 560) + direction * (210 + rowOffset * 55),
      (switchNode?.position.y ?? 330) + direction * 90,
      index + 1,
    )
  })
  const links: AtsLink[] = []

  connectBackbone(
    options.kind,
    switches,
    links,
    Math.min(Math.max(options.erdosProbability, 0), 1),
    defaultCapacityMbps,
  )

  for (const [index, terminal] of terminals.entries()) {
    const switchNode = switches[index % switches.length]

    if (switchNode) {
      links.push(
        ...createDuplexAtsLinks(
          terminal.id,
          switchNode.id,
          `${terminal.data.label}-${switchNode.data.label}`,
          defaultCapacityMbps,
        ),
      )
    }
  }

  return {
    nodes: [...switches, ...terminals],
    links,
  }
}
