<script setup lang="ts">
import { Background } from '@vue-flow/background'
import { Controls } from '@vue-flow/controls'
import { VueFlow, type Connection, type EdgeMouseEvent, MarkerType, type NodeMouseEvent } from '@vue-flow/core'
import { MiniMap } from '@vue-flow/minimap'
import { Download, Plus, RefreshCw, Route, Trash2, Upload } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import NetworkNodeView from './components/NetworkNode.vue'
import { calculateAts } from './domain/ats'
import { createDemoProject, createDuplexAtsLinks, createFlow, createId, createNetworkNode } from './domain/defaults'
import { PROJECT_SCHEMA_VERSION, type AtsFlow, type AtsLink, type NetworkNode, type NetworkNodeKind } from './domain/model'
import { loadStoredProject, parseProject, projectJson, snapshotProject, storeProject } from './domain/persistence'
import { enumerateSimpleRoutes, type AtsRoute } from './domain/routes'
import { generateTopology, type TopologyKind } from './domain/topology'

type Selection =
  | { kind: 'overview' }
  | { kind: 'node'; id: string }
  | { kind: 'link'; id: string }
  | { kind: 'flow'; id: string }

let initialMessage = ''

function normalizedLink(link: AtsLink): AtsLink {
  return {
    ...link,
    type: link.type ?? 'smoothstep',
    markerEnd: link.markerEnd ?? MarkerType.ArrowClosed,
    label: `${link.data.label} · ${link.data.capacityMbps} Mbps`,
  }
}

function normalizeDuplexLinks(projectLinks: AtsLink[]) {
  const normalized = projectLinks.map((link) => normalizedLink({ ...link, data: { ...link.data } }))
  const output: AtsLink[] = []
  const handled = new Set<string>()

  for (const link of normalized) {
    if (handled.has(link.id)) {
      continue
    }

    if (link.data.duplexId) {
      output.push(link)
      handled.add(link.id)
      continue
    }

    const reverse = normalized.find(
      (candidate) =>
        candidate.id !== link.id &&
        !candidate.data.duplexId &&
        candidate.source === link.target &&
        candidate.target === link.source,
    )
    const duplexId = createId('duplex')
    link.data.duplexId = duplexId
    output.push(link)
    handled.add(link.id)

    if (reverse) {
      reverse.data.duplexId = duplexId
      output.push(reverse)
      handled.add(reverse.id)
      continue
    }

    const reverseLink = createDuplexAtsLinks(link.source, link.target, link.data.label)[1]

    if (reverseLink) {
      reverseLink.data = { ...link.data, duplexId }
      reverseLink.label = `${reverseLink.data.label} · ${reverseLink.data.capacityMbps} Mbps`
      output.push(reverseLink)
    }
  }

  return output
}

function initialProject() {
  try {
    return loadStoredProject() ?? createDemoProject()
  } catch (error) {
    initialMessage = error instanceof Error ? error.message : '本地项目读取失败，已载入示例。'
    return createDemoProject()
  }
}

const initial = initialProject()
const nodes = ref<NetworkNode[]>(initial.nodes)
const links = ref<AtsLink[]>(normalizeDuplexLinks(initial.links))
const flows = ref<AtsFlow[]>(initial.flows)
const selection = ref<Selection>(
  initial.flows[0] ? { kind: 'flow', id: initial.flows[0].id } : { kind: 'overview' },
)
const importInput = ref<HTMLInputElement>()
const statusMessage = ref(initialMessage)
const linkCreateMode = ref(false)
const pendingLinkSourceId = ref<string>()
const hopPriorityEditorOpen = ref(true)
const topologyKind = ref<TopologyKind>('ring')
const topologySwitchCount = ref(6)
const topologyTerminalCount = ref(4)
const topologyErdosProbability = ref(0.35)
const topologyDefaultCapacityMbps = ref(100)
const batchFlowCount = ref(10)
const batchEndpointMode = ref<'random' | 'fixed'>('random')
const batchSourceNodeId = ref('')
const batchTargetNodeId = ref('')
const batchRouteMode = ref<'random' | 'shortest'>('shortest')
const batchPriorityMode = ref<'random' | 'default'>('default')
const batchDefaultPriority = ref(3)
const nodeTypes = { network: NetworkNodeView }
type FlowViewport = {
  fitView: (options?: { padding?: number; minZoom?: number; maxZoom?: number; duration?: number }) => Promise<boolean>
}
const flowViewport = ref<FlowViewport>()

