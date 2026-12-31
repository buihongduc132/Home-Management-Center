import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'

import {
  QueryClient,
  QueryClientProvider,
  defaultScheduler,
  notifyManager,
} from '@tanstack/react-query'

import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createInstance } from 'i18next'
import { type Root, createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'

import type { PluginStoreEntry } from '@/lib/api/management/plugin-store'
import { en } from '@/lib/i18n/locales/en'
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
  NodeFilter: browser.NodeFilter,
  DocumentFragment: browser.DocumentFragment,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement,
  HTMLButtonElement: browser.HTMLButtonElement,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  IntersectionObserver: browser.IntersectionObserver,
  CustomEvent: browser.CustomEvent,
  Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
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
let recordedRequests: Array<{ method: string; url: string; data?: unknown }> = []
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
    connectedAt: 'parity-plugin-1',
  })
  useCapabilityStore.setState({
    status: 'ready',
    runtimeMode: 'home',
    capabilities: {
      ...originalCapabilities.capabilities,
      nodes: true,
      topology: true,
    },
  })
  axios.defaults.adapter = (config) => {
    recordedRequests.push({
      method: (config.method ?? 'get').toLowerCase(),
      url: config.url ?? '',
      data: config.data,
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

function createPluginEntry(overrides: Partial<PluginStoreEntry> = {}): PluginStoreEntry {
  return {
    storeId: 'official/opencode-go-oauth',
    sourceId: 'official',
    sourceName: 'Official',
    sourceUrl: 'https://example.com/store.json',
    id: 'opencode-go-oauth',
    name: 'OpenCode Go OAuth',
    description: 'OAuth and quota plugin',
    author: 'team',
    version: '1.2.0',
    repository: 'router-for-me/opencode-go-oauth',
    installType: 'binary',
    authRequired: true,
    platforms: [],
    logo: '',
    homepage: '',
    license: 'MIT',
    tags: [],
    installed: true,
    installedVersion: '1.2.0',
    path: '/plugins/opencode-go-oauth',
    configured: true,
    registered: true,
    enabled: true,
    effectiveEnabled: true,
    updateAvailable: false,
    ...overrides,
  }
}

describe('Plugin Capabilities & Detail Sheet Extraction (#/admin/plugins)', () => {
  test('plugins-workbench-page.tsx god-file line count is strictly <= 1900 after extracting PluginDetailSheet', () => {
    const workbenchPath = resolve(
      import.meta.dir,
      '../src/features/plugins/plugins-workbench-page.tsx',
    )
    const lineCount = readFileSync(workbenchPath, 'utf8').split('\n').length
    expect(lineCount).toBeLessThanOrEqual(1900)
  })

  test('PluginDetailSheet renders capability badges, /admin/oauth link when supportsOAuth=true, /v8 Quota Probe calling queryPluginQuota, and /v0 deprecation note', async () => {
    const { TooltipProvider } = await import('@/components/ui/tooltip')
    const sheetModulePath = '@/features/plugins/plugin-detail-sheet'
    const { PluginDetailSheet } = (await import(sheetModulePath)) as {
      PluginDetailSheet: React.ComponentType<{
        plugin: PluginStoreEntry | null
        onClose: () => void
        onManageAuth: () => void
        onOpenConfig: (plugin: PluginStoreEntry) => void
        reports: unknown[]
        supportsOAuth?: boolean
        supportsQuota?: boolean
        supportsReset?: boolean
        workerSummary?: { workerLoaded: number; workerTotal: number }
      }>
    }
    expect(typeof PluginDetailSheet).toBe('function')

    const plugin = createPluginEntry()

    await act(async () => {
      root.render(
        <I18nextProvider i18n={testI18n}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <PluginDetailSheet
                plugin={plugin}
                onClose={() => {}}
                onManageAuth={() => {}}
                onOpenConfig={() => {}}
                reports={[]}
                supportsOAuth={true}
                supportsQuota={true}
                supportsReset={true}
                workerSummary={{ workerLoaded: 4, workerTotal: 4 }}
              />
            </TooltipProvider>
          </QueryClientProvider>
        </I18nextProvider>,
      )
    })

    // Radix Sheet renders in a portal on document.body.
    const bodyText = browser.document.body.textContent ?? ''
    expect(bodyText).toContain('OAuth')
    expect(bodyText).toContain('Quota')
    expect(bodyText).toContain('Reset')
    expect(bodyText).toMatch(/Home Registered|Workers/i)

    // Direct OAuth Login link/button targeting /admin/oauth when supportsOAuth is true.
    const oauthLink = Array.from(browser.document.body.querySelectorAll('a, button')).find((el) => {
      const href = el.getAttribute('href') ?? ''
      const label = el.textContent ?? ''
      return href.includes('/admin/oauth') || /oauth\s*login/i.test(label)
    })
    expect(oauthLink).toBeDefined()

    // Legacy /v0-menu deprecation note.
    expect(bodyText).toContain('/v0')

    // /v8 Quota Probe section: fill or select auth_index and trigger Query Quota -> POST /plugins/:id/quota.
    const authInput = browser.document.body.querySelector(
      'input[data-testid="plugin-quota-auth-index"], input',
    ) as HTMLInputElement | null
    if (authInput) {
      await act(async () => {
        authInput.value = 'cred-auth-1'
        authInput.dispatchEvent(new browser.Event('input', { bubbles: true }) as unknown as Event)
        authInput.dispatchEvent(new browser.Event('change', { bubbles: true }) as unknown as Event)
      })
    }

    const queryButton = Array.from(browser.document.body.querySelectorAll('button')).find((btn) =>
      /query\s*quota/i.test(btn.textContent ?? ''),
    )
    expect(queryButton).toBeDefined()
    await act(async () => {
      queryButton!.click()
    })

    const quotaReq = takeRequest('/plugins/opencode-go-oauth/quota', 'post')
    await resolveJson(quotaReq, {
      subscription: { plan: 'Pro', tierName: 'Plus' },
      summary: [{ key: 'remaining', label: 'Remaining', value: 88, unit: '%' }],
      groups: [],
    })

    expect(
      recordedRequests.some(
        (req) => req.method === 'post' && req.url.includes('/plugins/opencode-go-oauth/quota'),
      ),
    ).toBe(true)
  })
})
