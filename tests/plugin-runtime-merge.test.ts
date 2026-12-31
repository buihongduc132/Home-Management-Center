import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import axios, { type AxiosAdapter } from 'axios'
import { afterEach, describe, expect, test } from 'bun:test'

import { summarizePluginDeployment } from '../src/features/plugins/plugin-deployment-summary'
import * as pluginWorkbenchModule from '../src/features/plugins/use-plugin-workbench'
import type { PluginStoreEntry } from '../src/lib/api/management/plugin-store'
import type { SystemNodePluginReportSnapshot } from '../src/lib/api/management/system-nodes'

const defaultAxiosAdapter = axios.defaults.adapter
const session = { baseUrl: 'http://management.test', managementKey: 'test-key' }

type SummarizeWithRuntime = (
  plugins: readonly PluginStoreEntry[],
  reports: SystemNodePluginReportSnapshot | null | undefined,
  runtime?: readonly Record<string, unknown>[] | null,
) => ReturnType<typeof summarizePluginDeployment>

afterEach(() => {
  axios.defaults.adapter = defaultAxiosAdapter
})

function makeStoreEntry(overrides: Partial<PluginStoreEntry> & { id: string }): PluginStoreEntry {
  return {
    storeId: `official/${overrides.id}`,
    sourceId: 'official',
    sourceName: 'Official',
    sourceUrl: 'https://plugins.example/index.json',
    name: overrides.id,
    description: '',
    author: 'router-for-me',
    version: '1.0.0',
    repository: `router-for-me/${overrides.id}`,
    installType: 'so',
    authRequired: false,
    platforms: [],
    logo: '',
    homepage: '',
    license: 'MIT',
    tags: [],
    installed: true,
    installedVersion: '1.0.0',
    path: `plugins/${overrides.id}.so`,
    configured: true,
    registered: false,
    enabled: false,
    effectiveEnabled: false,
    updateAvailable: false,
    ...overrides,
  }
}

function makeWorkerNodeReports(pluginId: string, workerCount: number): SystemNodePluginReportSnapshot {
  const nodes = Array.from({ length: workerCount }, (_, index) => {
    const nodeId = `worker-${index + 1}`
    return {
      id: nodeId,
      ip: `10.0.0.${index + 1}`,
      nodeId,
      nodeName: nodeId,
      nodeNameSupported: true,
      homeId: 'home-1',
      homeIp: '10.0.0.100',
      homePort: 8317,
      health: 'healthy' as const,
      lastSeenAt: '2026-12-31T00:00:00Z',
      connectedTime: '2026-12-31T00:00:00Z',
      clientCount: 1,
      healthy: true,
      pluginReportState: 'reported_ok' as const,
      pluginReportStatuses: [
        {
          schemaVersion: 1,
          nodeType: 'cpa',
          nodeId,
          clientIp: `10.0.0.${index + 1}`,
          task: 'sync',
          phase: 'loaded',
          status: 'success',
          ok: true,
          updatedAt: '2026-12-31T00:00:00Z',
          plugins: [{ id: pluginId, installStatus: 'installed', loadStatus: 'loaded', deleteStatus: null, fields: {} }],
        },
      ],
    }
  })

  return { source: 'topology', pluginReportRequired: true, pluginReportStatuses: [], nodes }
}

describe('plugin runtime registration merge (/v8/management/plugins)', () => {
  test('summarizePluginDeployment merges runtimePlugins Home registration over stale /plugins/store flags', () => {
    const storePlugins = [
      makeStoreEntry({ id: 'grok-panel', registered: false, enabled: false, effectiveEnabled: false }),
      makeStoreEntry({ id: 'commandcode', registered: false, enabled: true, effectiveEnabled: true }),
    ]
    const nodeReports = makeWorkerNodeReports('commandcode', 4)
    const runtimePlugins = [
      { id: 'grok-panel', registered: true, effective_enabled: true },
      { id: 'commandcode', registered: false, effective_enabled: false },
    ]

    const summarize = summarizePluginDeployment as SummarizeWithRuntime
    const summary = summarize(storePlugins, nodeReports, runtimePlugins)

    expect(summary.get('grok-panel')).toMatchObject({
      pluginId: 'grok-panel',
      homeRegistered: true,
      homeEnabled: true,
      homeLoaded: true,
      workerLoaded: 0,
      workerTotal: 4,
      workerBadge: '0/4',
    })

    expect(summary.get('commandcode')).toMatchObject({
      pluginId: 'commandcode',
      homeRegistered: false,
      workerLoaded: 4,
      workerTotal: 4,
      workerBadge: '4/4',
    })
  })

  test('snapshot loader fetches GET /plugins alongside /plugins/store and attaches runtimePlugins', async () => {
    const requestedUrls: string[] = []
    const adapter: AxiosAdapter = async (config) => {
      requestedUrls.push(config.url ?? '')
      if (config.url === '/plugins/store') {
        return {
          data: {
            plugins_enabled: true,
            plugins_dir: 'plugins',
            sources: [],
            source_errors: [],
            plugins: [
              { id: 'grok-panel', installed: true, configured: true, registered: false, enabled: false, effective_enabled: false },
              { id: 'commandcode', installed: true, configured: true, registered: false, enabled: true, effective_enabled: true },
            ],
          },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        }
      }
      if (config.url === '/plugins') {
        return {
          data: {
            plugins: [
              { id: 'grok-panel', registered: true, enabled: true, effective_enabled: true },
              { id: 'grok-inspection', registered: true, enabled: true, effective_enabled: true },
              { id: 'opencode-go-oauth', registered: true, enabled: true, effective_enabled: true },
              { id: 'commandcode', registered: false, enabled: false, effective_enabled: false },
            ],
          },
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
        }
      }
      return { data: {}, status: 404, statusText: 'Not Found', headers: {}, config }
    }
    axios.defaults.adapter = adapter

    const mod = pluginWorkbenchModule as Record<string, unknown>
    const loader = (mod.fetchPluginWorkbenchSnapshot ?? mod.loadPluginWorkbenchSnapshot) as
      | ((args: { session: typeof session; topologyAvailable: boolean; nodesAvailable: boolean }) => Promise<Record<string, unknown>>)
      | undefined

    expect(typeof loader).toBe('function')
    const snapshot = await loader!({ session, topologyAvailable: false, nodesAvailable: false })

    expect(requestedUrls).toContain('/plugins/store')
    expect(requestedUrls).toContain('/plugins')
    expect(Array.isArray(snapshot.runtimePlugins)).toBe(true)

    const summarize = summarizePluginDeployment as SummarizeWithRuntime
    const store = snapshot.store as { plugins: PluginStoreEntry[] }
    const summary = summarize(store.plugins, null, snapshot.runtimePlugins as Record<string, unknown>[])

    expect(summary.get('grok-panel')?.homeRegistered).toBe(true)
    expect(summary.get('grok-panel')?.homeEnabled).toBe(true)
    expect(summary.get('commandcode')?.homeRegistered).toBe(false)
  })

  test('plugins-workbench-page passes snapshot.runtimePlugins into summarizePluginDeployment', () => {
    const pageSource = readFileSync(
      resolve(import.meta.dir, '../src/features/plugins/plugins-workbench-page.tsx'),
      'utf8',
    )
    expect(/summarizePluginDeployment\(\s*[^)]*runtimePlugins/s.test(pageSource)).toBe(true)
  })
})