const calculation = computed(() =>
  calculateAts(
    nodes.value.map((node) => ({ id: node.id })),
    links.value.map((link) => ({
      id: link.id,
      source: link.source,
      target: link.target,
      data: link.data,
    })),
    flows.value,
  ),
)
const selectedNode = computed(() => {
  const current = selection.value

  return current.kind === 'node' ? nodes.value.find((node) => node.id === current.id) : undefined
})
const selectedLink = computed(() => {
  const current = selection.value

  return current.kind === 'link' ? links.value.find((link) => link.id === current.id) : undefined
})
const selectedFlow = computed(() => {
  const current = selection.value

  return current.kind === 'flow' ? flows.value.find((flow) => flow.id === current.id) : undefined
})
const selectedFlowResult = computed(() =>
  selectedFlow.value ? calculation.value.flowResults[selectedFlow.value.id] : undefined,
)
const selectedLinkResult = computed(() =>
  selectedLink.value ? calculation.value.linkResults[selectedLink.value.id] : undefined,
)
const selectedDuplexLinks = computed(() =>
  selectedLink.value?.data.duplexId
    ? links.value.filter((link) => link.data.duplexId === selectedLink.value?.data.duplexId)
    : selectedLink.value
      ? [selectedLink.value]
      : [],
)
const physicalLinkGroups = computed(() => {
  const groups = new Map<string, AtsLink[]>()

  for (const link of links.value) {
    const key = link.data.duplexId ?? link.id
    const group = groups.get(key) ?? []

    group.push(link)
    groups.set(key, group)
  }

  return [...groups.values()]
})
const visibleLinks = computed<AtsLink[]>(() => {
  const pathLinkIds = new Set(selectedFlow.value?.pathLinkIds ?? [])

  return physicalLinkGroups.value.map((group) => {
    const representative = group[0]
    const onSelectedPath = group.some((link) => pathLinkIds.has(link.id))
    const hasResourceAlert = group.some((link) => calculation.value.linkResults[link.id] && !calculation.value.linkResults[link.id].feasible)
    const { markerEnd: _markerEnd, ...visibleLink } = representative

    return {
      ...visibleLink,
      label: representative.data.label,
      class: [
        onSelectedPath ? 'flow-path-link' : '',
        hasResourceAlert ? 'resource-alert-link' : '',
      ].filter(Boolean).join(' '),
      animated: onSelectedPath,
    }
  })
})
const linkById = computed(() => new Map(links.value.map((link) => [link.id, link])))
const nodeLabelById = computed(() => new Map(nodes.value.map((node) => [node.id, node.data.label])))
const endSystems = computed(() => nodes.value.filter((node) => node.data.kind === 'end-system'))
const selectedRoutes = computed(() =>
  selectedFlow.value
    ? enumerateSimpleRoutes(links.value, selectedFlow.value.sourceNodeId, selectedFlow.value.targetNodeId)
    : [],
)
const busyLinks = computed(() =>
  physicalLinkGroups.value.filter((group) =>
    group.some((link) => calculation.value.linkResults[link.id] && !calculation.value.linkResults[link.id].feasible),
  ).length,
)
const feasibleFlows = computed(() =>
  Object.values(calculation.value.flowResults).filter((result) => result.status === 'feasible').length,
)
const maximumUtilization = computed(() =>
  Object.values(calculation.value.linkResults).reduce(
    (maximum, result) => Math.max(maximum, Number.isFinite(result.utilization) ? result.utilization : 0),
    0,
  ),
)
const topologyCanvasHeight = computed(() => {
  if (!nodes.value.length) {
    return 360
  }

  const yPositions = nodes.value.map((node) => node.position.y)
  const verticalSpan = Math.max(...yPositions) - Math.min(...yPositions) + 72

  return Math.min(Math.max(Math.round(verticalSpan + 150), 360), 720)
})

watch(
  [nodes, links, flows],
  () => {
    storeProject(snapshotProject(nodes.value, links.value, flows.value))
  },
  { deep: true },
)

watch(
  [nodes, links],
  () => {
    layoutLinkHandles()
  },
  { deep: true, immediate: true },
)

function flowStatus(flow: AtsFlow) {
  return calculation.value.flowResults[flow.id]?.status ?? 'invalid'
}

function flowStatusLabel(status: ReturnType<typeof flowStatus>) {
  if (status === 'feasible') {
    return '可行'
  }

  if (status === 'infeasible') {
    return '超时'
  }

  return '待配置'
}

function formatDelay(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) {
    return '--'
  }

  if (value < 0.001) {
    return `${(value * 1000).toFixed(2)} us`
  }

  return `${value.toFixed(value < 10 ? 3 : 2)} ms`
}

function formatPercent(value: number) {
  if (!Number.isFinite(value)) {
    return '--'
  }

  return `${(value * 100).toFixed(value < 1 ? 1 : 0)}%`
}

function addNode(kind: NetworkNodeKind) {
  const matchingNodes = nodes.value.filter((node) => node.data.kind === kind).length + 1
  nodes.value.push(createNetworkNode(kind, 120 + nodes.value.length * 36, 90 + nodes.value.length * 28, matchingNodes))
  fitTopologyView()
}

