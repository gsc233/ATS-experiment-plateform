import type {
  AtsCalculationResult,
  AtsFlow,
  AtsFlowResult,
  AtsLink,
  AtsLinkResult,
  FlowHopResult,
  PriorityGroupResult,
  ValidationIssue,
} from './model'

const BYTES_PER_MS_PER_MBPS = 125

interface TraversingFlow {
  flow: AtsFlow
  priority: number
}

type CalculationNode = { id: string }
type CalculationLink = Pick<AtsLink, 'id' | 'source' | 'target' | 'data'>

function mbpsToBytesPerMs(value: number) {
  return value * BYTES_PER_MS_PER_MBPS
}

function numeric(value: number) {
  return Number.isFinite(value)
}

function issue(
  issues: ValidationIssue[],
  scope: ValidationIssue['scope'],
  subjectId: string | undefined,
  message: string,
  severity: ValidationIssue['severity'] = 'error',
) {
  issues.push({
    id: `${scope}-${subjectId ?? 'project'}-${issues.length + 1}`,
    severity,
    scope,
    subjectId,
    message,
  })
}

function getPriority(flow: AtsFlow, linkId: string) {
  return flow.priorityOverrides[linkId] ?? flow.priority
}

function validPath(flow: AtsFlow, linkById: Map<string, CalculationLink>) {
  if (!flow.pathLinkIds.length) {
    return false
  }

  const links = flow.pathLinkIds.map((id) => linkById.get(id))

  if (links.some((link) => !link)) {
    return false
  }

  const first = links[0]
  const last = links.at(-1)

  if (!first || !last || first.source !== flow.sourceNodeId || last.target !== flow.targetNodeId) {
    return false
  }

  return links.every((link, index) => {
    if (!link || index === 0) {
      return true
    }

    return links[index - 1]?.target === link.source
  })
}

function flowHasStructuralIssue(flow: AtsFlow, issues: ValidationIssue[]) {
  return issues.some((entry) => entry.scope === 'flow' && entry.subjectId === flow.id && entry.severity === 'error')
}

function capacityBytesPerMs(link: CalculationLink) {
  return mbpsToBytesPerMs(link.data.capacityMbps)
}

function buildPriorityGroups(link: CalculationLink, traversing: TraversingFlow[]) {
  const groups: PriorityGroupResult[] = []
  const priorities = [...new Set(traversing.map(({ priority }) => priority))].sort((left, right) => left - right)

  for (const priority of priorities) {
    const members = traversing.filter((entry) => entry.priority === priority)
    const rateMbps = members.reduce((total, entry) => total + entry.flow.rateMbps, 0)
    const burstBytes = members.reduce((total, entry) => total + entry.flow.burstBytes, 0)
    const maxFrameBytes = Math.max(...members.map((entry) => entry.flow.maxFrameBytes))

    groups.push({
      priority,
      flowIds: members.map((entry) => entry.flow.id),
      flowNames: members.map((entry) => entry.flow.name),
      rateMbps,
      burstBytes,
      maxFrameBytes,
      queueDelayMs: queueDelay(link, traversing, priority),
    })
  }

  return groups
}

function queueDelay(link: CalculationLink, traversing: TraversingFlow[], priority: number) {
  const higherRateBytesPerMs = traversing
    .filter((entry) => entry.priority < priority)
    .reduce((total, entry) => total + mbpsToBytesPerMs(entry.flow.rateMbps), 0)
  const denominator = capacityBytesPerMs(link) - higherRateBytesPerMs

  if (denominator <= 0) {
    return undefined
  }

  const burstBytes = traversing
    .filter((entry) => entry.priority <= priority)
    .reduce((total, entry) => total + entry.flow.burstBytes, 0)
  const lowerFrameBytes = traversing
    .filter((entry) => entry.priority > priority)
    .reduce((largest, entry) => Math.max(largest, entry.flow.maxFrameBytes), 0)

  return (burstBytes + lowerFrameBytes) / denominator
}

function validateProject(nodes: CalculationNode[], links: CalculationLink[], flows: AtsFlow[]) {
  const issues: ValidationIssue[] = []
  const nodeIds = new Set(nodes.map((node) => node.id))
  const linkById = new Map(links.map((link) => [link.id, link]))

  for (const link of links) {
    if (!nodeIds.has(link.source) || !nodeIds.has(link.target)) {
      issue(issues, 'link', link.id, `${link.data.label} 没有连接到两个有效节点。`)
    }

    if (!numeric(link.data.capacityMbps) || link.data.capacityMbps <= 0) {
      issue(issues, 'link', link.id, `${link.data.label} 的容量必须大于 0。`)
    }

    if (!Number.isInteger(link.data.priorityLevels) || link.data.priorityLevels < 2) {
      issue(issues, 'link', link.id, `${link.data.label} 至少需要两个优先级等级。`)
    }

    if (link.data.propagationDelayMs < 0 || link.data.processingDelayMs < 0) {
      issue(issues, 'link', link.id, `${link.data.label} 的传播和处理时延不能为负。`)
    }
  }

  for (const flow of flows) {
    if (!flow.name.trim()) {
      issue(issues, 'flow', flow.id, '流名称不能为空。')
    }

    if (!nodeIds.has(flow.sourceNodeId) || !nodeIds.has(flow.targetNodeId)) {
      issue(issues, 'flow', flow.id, `${flow.name} 需要有效的源节点和宿节点。`)
    }

    if (!validPath(flow, linkById)) {
      issue(issues, 'flow', flow.id, `${flow.name} 的路径必须是连续的有向链路序列。`)
    }

    if (!numeric(flow.rateMbps) || flow.rateMbps <= 0) {
      issue(issues, 'flow', flow.id, `${flow.name} 的承诺速率必须大于 0。`)
    }

    if (!numeric(flow.burstBytes) || flow.burstBytes <= 0) {
      issue(issues, 'flow', flow.id, `${flow.name} 的突发量必须大于 0。`)
    }

    if (!numeric(flow.maxFrameBytes) || flow.maxFrameBytes <= 0) {
      issue(issues, 'flow', flow.id, `${flow.name} 的最大帧长必须大于 0。`)
    }

    if (flow.burstBytes < flow.maxFrameBytes) {
      issue(issues, 'flow', flow.id, `${flow.name} 需要满足突发量不小于最大帧长。`)
    }

    if (!numeric(flow.deadlineMs) || flow.deadlineMs <= 0) {
      issue(issues, 'flow', flow.id, `${flow.name} 的截止时间必须大于 0。`)
    }
  }

  for (const link of links) {
    const linkFlows = flows.filter((flow) => flow.pathLinkIds.includes(link.id) && !flowHasStructuralIssue(flow, issues))
    const reservedLevel = link.data.priorityLevels
    const totalRate = linkFlows.reduce((total, flow) => total + flow.rateMbps, 0)

    if (totalRate > link.data.capacityMbps) {
      issue(issues, 'link', link.id, `${link.data.label} 已超配，当前预留速率为 ${totalRate.toFixed(3)} Mbps。`)
    }

    for (const flow of linkFlows) {
      const priority = getPriority(flow, link.id)

      if (!Number.isInteger(priority) || priority < 1 || priority >= reservedLevel) {
        issue(
          issues,
          'flow',
          flow.id,
          `${flow.name} 在 ${link.data.label} 上使用了优先级 ${priority}；TSN 流允许范围是 1 到 ${reservedLevel - 1}。`,
        )
      }
    }
  }

  return issues
}

