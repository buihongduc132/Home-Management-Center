import type { PluginStoreEntry } from '@/lib/api/management/plugin-store'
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

function isSuccessfulReport(report: SystemPluginReportStatus): boolean {
  if (report.ok === false) return false
  if (report.status?.trim().toLowerCase() === 'failed') return false
  return true
}

function isLoadedStatus(loadStatus: string | null | undefined): boolean {
  return loadStatus?.trim().toLowerCase() === 'loaded'
}

export function summarizePluginDeployment(
  plugins: readonly PluginStoreEntry[],
  nodeReports: SystemNodePluginReportSnapshot | null | undefined,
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

  const workerTotal = workerKeys.size
  const summaryMap = new Map<string, PluginDeploymentSummary>()

  for (const plugin of plugins) {
    const homeRegistered = plugin.registered === true
    const homeEnabled = plugin.enabled === true && plugin.effectiveEnabled === true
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