function addFlow() {
  const flow = createFlow(flows.value.length + 1)
  flows.value.push(flow)
  selection.value = { kind: 'flow', id: flow.id }
  hopPriorityEditorOpen.value = true
}

function nodeName(nodeId: string) {
  return nodeLabelById.value.get(nodeId) ?? nodeId
}

function syncLinkLabel(link: AtsLink) {
  link.label = `${link.data.label || 'ATS 链路'} · ${link.data.capacityMbps || 0} Mbps`
}

function nodeSide(source: NetworkNode | undefined, target: NetworkNode | undefined) {
  if (!source || !target) {
    return 'right'
  }

  const x = target.position.x - source.position.x
  const y = target.position.y - source.position.y

  if (Math.abs(x) >= Math.abs(y)) {
    return x >= 0 ? 'right' : 'left'
  }

  return y >= 0 ? 'bottom' : 'top'
}

function layoutLinkHandles() {
  const nodeById = new Map(nodes.value.map((node) => [node.id, node]))

  for (const link of links.value) {
    const source = nodeById.get(link.source)
    const target = nodeById.get(link.target)
    const sourceHandle = `source-${nodeSide(source, target)}`
    const targetHandle = `target-${nodeSide(target, source)}`

    if (link.sourceHandle !== sourceHandle) {
      link.sourceHandle = sourceHandle
    }

    if (link.targetHandle !== targetHandle) {
      link.targetHandle = targetHandle
    }
  }
}

async function fitTopologyView() {
  await nextTick()
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

  await flowViewport.value?.fitView({
    padding: 0.18,
    minZoom: 0.3,
    maxZoom: 1,
    duration: 180,
  })
}

function handleFlowInit(viewport: FlowViewport) {
  flowViewport.value = viewport
  fitTopologyView()
}

function defaultLinkName(source: string, target: string) {
  return `${nodeName(source)}-${nodeName(target)}`
}

function addDuplexLink(source: string, target: string) {
  if (source === target) {
    statusMessage.value = '全双工链路的两个端点不能相同。'
    return false
  }
  const duplicate = links.value.some(
    (link) =>
      (link.source === source && link.target === target) ||
      (link.source === target && link.target === source),
  )

  if (duplicate) {
    statusMessage.value = '这两个节点之间已经存在全双工链路。'
    return false
  }

  links.value.push(...createDuplexAtsLinks(source, target, defaultLinkName(source, target)))
  layoutLinkHandles()
  statusMessage.value = '全双工链路已创建。'
  return true
}

function handleConnect(connection: Connection) {
  if (!connection.source || !connection.target) {
    return
  }

  addDuplexLink(connection.source, connection.target)
}

function toggleLinkCreateMode() {
  linkCreateMode.value = !linkCreateMode.value
  pendingLinkSourceId.value = undefined
  statusMessage.value = linkCreateMode.value
    ? '连线模式已开启：依次点击全双工链路的两个端点。'
    : '连线模式已关闭。'
}

function handleNodeClick(payload: NodeMouseEvent) {
  const node = payload.node as unknown as NetworkNode

  if (linkCreateMode.value) {
    connectClickedNode(node)
    return
  }

  selection.value = { kind: 'node', id: node.id }
}

function handleLinkClick(payload: EdgeMouseEvent) {
  const link = payload.edge as unknown as AtsLink

  selection.value = { kind: 'link', id: link.id }
}

function connectClickedNode(node: NetworkNode) {
  if (!pendingLinkSourceId.value) {
    pendingLinkSourceId.value = node.id
    statusMessage.value = `起点已选为 ${node.data.label}，请点击终点节点。`
    return
  }

  const source = pendingLinkSourceId.value
  const created = addDuplexLink(source, node.id)
  pendingLinkSourceId.value = undefined

  if (created) {
    linkCreateMode.value = false
  }
}

function clearFlowRoute(flow: AtsFlow) {
  flow.pathLinkIds = []
  flow.priorityOverrides = {}
}

function handleEndpointChange(flow: AtsFlow) {
  clearFlowRoute(flow)
  statusMessage.value = flow.sourceNodeId && flow.targetNodeId ? '已根据源宿节点刷新候选无环路由。' : '请先选择流的源节点和宿节点。'
}

function selectRoute(flow: AtsFlow, route: AtsRoute) {
  flow.pathLinkIds = [...route.linkIds]
  flow.priorityOverrides = Object.fromEntries(
    Object.entries(flow.priorityOverrides).filter(([linkId]) => route.linkIds.includes(linkId)),
  )
  hopPriorityEditorOpen.value = true
  statusMessage.value = `${flow.name} 已选择 ${route.linkIds.length} 跳路由。`
}

