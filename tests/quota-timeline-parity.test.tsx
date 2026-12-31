import { act } from 'react'

import {
  QueryClient,
  QueryClientProvider,
  defaultScheduler,
  notifyManager,
} from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'

import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createInstance } from 'i18next'
import { type Root, createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'

import { TooltipProvider } from '@/components/ui/tooltip'
import type { PluginStoreEntry } from '@/lib/api/management/plugin-store'
import type { QuotaCredential, QuotaWindow } from '@/lib/api/management/quota'
import type {
  SystemNodePluginReportSnapshot,
  SystemNodeResource,
  SystemPluginReportStatus,
} from '@/lib/api/management/system-nodes'
import { en } from '@/lib/i18n/locales/en'
import { routeTree } from '@/routeTree.gen'
import { useCapabilityStore } from '@/stores/capability-store'
import { useSessionStore } from '@/stores/session-store'

const browser = new Window({ url: 'http://parity.test' })
const domGlobals = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  HTMLElement: browser.HTMLElement,
  Element: browser.Element,
  Node: browser.Node,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  IntersectionObserver: browser.IntersectionObserver,
  CustomEvent: browser.CustomEvent,
  Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser),
}
const originalGlobals = new Map(
  Object.keys(domGlobals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
)
const originalAdapter = axios.defaults.adapter
const originalSession = useSessionStore.getState()
const originalCapabilities = useCapabilityStore.getState()
const testI18n = createInstance()

type PendingRequest = {
  config: InternalAxiosRequestConfig
  resolve: (response: AxiosResponse) => void
  reject: (error: unknown) => void
}

let requests: PendingRequest[] = []
let recordedRequests: Array<{ method: string; url: string }> = []
let queryClient: QueryClient
let root: Root
let container: HTMLElement

beforeAll(async () => {
  await testI18n.use(initReactI18next).init({
    resources: { en },
    lng: 'en',
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })
})

beforeEach(() => {
  for (const [key, value] of Object.entries(domGlobals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  requests = []
  recordedRequests = []
  notifyManager.setScheduler(queueMicrotask)
  queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false, refetchOnWindowFocus: false } },
  })
  useSessionStore.setState({
    baseUrl: 'http://parity.test',
    managementKey: 'synthetic-parity-key',
    status: 'connected',
    connectedAt: 'parity-session-1',
  })
  useCapabilityStore.setState({
    status: 'ready',
    runtimeMode: 'home',
    capabilities: {
      ...originalCapabilities.capabilities,
      quotaSnapshots: true,
      quotaSnapshotDetails: true,
      quotaRecollect: false,
      nodes: true,
      topology: true,
    },
  })
  axios.defaults.adapter = (config) => {
    recordedRequests.push({
      method: (config.method ?? 'get').toLowerCase(),
      url: config.url ?? '',
    })
    return new Promise((resolve, reject) => {
      requests.push({ config, resolve, reject })
    })
  }
  container = browser.document.createElement('div') as unknown as HTMLElement
  browser.document.body.appendChild(container as never)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  queryClient.clear()
  axios.defaults.adapter = originalAdapter
  useSessionStore.setState(originalSession, true)
  useCapabilityStore.setState(originalCapabilities, true)
  notifyManager.setScheduler(defaultScheduler)
  for (const [key, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

afterAll(async () => {
  await browser.happyDOM.close()
})

function takeRequest(urlFragment: string, method = 'get') {
  const index = requests.findIndex(
    (req) =>
      (req.config.method ?? 'get').toLowerCase() === method &&
      (req.config.url ?? '').includes(urlFragment),
  )
  expect(index).toBeGreaterThanOrEqual(0)
  return requests.splice(index, 1)[0]!
}

async function resolveJson(request: PendingRequest, data: unknown, status = 200) {
  await act(async () => {
    request.resolve({
      config: request.config,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: {},
      data,
    })
  })
}

function createWindow(overrides: Partial<QuotaWindow> = {}): QuotaWindow {
  return {
    id: 'win-5h',
    label: '5h',
    scope: 'account',
    scopeId: null,
    mode: 'rolling',
    status: 'healthy',
    unit: 'percentage',
    currency: null,
    used: 18,
    remaining: 82,
    limit: 100,
    usedRatio: 0.18,
    remainingRatio: 0.82,
    isUnlimited: false,
    resetAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    windowSeconds: 18000,
    periodUnit: 'hour',
    periodValue: 5,
    observedAt: new Date().toISOString(),
    source: 'response_header',
    ...overrides,
  }
}

function createQuotaCredential(overrides: Partial<QuotaCredential> = {}): QuotaCredential {
  const win = createWindow()
  return {
    id: 'cred-1',
    name: 'cred-1',
    authIndex: 'cred-1',
    provider: 'claude',
    credentialType: 'oauth',
    account: 'ops@example.com',
    project: null,
    credentialStatus: 'enabled',
    status: 'healthy',
    freshness: 'fresh',
    source: 'response_header',
    collectionStatus: 'success',
    observedAt: new Date().toISOString(),
    expiresAt: null,
    earliestResetAt: win.resetAt,
    lastAttemptAt: null,
    nextProbeAt: null,
    lastSuccessAt: null,
    consecutiveFailures: 0,
    lastError: null,
    runtime: null,
    plan: null,
    resetCredits: null,
    primaryWindows: [win],
    windowCount: 1,
    windows: [win],
    ...overrides,
  }
}

function createPluginEntry(overrides: Partial<PluginStoreEntry> = {}): PluginStoreEntry {
  return {
    storeId: 'official/demo',
    sourceId: 'official',
    sourceName: 'Official',
    sourceUrl: 'https://example.com/store.json',
    id: 'demo-plugin',
    name: 'Demo Plugin',
    description: 'Demo',
    author: 'team',
    version: '1.0.0',
    repository: 'router-for-me/demo',
    installType: 'binary',
    authRequired: false,
    platforms: [],
    logo: '',
    homepage: '',
    license: 'MIT',
    tags: [],
    installed: true,
    installedVersion: '1.0.0',
    path: '/plugins/demo',
    configured: true,
    registered: true,
    enabled: true,
    effectiveEnabled: true,
    updateAvailable: false,
    ...overrides,
  }
}

function createWorkerNode(
  nodeId: string,
  reports: SystemPluginReportStatus[],
): SystemNodeResource {
  return {
    id: `home-1/${nodeId}`,
    ip: '10.0.0.10',
    nodeId,
    nodeName: nodeId,
    nodeNameSupported: true,
    homeId: 'home-1',
    homeIp: '10.0.0.1',
    homePort: 8327,
    health: 'healthy',
    lastSeenAt: '2026-12-31T00:00:00Z',
    connectedTime: '2026-12-31T00:00:00Z',
    clientCount: 1,
    healthy: true,
    pluginReportState: 'reported_ok',
    pluginReportStatuses: reports,
  }
}

describe('1. Login compatibility route (#/login)', () => {
  test('src/routes/login.tsx exists, exports Route targeting /login, and navigates to /admin/connect without Not Found', async () => {
    const loginModulePath = '@/routes/login'
    const loginModule = (await import(loginModulePath)) as {
      Route?: { id?: string; path?: string; fullPath?: string; options?: Record<string, unknown> }
    }

    expect(loginModule.Route).toBeDefined()
    const routeTarget =
      loginModule.Route?.fullPath ?? loginModule.Route?.path ?? loginModule.Route?.id ?? ''
    expect(routeTarget).toBe('/login')

    const history = createMemoryHistory({ initialEntries: ['/login'] })
    const router = createRouter({
      routeTree,
      history,
      context: { queryClient },
    })

    await act(async () => {
      root.render(
        <I18nextProvider i18n={testI18n}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <RouterProvider router={router} />
            </TooltipProvider>
          </QueryClientProvider>
        </I18nextProvider>,
      )
    })

    await act(async () => {
      await router.load()
    })

    expect(router.state.location.pathname).toBe('/admin/connect')
    expect(container.textContent ?? '').not.toContain('Not Found')
  })
})

describe('2. Dedicated Quota Timeline page (#/admin/quota)', () => {
  test('src/routes/admin.quota.tsx renders QuotaTimelinePage instead of redirecting to /admin/upstream', async () => {
    const quotaPagePath = '@/features/quota/quota-timeline-page'
    const quotaPageModule = (await import(quotaPagePath)) as {
      QuotaTimelinePage?: unknown
    }
    expect(typeof quotaPageModule.QuotaTimelinePage).toBe('function')

    const adminQuotaRoute = await import('@/routes/admin.quota')
    expect(adminQuotaRoute.Route).toBeDefined()

    const history = createMemoryHistory({ initialEntries: ['/admin/quota'] })
    const router = createRouter({
      routeTree,
      history,
      context: { queryClient },
    })

    await act(async () => {
      root.render(
        <I18nextProvider i18n={testI18n}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <RouterProvider router={router} />
            </TooltipProvider>
          </QueryClientProvider>
        </I18nextProvider>,
      )
    })

    await act(async () => {
      await router.load()
    })

    expect(router.state.location.pathname).toBe('/admin/quota')
    expect(router.state.location.pathname).not.toBe('/admin/upstream')
  })

  test('groupQuotaTimelineByProvider groups credentials into a Map by canonical provider', async () => {
    const quotaPagePath = '@/features/quota/quota-timeline-page'
    const quotaPageModule = (await import(quotaPagePath)) as {
      groupQuotaTimelineByProvider?: (
        items: QuotaCredential[],
        providers?: Array<{ provider: string; name?: string | null; displayName?: string | null }>,
      ) => Map<string, { provider: string; displayName: string; items: QuotaCredential[] }>
    }

    expect(typeof quotaPageModule.groupQuotaTimelineByProvider).toBe('function')

    const items: QuotaCredential[] = [
      createQuotaCredential({ id: 'claude-1', provider: 'claude' }),
      createQuotaCredential({ id: 'claude-2', provider: 'Claude' }),
      createQuotaCredential({ id: 'codex-1', provider: 'codex' }),
      createQuotaCredential({ id: 'agy-1', provider: 'antigravity' }),
      createQuotaCredential({ id: 'xai-1', provider: 'xai', primaryWindows: [], windows: [] }),
      createQuotaCredential({
        id: 'opencode-1',
        provider: 'opencode-go',
        status: 'unsupported',
        primaryWindows: [],
        windows: [],
      }),
    ]

    const grouped = quotaPageModule.groupQuotaTimelineByProvider!(items, [
      { provider: 'claude', name: 'Claude' },
      { provider: 'codex', name: 'Codex' },
      { provider: 'antigravity', name: 'Antigravity' },
      { provider: 'xai', name: 'xAI' },
      { provider: 'opencode-go', name: 'OpenCode Go' },
    ])

    expect(grouped).toBeInstanceOf(Map)
    expect(grouped.size).toBe(5)
    expect(grouped.get('claude')?.displayName).toBe('Claude')
    expect(grouped.get('claude')?.items.map((item) => item.id)).toEqual(['claude-1', 'claude-2'])
    expect(grouped.get('codex')?.displayName).toBe('Codex')
    expect(grouped.get('antigravity')?.displayName).toBe('Antigravity')
    expect(grouped.get('xai')?.displayName).toBe('xAI')
    expect(grouped.get('opencode-go')?.displayName).toBe('OpenCode Go')

    const empty = quotaPageModule.groupQuotaTimelineByProvider!([], [])
    expect(empty).toBeInstanceOf(Map)
    expect(empty.size).toBe(0)
  })

  test('QuotaTimelinePage fetches credentials + providers, renders progress bars & reset countdowns, shows explicit unknown/unsupported/error badges, and never calls forced refresh endpoints', async () => {
    const quotaPagePath = '@/features/quota/quota-timeline-page'
    const { QuotaTimelinePage } = (await import(quotaPagePath)) as {
      QuotaTimelinePage: React.ComponentType
    }

    await act(async () => {
      root.render(
        <I18nextProvider i18n={testI18n}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <QuotaTimelinePage />
            </TooltipProvider>
          </QueryClientProvider>
        </I18nextProvider>,
      )
    })

    const future2h = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
    const future2d = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
    const future45m = new Date(Date.now() + 45 * 60 * 1000).toISOString()

    const credentialsReq = takeRequest('/quota/credentials', 'get')
    const providersReq = takeRequest('/credentials/quota/providers', 'get')

    await resolveJson(providersReq, {
      providers: [
        { provider: 'claude', display_name: 'Claude', plugin_id: 'quota-claude' },
        { provider: 'codex', display_name: 'Codex', plugin_id: 'quota-codex' },
        { provider: 'antigravity', display_name: 'Antigravity', plugin_id: 'quota-antigravity' },
        { provider: 'xai', display_name: 'xAI', plugin_id: 'quota-xai' },
        { provider: 'opencode-go', display_name: 'OpenCode Go', plugin_id: 'quota-opencode-go' },
      ],
    })

    await resolveJson(credentialsReq, {
      total: 6,
      items: [
        {
          credential_id: 'claude-pro-1',
          auth_index: 'claude-pro-1',
          name: 'claude-pro-1',
          provider: 'claude',
          credential_type: 'oauth',
          credential_status: 'enabled',
          quota_status: 'healthy',
          freshness: 'fresh',
          source: 'response_header',
          collection_status: 'success',
          earliest_reset_at: future2h,
          window_count: 1,
          primary_windows: [
            {
              id: 'claude-5h',
              label: '5h',
              unit: 'percentage',
              status: 'healthy',
              used_ratio: 0.18,
              remaining_ratio: 0.82,
              reset_at: future2h,
              period_unit: 'hour',
              period_value: 5,
            },
          ],
        },
        {
          credential_id: 'codex-team-1',
          auth_index: 'codex-team-1',
          name: 'codex-team-1',
          provider: 'codex',
          credential_type: 'oauth',
          credential_status: 'enabled',
          quota_status: 'healthy',
          freshness: 'fresh',
          source: 'active_probe',
          collection_status: 'success',
          earliest_reset_at: future2d,
          window_count: 1,
          primary_windows: [
            {
              id: 'codex-weekly',
              label: 'Weekly',
              unit: 'percentage',
              status: 'healthy',
              used_ratio: 0.36,
              remaining_ratio: 0.64,
              reset_at: future2d,
              period_unit: 'week',
              period_value: 1,
            },
          ],
        },
        {
          credential_id: 'agy-main-1',
          auth_index: 'agy-main-1',
          name: 'agy-main-1',
          provider: 'antigravity',
          credential_type: 'oauth',
          credential_status: 'enabled',
          quota_status: 'low',
          freshness: 'fresh',
          source: 'active_probe',
          collection_status: 'success',
          earliest_reset_at: future45m,
          window_count: 1,
          primary_windows: [
            {
              id: 'agy-gemini-5h',
              label: 'Gemini 5h',
              scope_id: 'gemini',
              unit: 'percentage',
              status: 'low',
              used_ratio: 0.6,
              remaining_ratio: 0.4,
              reset_at: future45m,
              period_unit: 'hour',
              period_value: 5,
            },
          ],
        },
        {
          credential_id: 'xai-unknown-1',
          auth_index: 'xai-unknown-1',
          name: 'xai-unknown-1',
          provider: 'xai',
          credential_type: 'oauth',
          credential_status: 'enabled',
          quota_status: 'unknown',
          freshness: 'never',
          source: 'none',
          collection_status: 'idle',
          earliest_reset_at: null,
          window_count: 0,
          primary_windows: [],
        },
        {
          credential_id: 'opencode-unsupported-1',
          auth_index: 'opencode-unsupported-1',
          name: 'opencode-unsupported-1',
          provider: 'opencode-go',
          credential_type: 'provider_api_key',
          credential_status: 'enabled',
          quota_status: 'unsupported',
          freshness: 'never',
          source: 'none',
          collection_status: 'unsupported',
          earliest_reset_at: null,
          window_count: 0,
          primary_windows: [],
        },
        {
          credential_id: 'claude-err-1',
          auth_index: 'claude-err-1',
          name: 'claude-err-1',
          provider: 'claude',
          credential_type: 'oauth',
          credential_status: 'enabled',
          quota_status: 'error',
          freshness: 'stale',
          source: 'active_probe',
          collection_status: 'failed',
          earliest_reset_at: null,
          last_error: { message: 'upstream 403 forbidden', retryable: false },
          window_count: 0,
          primary_windows: [],
        },
      ],
    })

    const text = container.textContent ?? ''
    expect(text).toContain('Claude')
    expect(text).toContain('Codex')
    expect(text).toContain('Antigravity')
    expect(text).toContain('xAI')
    expect(text).toContain('OpenCode Go')

    // Exactly 3 rows have windows -> 3 visual progress bars (no guessed bars for windowless rows).
    const progressBars = container.querySelectorAll('[role="progressbar"]')
    expect(progressBars.length).toBe(3)
    const html = container.innerHTML
    expect(html).toContain('82%')
    expect(html).toContain('64%')
    expect(html).toContain('40%')

    // Reset countdowns rendered for windowed rows with earliest_reset_at.
    expect(text).toMatch(/\b\d+\s*[dhm]\b/i)

    // Explicit badges for unknown, unsupported, and error rows.
    const lowered = text.toLowerCase()
    expect(lowered).toContain('unknown')
    expect(lowered).toContain('unsupported')
    expect(lowered).toMatch(/error|failed/)

    // Never call any forced quota refresh / collection / reset endpoint.
    const forcedRefreshCalls = recordedRequests.filter(
      (req) =>
        req.method !== 'get' ||
        req.url.includes('/quota/collect') ||
        req.url.includes('/credentials/quota/fetch') ||
        req.url.includes('/credentials/quota/reset') ||
        /\/plugins\/[^/]+\/quota/.test(req.url),
    )
    expect(forcedRefreshCalls).toEqual([])
  })
})

describe('3. Plugin Home vs worker badge parity (#/admin/plugins)', () => {
  test('summarizePluginDeployment computes Home registered/enabled + worker loaded/total via Map (distinguishing Home 3, worker 4/4, and disabled/unmounted 0/4)', async () => {
    const summaryModulePath = '@/features/plugins/plugin-deployment-summary'
    const { summarizePluginDeployment } = (await import(summaryModulePath)) as {
      summarizePluginDeployment: (
        plugins: readonly PluginStoreEntry[],
        nodeReports: SystemNodePluginReportSnapshot | null | undefined,
      ) => Map<
        string,
        {
          pluginId: string
          homeRegistered: boolean
          homeEnabled: boolean
          homeLoaded: boolean
          workerLoaded: number
          workerTotal: number
          workerBadge: string
        }
      >
    }

    expect(typeof summarizePluginDeployment).toBe('function')

    const plugins: PluginStoreEntry[] = [
      createPluginEntry({
        id: 'quota-claude',
        registered: true,
        enabled: true,
        effectiveEnabled: true,
      }),
      createPluginEntry({
        id: 'quota-codex',
        registered: true,
        enabled: true,
        effectiveEnabled: true,
      }),
      createPluginEntry({
        id: 'home-only-plugin',
        registered: true,
        enabled: true,
        effectiveEnabled: true,
      }),
      createPluginEntry({
        id: 'disabled-plugin',
        installed: true,
        registered: false,
        enabled: false,
        effectiveEnabled: false,
      }),
    ]

    const makeReport = (
      nodeId: string,
      entries: Array<{ id: string; loadStatus: string | null }>,
      ok = true,
    ): SystemPluginReportStatus => ({
      schemaVersion: 1,
      task: 'sync',
      nodeType: 'cpa',
      nodeId,
      clientIp: '10.0.0.10',
      status: ok ? 'success' : 'failed',
      phase: 'loaded',
      ok,
      updatedAt: '2026-12-31T00:00:00Z',
      platform: { goos: 'linux', goarch: 'amd64' },
      plugins: entries.map((entry) => ({
        id: entry.id,
        installStatus: 'installed',
        loadStatus: entry.loadStatus,
        deleteStatus: null,
        fields: {},
      })),
    })

    const nodeReports: SystemNodePluginReportSnapshot = {
      fetchedAt: '2026-12-31T00:00:00Z',
      pluginReportRequired: true,
      pluginReportStatuses: [],
      nodes: [
        createWorkerNode('worker-1', [
          makeReport('worker-1', [
            { id: 'quota-claude', loadStatus: 'loaded' },
            { id: 'quota-codex', loadStatus: 'loaded' },
            { id: 'disabled-plugin', loadStatus: 'unloaded' },
          ]),
          // Duplicate report on same worker must not double-count.
          makeReport('worker-1', [{ id: 'quota-claude', loadStatus: 'loaded' }]),
        ]),
        createWorkerNode('worker-2', [
          makeReport('worker-2', [
            { id: 'quota-claude', loadStatus: 'loaded' },
            { id: 'quota-codex', loadStatus: 'loaded' },
          ]),
        ]),
        createWorkerNode('worker-3', [
          makeReport('worker-3', [
            { id: 'quota-claude', loadStatus: 'loaded' },
            { id: 'quota-codex', loadStatus: 'failed' },
          ]),
        ]),
        createWorkerNode('worker-4', [
          makeReport('worker-4', [{ id: 'quota-claude', loadStatus: 'loaded' }]),
          makeReport('worker-4', [{ id: 'disabled-plugin', loadStatus: 'loaded' }], false),
        ]),
      ],
    }

    const summaryMap = summarizePluginDeployment(plugins, nodeReports)
    expect(summaryMap).toBeInstanceOf(Map)
    expect(summaryMap.size).toBe(4)

    // 3 plugins loaded on Home.
    const homeLoadedCount = [...summaryMap.values()].filter((item) => item.homeLoaded).length
    expect(homeLoadedCount).toBe(3)

    // Worker-loaded on all 4 workers (4/4).
    expect(summaryMap.get('quota-claude')).toMatchObject({
      pluginId: 'quota-claude',
      homeRegistered: true,
      homeEnabled: true,
      homeLoaded: true,
      workerLoaded: 4,
      workerTotal: 4,
      workerBadge: '4/4',
    })

    // Partial worker rollout (2/4; failed loadStatus on worker-3 excluded).
    expect(summaryMap.get('quota-codex')).toMatchObject({
      pluginId: 'quota-codex',
      homeRegistered: true,
      homeEnabled: true,
      homeLoaded: true,
      workerLoaded: 2,
      workerTotal: 4,
      workerBadge: '2/4',
    })

    // Home-only plugin (registered/enabled on Home, 0/4 on workers).
    expect(summaryMap.get('home-only-plugin')).toMatchObject({
      pluginId: 'home-only-plugin',
      homeRegistered: true,
      homeEnabled: true,
      homeLoaded: true,
      workerLoaded: 0,
      workerTotal: 4,
      workerBadge: '0/4',
    })

    // Disabled/unmounted plugin (not loaded on Home, 0/4 on workers; failed report on worker-4 excluded).
    expect(summaryMap.get('disabled-plugin')).toMatchObject({
      pluginId: 'disabled-plugin',
      homeRegistered: false,
      homeEnabled: false,
      homeLoaded: false,
      workerLoaded: 0,
      workerTotal: 4,
      workerBadge: '0/4',
    })

    // Null nodeReports degrades cleanly to 0/0 without throwing.
    const noNodesMap = summarizePluginDeployment(plugins, null)
    expect(noNodesMap.get('quota-claude')).toMatchObject({
      homeLoaded: true,
      workerLoaded: 0,
      workerTotal: 0,
      workerBadge: '0/0',
    })
  })
})
