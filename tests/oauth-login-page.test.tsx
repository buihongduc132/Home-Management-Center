import { existsSync } from 'node:fs'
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

import { navigationGroups } from '@/components/shell/navigation'
import { TooltipProvider } from '@/components/ui/tooltip'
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
let recordedRequests: Array<{ method: string; url: string; params?: unknown }> = []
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
    connectedAt: 'parity-oauth-1',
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
      params: config.params,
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

describe('Standalone OAuth Login Page (#/admin/oauth)', () => {
  test('navigationGroups includes /admin/oauth and route files export Route', async () => {
    const navItems = navigationGroups.flatMap((group) => group.items)
    const oauthItem = navItems.find((item) => item.to === ('/admin/oauth' as string))
    expect(oauthItem).toBeDefined()

    const adminOAuthPath = resolve(import.meta.dir, '../src/routes/admin.oauth.tsx')
    const redirectOAuthPath = resolve(import.meta.dir, '../src/routes/oauth.tsx')
    expect(existsSync(adminOAuthPath)).toBe(true)
    expect(existsSync(redirectOAuthPath)).toBe(true)

    const adminOAuthRoute = (await import('@/routes/admin.oauth')) as { Route?: unknown }
    const redirectOAuthRoute = (await import('@/routes/oauth')) as { Route?: unknown }
    expect(adminOAuthRoute.Route).toBeDefined()
    expect(redirectOAuthRoute.Route).toBeDefined()

    const { managementRouteTree } = await import('@/app/router/management-route-tree')
    const childPaths = Object.values(
      (managementRouteTree.children ?? {}) as Record<
        string,
        { path?: string; options?: { path?: string } }
      >,
    ).map((route) => route.path ?? route.options?.path)
    expect(childPaths).toContain('/admin/oauth')
    expect(childPaths).toContain('/oauth')
  })

  test('OAuthLoginPage renders providers, starts OAuth and displays Auth URL, then cancels via DELETE /oauth/session', async () => {
    const oauthPagePath = '@/features/oauth/oauth-login-page'
    const { OAuthLoginPage } = (await import(oauthPagePath)) as {
      OAuthLoginPage: React.ComponentType<{ initialProvider?: string }>
    }
    expect(typeof OAuthLoginPage).toBe('function')

    await act(async () => {
      root.render(
        <I18nextProvider i18n={testI18n}>
          <QueryClientProvider client={queryClient}>
            <TooltipProvider>
              <OAuthLoginPage />
            </TooltipProvider>
          </QueryClientProvider>
        </I18nextProvider>,
      )
    })

    // Resolve initial workbench queries (credentials snapshot + plugin OAuth providers).
    const credentialsReq = takeRequest('/credentials', 'get')
    await resolveJson(credentialsReq, { total: 0, items: [] })
    const pluginsReq = takeRequest('/plugins', 'get')
    await resolveJson(pluginsReq, {
      plugins: [
        {
          id: 'opencode-go-oauth',
          name: 'OpenCode Go OAuth',
          registered: true,
          enabled: true,
          effective_enabled: true,
          oauth_providers: ['opencode-go'],
        },
      ],
    })

    // Core OAuth providers should be rendered.
    const text = container.textContent ?? ''
    expect(text.toLowerCase()).toContain('claude')
    expect(text.toLowerCase()).toContain('codex')

    // Click Start OAuth button.
    const startButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      /start\s*oauth/i.test(btn.textContent ?? ''),
    )
    expect(startButton).toBeDefined()
    await act(async () => {
      startButton!.click()
    })

    const authUrlReq = takeRequest('/oauth/auth-url', 'get')
    await resolveJson(authUrlReq, {
      url: 'https://auth.example.test/oauth/authorize?state=oauth-state-123',
      state: 'oauth-state-123',
    })

    // Returned Auth URL must be displayed on the page.
    expect(container.textContent ?? '').toContain(
      'https://auth.example.test/oauth/authorize?state=oauth-state-123',
    )

    // Click Cancel button and verify cancelOAuth (DELETE /oauth/session) is called.
    const cancelButton = Array.from(container.querySelectorAll('button')).find((btn) =>
      /cancel/i.test(btn.textContent ?? ''),
    )
    expect(cancelButton).toBeDefined()
    await act(async () => {
      cancelButton!.click()
    })

    const cancelReq = takeRequest('/oauth/session', 'delete')
    await resolveJson(cancelReq, { ok: true })
    expect(
      recordedRequests.some(
        (req) => req.method === 'delete' && req.url.includes('/oauth/session'),
      ),
    ).toBe(true)
  })
})