function choose<T>(values: T[]) {
  return values[Math.floor(Math.random() * values.length)]
}

function chooseGeneratedRoute(routes: AtsRoute[]) {
  return batchRouteMode.value === 'shortest' ? routes[0] : choose(routes)
}

function routePriority(route: AtsRoute) {
  const availableMax = route.linkIds.reduce((maximum, linkId) => {
    const limit = Math.max((linkById.value.get(linkId)?.data.priorityLevels ?? 2) - 1, 1)
    return Math.min(maximum, limit)
  }, Number.POSITIVE_INFINITY)
  const maximum = Number.isFinite(availableMax) ? availableMax : 1

  if (batchPriorityMode.value === 'random') {
    return Math.floor(Math.random() * maximum) + 1
  }

  return Math.min(Math.max(Math.floor(batchDefaultPriority.value), 1), maximum)
}

function candidateTerminalPairs() {
  return endSystems.value.flatMap((source) =>
    endSystems.value
      .filter((target) => target.id !== source.id)
      .map((target) => ({
        source,
        target,
        routes: enumerateSimpleRoutes(links.value, source.id, target.id),
      }))
      .filter((pair) => pair.routes.length),
  )
}

function generateBatchFlows() {
  const count = Math.max(Math.floor(batchFlowCount.value), 0)
  const generated: AtsFlow[] = []
  const fixedRoutes =
    batchEndpointMode.value === 'fixed'
      ? enumerateSimpleRoutes(links.value, batchSourceNodeId.value, batchTargetNodeId.value)
      : []
  const randomPairs = batchEndpointMode.value === 'random' ? candidateTerminalPairs() : []

  if (!count) {
    statusMessage.value = '批量流数量需要大于 0。'
    return
  }

  if (batchEndpointMode.value === 'fixed' && !fixedRoutes.length) {
    statusMessage.value = '指定终端之间没有可行路由。'
    return
  }

  if (batchEndpointMode.value === 'random' && !randomPairs.length) {
    statusMessage.value = '当前终端之间没有可用于随机流的可行路由。'
    return
  }

  for (let index = 0; index < count; index += 1) {
    const flow = createFlow(flows.value.length + index + 1)
    const pair = batchEndpointMode.value === 'fixed' ? undefined : choose(randomPairs)
    const route = chooseGeneratedRoute(pair?.routes ?? fixedRoutes)

    if (!route) {
      continue
    }

    flow.sourceNodeId = pair?.source.id ?? batchSourceNodeId.value
    flow.targetNodeId = pair?.target.id ?? batchTargetNodeId.value
    flow.pathLinkIds = [...route.linkIds]
    flow.priority = routePriority(route)
    generated.push(flow)
  }

  flows.value.push(...generated)
  selection.value = generated.at(-1) ? { kind: 'flow', id: generated.at(-1)?.id ?? '' } : selection.value
  statusMessage.value = `已批量生成 ${generated.length} 条流。`
}

function generateSelectedTopology() {
  const generated = generateTopology({
    kind: topologyKind.value,
    switchCount: topologySwitchCount.value,
    terminalCount: topologyTerminalCount.value,
    erdosProbability: topologyErdosProbability.value,
    defaultCapacityMbps: topologyDefaultCapacityMbps.value,
  })

  nodes.value = generated.nodes
  links.value = generated.links.map(normalizedLink)
  flows.value = []
  selection.value = { kind: 'overview' }
  batchSourceNodeId.value = ''
  batchTargetNodeId.value = ''
  layoutLinkHandles()
  fitTopologyView()
  statusMessage.value = '拓扑已生成，原有流已清空。'
}

function routeSelected(flow: AtsFlow, route: AtsRoute) {
  return flow.pathLinkIds.length === route.linkIds.length && flow.pathLinkIds.every((linkId, index) => route.linkIds[index] === linkId)
}

function routeLabel(route: AtsRoute) {
  return route.nodeIds.map((nodeId) => nodeLabelById.value.get(nodeId) ?? nodeId).join(' → ')
}

function overrideValue(flow: AtsFlow, linkId: string) {
  return flow.priorityOverrides[linkId]?.toString() ?? ''
}

function updatePriorityOverride(flow: AtsFlow, linkId: string, event: Event) {
  const raw = (event.target as HTMLSelectElement).value

  if (!raw) {
    delete flow.priorityOverrides[linkId]
    return
  }

  flow.priorityOverrides[linkId] = Number(raw)
}