export function calculateAts(
  nodes: CalculationNode[],
  links: CalculationLink[],
  flows: AtsFlow[],
): AtsCalculationResult {
  const issues = validateProject(nodes, links, flows)
  const linkResults: Record<string, AtsLinkResult> = {}
  const flowResults: Record<string, AtsFlowResult> = {}
  const linkById = new Map(links.map((link) => [link.id, link]))

  for (const link of links) {
    const traversing = flows
      .filter((flow) => flow.pathLinkIds.includes(link.id) && !flowHasStructuralIssue(flow, issues))
      .map((flow) => ({ flow, priority: getPriority(flow, link.id) }))
      .filter(({ priority }) => Number.isInteger(priority) && priority >= 1 && priority < link.data.priorityLevels)
    const totalRateMbps = traversing.reduce((total, entry) => total + entry.flow.rateMbps, 0)
    const priorityGroups = buildPriorityGroups(link, traversing)
    const denominatorFailed = priorityGroups.some((group) => group.queueDelayMs === undefined)

    if (denominatorFailed) {
      issue(issues, 'link', link.id, `${link.data.label} 没有可用于 WCQD 分母的剩余容量。`)
    }

    linkResults[link.id] = {
      linkId: link.id,
      totalRateMbps,
      utilization: link.data.capacityMbps > 0 ? totalRateMbps / link.data.capacityMbps : Number.POSITIVE_INFINITY,
      feasible:
        link.data.capacityMbps > 0 &&
        totalRateMbps <= link.data.capacityMbps &&
        !denominatorFailed &&
        !issues.some((entry) => entry.scope === 'link' && entry.subjectId === link.id && entry.severity === 'error'),
      priorityGroups,
    }
  }

  for (const flow of flows) {
    if (flowHasStructuralIssue(flow, issues)) {
      flowResults[flow.id] = {
        flowId: flow.id,
        status: 'invalid',
        hops: [],
      }
      continue
    }

    const hops: FlowHopResult[] = []

    for (const linkId of flow.pathLinkIds) {
      const link = linkById.get(linkId)
      const priority = getPriority(flow, linkId)
      const traversing = flows
        .filter((candidate) => candidate.pathLinkIds.includes(linkId) && !flowHasStructuralIssue(candidate, issues))
        .map((candidate) => ({ flow: candidate, priority: getPriority(candidate, linkId) }))
        .filter((entry) => Number.isInteger(entry.priority) && link && entry.priority >= 1 && entry.priority < link.data.priorityLevels)

      if (!link) {
        continue
      }

      const queueDelayMs = queueDelay(link, traversing, priority)

      if (queueDelayMs === undefined || !linkResults[link.id]?.feasible) {
        issue(issues, 'flow', flow.id, `${flow.name} 在 ${link.data.label} 上无法得到时延上界。`)
        continue
      }

      const transmissionDelayMs = flow.maxFrameBytes / capacityBytesPerMs(link)
      const totalDelayMs =
        queueDelayMs + transmissionDelayMs + link.data.propagationDelayMs + link.data.processingDelayMs

      hops.push({
        linkId,
        linkLabel: link.data.label,
        priority,
        queueDelayMs,
        transmissionDelayMs,
        propagationDelayMs: link.data.propagationDelayMs,
        processingDelayMs: link.data.processingDelayMs,
        totalDelayMs,
      })
    }

    if (hops.length !== flow.pathLinkIds.length) {
      flowResults[flow.id] = {
        flowId: flow.id,
        status: 'invalid',
        hops,
      }
      continue
    }

    const totalDelayMs = hops.reduce((total, hop) => total + hop.totalDelayMs, 0)
    const marginMs = flow.deadlineMs - totalDelayMs

    flowResults[flow.id] = {
      flowId: flow.id,
      status: marginMs >= 0 ? 'feasible' : 'infeasible',
      totalDelayMs,
      marginMs,
      hops,
    }
  }

  return {
    issues,
    linkResults,
    flowResults,
  }
}
