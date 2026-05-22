import { PROJECT_SCHEMA_VERSION, type AtsFlow, type AtsLink, type AtsProject, type NetworkNode } from './model'

const STORAGE_KEY = 'ats-vue-project'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isProject(value: unknown): value is AtsProject {
  if (!isObject(value)) {
    return false
  }

  return (
    value.schemaVersion === PROJECT_SCHEMA_VERSION &&
    Array.isArray(value.nodes) &&
    Array.isArray(value.links) &&
    Array.isArray(value.flows)
  )
}

export function snapshotProject(nodes: NetworkNode[], links: AtsLink[], flows: AtsFlow[]): AtsProject {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    nodes,
    links,
    flows,
  }
}

export function loadStoredProject() {
  const raw = localStorage.getItem(STORAGE_KEY)

  if (!raw) {
    return undefined
  }

  return parseProject(raw)
}

export function storeProject(project: AtsProject) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(project))
}

export function parseProject(raw: string) {
  const parsed: unknown = JSON.parse(raw)

  if (!isProject(parsed)) {
    throw new Error('导入文件不是有效的 ATS 项目 JSON。')
  }

  return parsed
}

export function projectJson(project: AtsProject) {
  return JSON.stringify(project, null, 2)
}