function removeNode(nodeId: string) {
  const removedLinks = new Set(
    links.value.filter((link) => link.source === nodeId || link.target === nodeId).map((link) => link.id),
  )

  nodes.value = nodes.value.filter((node) => node.id !== nodeId)
  links.value = links.value.filter((link) => !removedLinks.has(link.id))

  for (const flow of flows.value) {
    if (flow.sourceNodeId === nodeId) {
      flow.sourceNodeId = ''
    }

    if (flow.targetNodeId === nodeId) {
      flow.targetNodeId = ''
    }

    flow.pathLinkIds = flow.pathLinkIds.filter((linkId) => !removedLinks.has(linkId))

    for (const linkId of removedLinks) {
      delete flow.priorityOverrides[linkId]
    }
  }

  selection.value = { kind: 'overview' }
  fitTopologyView()
}

function removeLink(linkId: string) {
  const selected = links.value.find((link) => link.id === linkId)
  const removedLinkIds = new Set(
    links.value
      .filter((link) => link.id === linkId || (selected?.data.duplexId && link.data.duplexId === selected.data.duplexId))
      .map((link) => link.id),
  )

  links.value = links.value.filter((link) => !removedLinkIds.has(link.id))

  for (const flow of flows.value) {
    flow.pathLinkIds = flow.pathLinkIds.filter((pathLinkId) => !removedLinkIds.has(pathLinkId))

    for (const removedLinkId of removedLinkIds) {
      delete flow.priorityOverrides[removedLinkId]
    }
  }

  selection.value = { kind: 'overview' }
}

function removeFlow(flowId: string) {
  flows.value = flows.value.filter((flow) => flow.id !== flowId)

  selection.value = { kind: 'overview' }
}

function clearFlows() {
  flows.value = []
  selection.value = { kind: 'overview' }
  statusMessage.value = '流量已清空。'
}

function replaceProject(project = createDemoProject()) {
  nodes.value = project.nodes
  links.value = normalizeDuplexLinks(project.links)
  flows.value = project.flows
  selection.value = flows.value[0] ? { kind: 'flow', id: flows.value[0].id } : { kind: 'overview' }
  linkCreateMode.value = false
  pendingLinkSourceId.value = undefined
  hopPriorityEditorOpen.value = true
  fitTopologyView()
}

function clearProject() {
  replaceProject({
    schemaVersion: PROJECT_SCHEMA_VERSION,
    nodes: [],
    links: [],
    flows: [],
  })
}

function exportProject() {
  const blob = new Blob([projectJson(snapshotProject(nodes.value, links.value, flows.value))], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = 'ats-project.json'
  anchor.click()
  URL.revokeObjectURL(url)
}

function openImportPicker() {
  importInput.value?.click()
}

async function importProject(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]

  if (!file) {
    return
  }

  try {
    replaceProject(parseProject(await file.text()))
    statusMessage.value = `${file.name} 已导入。`
  } catch (error) {
    statusMessage.value = error instanceof Error ? error.message : '项目导入失败。'
  } finally {
    input.value = ''
  }
}
</script>

