import type { PluginRuntimeEntry, PluginStoreEntry } from '@/lib/api/management/plugin-store'
import type {
  SystemNodePluginReportSnapshot,
  SystemPluginReportStatus,
} from '@/lib/api/management/system-nodes'

export type PluginDeploymentSummary = {
  pluginId: string
  homeRegistered: boolean
  homeEnabled: boolean
  homeLoaded: boolean
  workerLoaded: number
  workerTotal: number
  workerBadge: string
}

export type PluginRuntimeSummaryInput = PluginRuntimeEntry & {
  effective_enabled?: boolean
}

function isSuccessfulReport(report: SystemPluginReportStatus): boolean {
  if (report.ok === false) return false
  if (report.status?.trim().toLowerCase() === 'failed') return false
  return true
}

function isLoadedStatus(loadStatus: string | null | undefined): boolean {
  return loadStatus?.trim().toLowerCase() === 'loaded'
}

function readRuntimeEffectiveEnabled(runtime: PluginRuntimeSummaryInput): boolean | undefined {
  if (typeof runtime.effectiveEnabled === 'boolean') return runtime.effectiveEnabled
  if (typeof runtime.effective_enabled === 'boolean') return runtime.effective_enabled
  return undefined
}

export function summarizePluginDeployment(
  plugins: readonly PluginStoreEntry[],
  nodeReports: SystemNodePluginReportSnapshot | null | undefined,
  runtimePlugins?: readonly PluginRuntimeSummaryInput[] | null,
): Map<string, PluginDeploymentSummary> {
  const nodes = nodeReports?.nodes ?? []
  const workerKeys = new Set<string>()
  const loadedWorkersByPlugin = new Map<string, Set<string>>()

  for (const node of nodes) {
    const workerKey = (node.nodeId || node.id).trim()
    if (!workerKey) continue
    workerKeys.add(workerKey)

    for (const report of node.pluginReportStatuses) {
      if (!isSuccessfulReport(report)) continue
      for (const reportPlugin of report.plugins) {
        if (!reportPlugin.id || !isLoadedStatus(reportPlugin.loadStatus)) continue
        let loadedSet = loadedWorkersByPlugin.get(reportPlugin.id)
        if (!loadedSet) {
          loadedSet = new Set<string>()
          loadedWorkersByPlugin.set(reportPlugin.id, loadedSet)
        }
        loadedSet.add(workerKey)
      }
    }
  }

  const runtimeById = new Map<string, PluginRuntimeSummaryInput>()
  if (runtimePlugins) {
    for (const runtime of runtimePlugins) {
      const id = typeof runtime?.id === 'string' ? runtime.id.trim() : ''
      if (!id) continue
      runtimeById.set(id, runtime)
    }
  }

  const workerTotal = workerKeys.size
  const summaryMap = new Map<string, PluginDeploymentSummary>()

  for (const plugin of plugins) {
    const runtime = runtimeById.get(plugin.id)
    const homeRegistered =
      typeof runtime?.registered === 'boolean' ? runtime.registered : plugin.registered === true
    const runtimeEnabled = typeof runtime?.enabled === 'boolean' ? runtime.enabled : undefined
    const runtimeEffective = runtime ? readRuntimeEffectiveEnabled(runtime) : undefined
    const homeEnabled =
      runtimeEnabled !== undefined && runtimeEffective !== undefined
        ? runtimeEnabled && runtimeEffective
        : runtimeEffective !== undefined
          ? runtimeEffective
          : runtimeEnabled !== undefined
            ? runtimeEnabled
            : plugin.enabled === true && plugin.effectiveEnabled === true
    const homeLoaded = homeRegistered && homeEnabled
    const workerLoaded = loadedWorkersByPlugin.get(plugin.id)?.size ?? 0

    summaryMap.set(plugin.id, {
      pluginId: plugin.id,
      homeRegistered,
      homeEnabled,
      homeLoaded,
      workerLoaded,
      workerTotal,
      workerBadge: `${workerLoaded}/${workerTotal}`,
    })
  }

  return summaryMap
}
