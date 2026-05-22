import type { AtsLink } from './model'

export interface AtsRoute {
  nodeIds: string[]
  linkIds: string[]
}

export function enumerateSimpleRoutes(links: AtsLink[], sourceNodeId: string, targetNodeId: string) {
  if (!sourceNodeId || !targetNodeId || sourceNodeId === targetNodeId) {
    return []
  }

  const outgoing = new Map<string, AtsLink[]>()

  for (const link of links) {
    const candidates = outgoing.get(link.source) ?? []
    candidates.push(link)
    outgoing.set(link.source, candidates)
  }

  const routes: AtsRoute[] = []

  function visit(nodeId: string, visited: Set<string>, nodeIds: string[], linkIds: string[]) {
    if (nodeId === targetNodeId) {
      routes.push({ nodeIds: [...nodeIds], linkIds: [...linkIds] })
      return
    }

    for (const link of outgoing.get(nodeId) ?? []) {
      if (visited.has(link.target)) {
        continue
      }

      visited.add(link.target)
      nodeIds.push(link.target)
      linkIds.push(link.id)
      visit(link.target, visited, nodeIds, linkIds)
      linkIds.pop()
      nodeIds.pop()
      visited.delete(link.target)
    }
  }

  visit(sourceNodeId, new Set([sourceNodeId]), [sourceNodeId], [])

  return routes.sort((left, right) => left.linkIds.length - right.linkIds.length)
}