<template>
  <main class="ats-shell">
    <aside class="workspace-rail">
      <section class="rail-head">
        <div>
          <p class="eyebrow">异步流量整形</p>
          <h1>ATS 实验台</h1>
        </div>
        <button class="icon-button" type="button" title="恢复示例" @click="replaceProject()">
          <RefreshCw />
        </button>
      </section>

      <section class="rail-section">
        <details class="rail-fold" open>
          <summary><h2>网络拓扑</h2></summary>
          <div class="fold-content">
            <div class="command-grid">
              <button type="button" @click="addNode('end-system')">
                <Plus />
                添加终端
              </button>
              <button type="button" @click="addNode('switch')">
                <Plus />
                添加交换机
              </button>
              <button class="wide" type="button" :class="{ active: linkCreateMode }" @click="toggleLinkCreateMode">
                <Plus />
                {{ linkCreateMode ? '取消连线' : '新建全双工链路' }}
              </button>
            </div>
            <p class="rail-hint">连线模式下依次点击两个节点；也可以从任一出口拖到另一个节点入口。</p>
            <dl class="metric-strip">
              <div>
                <dt>节点</dt>
                <dd>{{ nodes.length }}</dd>
              </div>
              <div>
                <dt>ATS 链路</dt>
                <dd>{{ physicalLinkGroups.length }}</dd>
              </div>
              <div>
                <dt>峰值负载</dt>
                <dd>{{ formatPercent(maximumUtilization) }}</dd>
              </div>
            </dl>
            <details class="generator-panel tool-fold">
              <summary><h3>生成拓扑</h3></summary>
              <div class="tool-fold-body">
                <div class="compact-form">
                  <label>
                    拓扑类型
                    <select v-model="topologyKind">
                      <option value="line">线型</option>
                      <option value="ring">环形</option>
                      <option value="star">星形</option>
                      <option value="tree">树形</option>
                      <option value="erdos">Erdos 随机图</option>
                    </select>
                  </label>
                  <label>
                    交换机数
                    <input v-model.number="topologySwitchCount" min="1" step="1" type="number" />
                  </label>
                  <label>
                    终端数
                    <input v-model.number="topologyTerminalCount" min="0" step="1" type="number" />
                  </label>
                  <label>
                    默认带宽 (Mbps)
                    <input v-model.number="topologyDefaultCapacityMbps" min="0" step="1" type="number" />
                  </label>
                  <label v-if="topologyKind === 'erdos'">
                    附加边概率
                    <input v-model.number="topologyErdosProbability" min="0" max="1" step="0.05" type="number" />
                  </label>
                </div>
                <button type="button" @click="generateSelectedTopology">生成并替换拓扑</button>
              </div>
            </details>
          </div>
        </details>
      </section>

      <section class="rail-section flows-section">
        <details class="rail-fold" open>
          <summary><h2>流</h2></summary>
          <div class="fold-content">
            <div class="header-actions">
              <button type="button" @click="addFlow">
                <Plus />
                添加流
              </button>
              <button type="button" @click="clearFlows">
                <Trash2 />
                清空流量
              </button>
            </div>
            <div class="flow-list">
              <button
                v-for="flow in flows"
                :key="flow.id"
                class="flow-row"
                :class="{ active: selectedFlow?.id === flow.id }"
                type="button"
                @click="selection = { kind: 'flow', id: flow.id }"
              >
                <span>{{ flow.name }}</span>
                <em :class="flowStatus(flow)">{{ flowStatusLabel(flowStatus(flow)) }}</em>
              </button>
              <p v-if="!flows.length" class="empty-state">还没有流</p>
            </div>
            <details class="generator-panel tool-fold">
              <summary><h3>批量生成随机流</h3></summary>
              <div class="tool-fold-body">
                <div class="compact-form">
            <label>
              流数量
              <input v-model.number="batchFlowCount" min="1" step="1" type="number" />
            </label>
            <label>
              终端选择
              <select v-model="batchEndpointMode">
                <option value="random">随机终端</option>
                <option value="fixed">指定终端</option>
              </select>
            </label>
            <label v-if="batchEndpointMode === 'fixed'">
              指定源终端
              <select v-model="batchSourceNodeId">
                <option value="">未选择</option>
                <option v-for="node in endSystems" :key="node.id" :value="node.id">{{ node.data.label }}</option>
              </select>
            </label>
            <label v-if="batchEndpointMode === 'fixed'">
              指定宿终端
              <select v-model="batchTargetNodeId">
                <option value="">未选择</option>
                <option v-for="node in endSystems" :key="node.id" :value="node.id">{{ node.data.label }}</option>
              </select>
            </label>
            <label>
              路由模式
              <select v-model="batchRouteMode">
                <option value="shortest">最短路由</option>
                <option value="random">随机可行路由</option>
              </select>
            </label>
            <label>
              优先级模式
              <select v-model="batchPriorityMode">
                <option value="default">默认优先级</option>
                <option value="random">随机优先级</option>
              </select>
            </label>
            <label v-if="batchPriorityMode === 'default'">
              默认优先级
              <input v-model.number="batchDefaultPriority" min="1" step="1" type="number" />
            </label>
                </div>
                <button type="button" @click="generateBatchFlows">生成流</button>
              </div>
            </details>
          </div>
        </details>
      </section>

      <section class="rail-section rail-actions">
        <details class="rail-fold">
          <summary><h2>项目</h2></summary>
          <div class="fold-content rail-action-grid">
            <button type="button" @click="exportProject">
              <Download />
              导出 JSON
            </button>
            <button type="button" @click="openImportPicker">
              <Upload />
              导入 JSON
            </button>
            <button type="button" @click="clearProject">
              <Trash2 />
              清空
            </button>
          </div>
        </details>
        <input ref="importInput" type="file" accept="application/json,.json" @change="importProject" />
      </section>
    </aside>

    <section class="canvas-stage">
      <header class="canvas-header">
        <div>
          <h2>拓扑画布</h2>
          <p>{{ statusMessage || '基于 Caleya WCQD 的 ATS 时延上界分析。' }}</p>
        </div>
        <div class="summary-pills">
          <span>{{ feasibleFlows }}/{{ flows.length }} 条流可行</span>
          <span :class="{ alert: busyLinks }">{{ busyLinks }} 条链路告警</span>
        </div>
      </header>

      <div class="flow-canvas" :style="{ height: `${topologyCanvasHeight}px` }">
        <VueFlow
          v-model:nodes="nodes"
          :edges="visibleLinks"
          :node-types="nodeTypes"
          :default-viewport="{ x: 0, y: 0, zoom: 0.85 }"
          @init="handleFlowInit"
          @nodes-initialized="fitTopologyView"
          @connect="handleConnect"
          @node-click="handleNodeClick"
          @edge-click="handleLinkClick"
          @pane-click="selection = { kind: 'overview' }"
        >
          <Background pattern-color="#d5dfe4" :gap="24" />
          <MiniMap pannable zoomable />
          <Controls />
        </VueFlow>
      </div>
    </section>

    <aside class="inspector">
      <section class="inspector-section editor-section">
        <template v-if="selectedNode">
          <header>
            <h2>节点参数</h2>
            <button class="icon-button danger" type="button" title="删除节点" @click="removeNode(selectedNode.id)">
              <Trash2 />
            </button>
          </header>
          <label>
            名称
            <input v-model="selectedNode.data.label" type="text" />
          </label>
          <label>
            类型
            <select v-model="selectedNode.data.kind">
              <option value="end-system">终端</option>
              <option value="switch">交换机</option>
            </select>
          </label>
        </template>

        <template v-else-if="selectedLink">
          <header>
            <h2>{{ selectedLink.data.label }}</h2>
            <button class="icon-button danger" type="button" title="删除全双工链路" @click="removeLink(selectedLink.id)">
              <Trash2 />
            </button>
          </header>
          <div class="direction-tabs">
            <button
              v-for="direction in selectedDuplexLinks"
              :key="direction.id"
              type="button"
              :class="{ active: selectedLink.id === direction.id }"
              @click="selection = { kind: 'link', id: direction.id }"
            >
              {{ nodeName(direction.source) }} → {{ nodeName(direction.target) }}
            </button>
          </div>
          <p class="panel-hint">以下参数只作用于当前方向链路。</p>
          <div class="form-grid">
            <label>
              当前方向名称
              <input v-model="selectedLink.data.label" type="text" @input="syncLinkLabel(selectedLink)" />
            </label>
            <label>
              容量 (Mbps)
              <input v-model.number="selectedLink.data.capacityMbps" min="0" step="1" type="number" @input="syncLinkLabel(selectedLink)" />
            </label>
            <label>
              优先级等级数
              <input v-model.number="selectedLink.data.priorityLevels" min="2" step="1" type="number" />
            </label>
            <label>
              传播时延 (ms)
              <input v-model.number="selectedLink.data.propagationDelayMs" min="0" step="0.001" type="number" />
            </label>
            <label>
              处理时延 (ms)
              <input v-model.number="selectedLink.data.processingDelayMs" min="0" step="0.001" type="number" />
            </label>
          </div>
          <dl v-if="selectedLinkResult" class="detail-metrics">
            <div>
              <dt>已预留速率</dt>
              <dd>{{ selectedLinkResult.totalRateMbps.toFixed(3) }} Mbps</dd>
            </div>
            <div>
              <dt>利用率</dt>
              <dd>{{ formatPercent(selectedLinkResult.utilization) }}</dd>
            </div>
          </dl>
        </template>

        <template v-else-if="selectedFlow">
          <header>
            <h2>{{ selectedFlow.name }}</h2>
            <button class="icon-button danger" type="button" title="删除流" @click="removeFlow(selectedFlow.id)">
              <Trash2 />
            </button>
          </header>
          <div class="form-grid">
            <label>
              流名称
              <input v-model="selectedFlow.name" type="text" />
            </label>
            <label>
              默认优先级
              <input v-model.number="selectedFlow.priority" min="1" step="1" type="number" />
            </label>
            <label>
              源节点
              <select v-model="selectedFlow.sourceNodeId" @change="handleEndpointChange(selectedFlow)">
                <option value="">未选择</option>
                <option v-for="node in nodes" :key="node.id" :value="node.id">{{ node.data.label }}</option>
              </select>
            </label>
            <label>
              宿节点
              <select v-model="selectedFlow.targetNodeId" @change="handleEndpointChange(selectedFlow)">
                <option value="">未选择</option>
                <option v-for="node in nodes" :key="node.id" :value="node.id">{{ node.data.label }}</option>
              </select>
            </label>
            <label>
              速率 (Mbps)
              <input v-model.number="selectedFlow.rateMbps" min="0" step="0.001" type="number" />
            </label>
            <label>
              截止时间 (ms)
              <input v-model.number="selectedFlow.deadlineMs" min="0" step="0.001" type="number" />
            </label>
            <label>
              突发量 (Byte)
              <input v-model.number="selectedFlow.burstBytes" min="0" step="1" type="number" />
            </label>
            <label>
              最大帧长 (Byte)
              <input v-model.number="selectedFlow.maxFrameBytes" min="0" step="1" type="number" />
            </label>
          </div>
          <section class="route-picker">
            <header>
              <h3>候选无环路由</h3>
              <span>{{ selectedRoutes.length }} 条</span>
            </header>
            <p v-if="!selectedFlow.sourceNodeId || !selectedFlow.targetNodeId" class="empty-state">
              选择源节点和宿节点后，这里会列出全部无环有向路由。
            </p>
            <p v-else-if="!selectedRoutes.length" class="empty-state">当前拓扑中没有可达无环路由。</p>
            <div v-else class="route-list">
              <button
                v-for="(route, index) in selectedRoutes"
                :key="route.linkIds.join('-')"
                class="route-option"
                :class="{ active: routeSelected(selectedFlow, route) }"
                type="button"
                @click="selectRoute(selectedFlow, route)"
              >
                <strong>路由 {{ index + 1 }}</strong>
                <span>{{ routeLabel(route) }}</span>
                <small>{{ route.linkIds.length }} 跳</small>
              </button>
            </div>
          </section>
          <div class="path-toolbar">
            <button type="button" :class="{ active: hopPriorityEditorOpen }" @click="hopPriorityEditorOpen = !hopPriorityEditorOpen">
              <Route />
              逐跳优先级设置
            </button>
            <button type="button" @click="clearFlowRoute(selectedFlow)">清除已选路由</button>
          </div>
          <section v-if="selectedFlow.pathLinkIds.length && hopPriorityEditorOpen" class="hop-priority-panel">
            <header>
              <h3>逐跳优先级</h3>
            </header>
            <ol class="path-list">
              <li v-for="linkId in selectedFlow.pathLinkIds" :key="linkId">
                <span>{{ linkById.get(linkId)?.data.label ?? linkId }}</span>
                <select :value="overrideValue(selectedFlow, linkId)" @change="updatePriorityOverride(selectedFlow, linkId, $event)">
                  <option value="">默认 P{{ selectedFlow.priority }}</option>
                  <option
                    v-for="priority in Math.max((linkById.get(linkId)?.data.priorityLevels ?? 2) - 1, 1)"
                    :key="priority"
                    :value="priority"
                  >
                    优先级 P{{ priority }}
                  </option>
                </select>
              </li>
            </ol>
          </section>
          <dl v-if="selectedFlowResult" class="detail-metrics">
            <div>
              <dt>端到端上界</dt>
              <dd>{{ formatDelay(selectedFlowResult.totalDelayMs) }}</dd>
            </div>
            <div>
              <dt>裕量</dt>
              <dd>{{ formatDelay(selectedFlowResult.marginMs) }}</dd>
            </div>
          </dl>
        </template>

        <template v-else>
          <header>
            <h2>ATS 资源</h2>
          </header>
          <dl class="detail-metrics overview-metrics">
            <div>
              <dt>流数量</dt>
              <dd>{{ flows.length }}</dd>
            </div>
            <div>
              <dt>告警数</dt>
              <dd>{{ calculation.issues.length }}</dd>
            </div>
          </dl>
        </template>
      </section>

      <section class="inspector-section results-section">
        <header>
          <h2>分析结果</h2>
        </header>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>流</th>
                <th>端到端</th>
                <th>截止时间</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="flow in flows" :key="flow.id" @click="selection = { kind: 'flow', id: flow.id }">
                <td>{{ flow.name }}</td>
                <td>{{ formatDelay(calculation.flowResults[flow.id]?.totalDelayMs) }}</td>
                <td>{{ formatDelay(flow.deadlineMs) }}</td>
                <td><em :class="flowStatus(flow)">{{ flowStatusLabel(flowStatus(flow)) }}</em></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="selectedFlowResult?.hops.length" class="hop-breakdown">
          <header>
            <h3>逐跳时延</h3>
          </header>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>链路</th>
                  <th>排队 Q</th>
                  <th>发送</th>
                  <th>总计</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="hop in selectedFlowResult.hops" :key="hop.linkId">
                  <td>{{ hop.linkLabel }} · P{{ hop.priority }}</td>
                  <td>{{ formatDelay(hop.queueDelayMs) }}</td>
                  <td>{{ formatDelay(hop.transmissionDelayMs) }}</td>
                  <td>{{ formatDelay(hop.totalDelayMs) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="resource-groups">
          <article v-for="link in links" :key="link.id" class="resource-row" @click="selection = { kind: 'link', id: link.id }">
            <strong>{{ link.data.label }}</strong>
            <span>{{ formatPercent(calculation.linkResults[link.id]?.utilization ?? 0) }}</span>
            <small>
              {{
                calculation.linkResults[link.id]?.priorityGroups
                  .map((group) => `P${group.priority}:${group.flowIds.length}`)
                  .join(' · ') || '空闲'
              }}
            </small>
          </article>
        </div>

        <div v-if="calculation.issues.length" class="issue-list">
          <p v-for="entry in calculation.issues.slice(0, 6)" :key="entry.id">{{ entry.message }}</p>
        </div>
      </section>
    </aside>
  </main>
</template>
