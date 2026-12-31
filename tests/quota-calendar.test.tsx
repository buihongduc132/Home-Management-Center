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

import { TooltipProvider } from '@/components/ui/tooltip'
import type { QuotaCredential, QuotaWindow } from '@/lib/api/management/quota'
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
  notifyManager.setScheduler(queueMicrotask)
  queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false, refetchOnWindowFocus: false } },
  })
  useSessionStore.setState({
    baseUrl: 'http://parity.test',
    managementKey: 'synthetic-parity-key',
    status: 'connected',
    connectedAt: 'parity-calendar-1',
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
  axios.defaults.adapter = (config) =>
    new Promise((resolve, reject) => {
      requests.push({ config, resolve, reject })
    })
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
    used: 20,
    remaining: 80,
    limit: 100,
    usedRatio: 0.2,
    remainingRatio: 0.8,
    isUnlimited: false,
    resetAt: '2026-12-31T10:00:00.000Z',
    windowSeconds: 18000,
    periodUnit: 'hour',
    periodValue: 5,
    observedAt: '2026-12-31T06:00:00.000Z',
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
    observedAt: '2026-12-31T06:00:00.000Z',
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

describe('Weekly Quota Calendar (#/admin/quota)', () => {
  test('buildWeeklyQuotaCalendar builds 7 YYYY-MM-DD day columns and buckets in-range vs unscheduled credentials', async () => {
    const calendarModulePath = '@/features/quota/quota-calendar'
    const { buildWeeklyQuotaCalendar } = (await import(calendarModulePath)) as {
      buildWeeklyQuotaCalendar: (
        items: readonly QuotaCredential[],
        nowMs?: number,
      ) => {
        days: Array<{ dateKey: string; items: QuotaCredential[] }>
        unscheduled: QuotaCredential[]
      }
    }

    expect(typeof buildWeeklyQuotaCalendar).toBe('function')

    const nowMs = Date.parse('2026-12-31T08:00:00.000Z')
    const day0Reset = '2026-12-31T14:30:00.000Z'
    const day2Reset = '2027-01-02T09:15:00.000Z'
    const beyond7dReset = '2027-01-10T09:00:00.000Z'

    const items: QuotaCredential[] = [
      createQuotaCredential({
        id: 'today-cred',
        provider: 'claude',
        earliestResetAt: day0Reset,
        primaryWindows: [createWindow({ resetAt: day0Reset })],
      }),
      createQuotaCredential({
        id: 'day2-cred',
        provider: 'codex',
        earliestResetAt: null,
        primaryWindows: [createWindow({ resetAt: day2Reset })],
      }),
      createQuotaCredential({
        id: 'null-reset-cred',
        provider: 'xai',
        earliestResetAt: null,
        primaryWindows: [],
      }),
      createQuotaCredential({
        id: 'invalid-reset-cred',
        provider: 'antigravity',
        earliestResetAt: 'not-a-valid-date',
        primaryWindows: [createWindow({ resetAt: 'invalid-iso' })],
      }),
      createQuotaCredential({
        id: 'beyond-7d-cred',
        provider: 'opencode-go',
        earliestResetAt: beyond7dReset,
        primaryWindows: [createWindow({ resetAt: beyond7dReset })],
      }),
    ]

    const calendar = buildWeeklyQuotaCalendar(items, nowMs)
    expect(calendar.days).toHaveLength(7)
    expect(calendar.days[0]?.dateKey).toBe('2026-12-31')
    expect(calendar.days[2]?.dateKey).toBe('2027-01-02')
    expect(calendar.days[0]?.items.map((item) => item.id)).toEqual(['today-cred'])
    expect(calendar.days[2]?.items.map((item) => item.id)).toEqual(['day2-cred'])
    expect(calendar.unscheduled.map((item) => item.id)).toEqual([
      'null-reset-cred',
      'invalid-reset-cred',
      'beyond-7d-cred',
    ])
  })

  test('QuotaTimelinePage renders weekly calendar by default, filters by provider pill, and toggles to Cards view', async () => {
    const { QuotaTimelinePage } = await import('@/features/quota/quota-timeline-page')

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

    const credentialsReq = takeRequest('/quota/credentials', 'get')
    const providersReq = takeRequest('/credentials/quota/providers', 'get')

    await resolveJson(providersReq, {
      providers: [
        { provider: 'claude', display_name: 'Claude', plugin_id: 'quota-claude' },
        { provider: 'codex', display_name: 'Codex', plugin_id: 'quota-codex' },
      ],
    })

    await resolveJson(credentialsReq, {
      total: 2,
      items: [
        {
          credential_id: 'claude-cal-1',
          auth_index: 'claude-cal-1',
          name: 'claude-cal-1',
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
              used_ratio: 0.2,
              remaining_ratio: 0.8,
              reset_at: future2h,
            },
          ],
        },
        {
          credential_id: 'codex-cal-1',
          auth_index: 'codex-cal-1',
          name: 'codex-cal-1',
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
              used_ratio: 0.35,
              remaining_ratio: 0.65,
              reset_at: future2d,
            },
          ],
        },
      ],
    })

    const calendarEl = container.querySelector('[data-testid="quota-weekly-calendar"]')
    expect(calendarEl).not.toBeNull()
    expect(calendarEl?.textContent ?? '').toContain('claude-cal-1')
    expect(calendarEl?.textContent ?? '').toContain('codex-cal-1')

    // Click the Claude provider filter pill and verify Codex is filtered out.
    const buttons = Array.from(container.querySelectorAll('button'))
    const claudePill = buttons.find((btn) => btn.textContent?.trim().includes('Claude'))
    expect(claudePill).toBeDefined()
    await act(async () => {
      claudePill!.click()
    })

    const filteredText = container.querySelector('[data-testid="quota-weekly-calendar"]')?.textContent ?? ''
    expect(filteredText).toContain('claude-cal-1')
    expect(filteredText).not.toContain('codex-cal-1')

    // Toggle to Cards view and verify the weekly calendar element is replaced.
    const cardsToggle = Array.from(container.querySelectorAll('button')).find((btn) =>
      /cards/i.test(btn.textContent ?? ''),
    )
    expect(cardsToggle).toBeDefined()
    await act(async () => {
      cardsToggle!.click()
    })
    expect(container.querySelector('[data-testid="quota-weekly-calendar"]')).toBeNull()
  })
})
