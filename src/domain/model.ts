export const PROJECT_SCHEMA_VERSION = 1

export type NetworkNodeKind = 'end-system' | 'switch'

export interface NetworkNodeData extends Record<string, unknown> {
  kind: NetworkNodeKind
  label: string
}

export interface AtsLinkData extends Record<string, unknown> {
  label: string
  duplexId?: string
  capacityMbps: number
  priorityLevels: number
  propagationDelayMs: number
  processingDelayMs: number
}

export interface NetworkNode {
  id: string
  type: 'network'
  position: { x: number; y: number }
  data: NetworkNodeData
}

export interface AtsLink {
  id: string
  source: string
  target: string
  type?: string
  markerEnd?: string
  sourceHandle?: string
  targetHandle?: string
  label?: string
  class?: string
  animated?: boolean
  data: AtsLinkData
}

export interface AtsFlow {
  id: string
  name: string
  sourceNodeId: string
  targetNodeId: string
  pathLinkIds: string[]
  rateMbps: number
  burstBytes: number
  maxFrameBytes: number
  deadlineMs: number
  priority: number
  priorityOverrides: Record<string, number>
}

export interface AtsProject {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION
  nodes: NetworkNode[]
  links: AtsLink[]
  flows: AtsFlow[]
}

export interface ValidationIssue {
  id: string
  severity: 'error' | 'warning'
  scope: 'project' | 'link' | 'flow'
  subjectId?: string
  message: string
}

export interface PriorityGroupResult {
  priority: number
  flowIds: string[]
  flowNames: string[]
  rateMbps: number
  burstBytes: number
  maxFrameBytes: number
  queueDelayMs?: number
}

export interface AtsLinkResult {
  linkId: string
  totalRateMbps: number
  utilization: number
  feasible: boolean
  priorityGroups: PriorityGroupResult[]
}

export interface FlowHopResult {
  linkId: string
  linkLabel: string
  priority: number
  queueDelayMs: number
  transmissionDelayMs: number
  propagationDelayMs: number
  processingDelayMs: number
  totalDelayMs: number
}

export interface AtsFlowResult {
  flowId: string
  status: 'feasible' | 'infeasible' | 'invalid'
  totalDelayMs?: number
  marginMs?: number
  hops: FlowHopResult[]
}

export interface AtsCalculationResult {
  issues: ValidationIssue[]
  linkResults: Record<string, AtsLinkResult>
  flowResults: Record<string, AtsFlowResult>
}
