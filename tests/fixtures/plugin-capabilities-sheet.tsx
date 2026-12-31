import { Window } from 'happy-dom'
import assert from 'node:assert/strict'

const browser = new Window({ url: 'http://parity.test' })
for (const key of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'NodeFilter',
  'DocumentFragment',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'HTMLButtonElement',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'CustomEvent',
  'Event',
  'KeyboardEvent',
  'MouseEvent',
]) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: key === 'window' ? browser : (browser as any)[key],
  })
}
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
})

const React = await import('react')
const { act } = React
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider, notifyManager } = await import('@tanstack/react-query')
const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const axios = (await import('axios')).default
const { en } = await import('../../src/lib/i18n/locales/en')
const { useSessionStore } = await import('../../src/stores/session-store')
const { useCapabilityStore } = await import('../../src/stores/capability-store')
const { TooltipProvider } = await import('../../src/components/ui/tooltip')
const { PluginDetailSheet } = await import('../../src/features/plugins/plugin-detail-sheet')

const testI18n = createInstance()
await testI18n.use(initReactI18next).init({
  resources: { en },
  lng: 'en',
  fallbackLng: 'en',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
})

notifyManager.setScheduler(queueMicrotask)
const queryClient = new QueryClient({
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
    ...useCapabilityStore.getState().capabilities,
    nodes: true,
    topology: true,
  },
})

const requests: Array<{
  config: any
  resolve: (response: any) => void
  reject: (error: unknown) => void
}> = []
const recordedRequests: Array<{ method: string; url: string; data?: unknown }> = []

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

const container = browser.document.createElement('div') as unknown as HTMLElement
browser.document.body.appendChild(container as never)
const root = createRoot(container)

const plugin = {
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
  installType: 'binary' as const,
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
}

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

const bodyText = browser.document.body.textContent ?? ''
assert.ok(bodyText.includes('OAuth'), 'expected OAuth badge')
assert.ok(bodyText.includes('Quota'), 'expected Quota badge')
assert.ok(bodyText.includes('Reset'), 'expected Reset badge')
assert.match(bodyText, /Home Registered|Workers/i)

const oauthLink = Array.from(browser.document.body.querySelectorAll('a, button')).find((el) => {
  const href = el.getAttribute('href') ?? ''
  const label = el.textContent ?? ''
  return href.includes('/admin/oauth') || /oauth\s*login/i.test(label)
})
assert.ok(oauthLink, 'expected OAuth Login link/button to /admin/oauth')
assert.ok(bodyText.includes('/v0'), 'expected /v0 deprecation note')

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
assert.ok(queryButton, 'expected Query Quota button')
await act(async () => {
  queryButton!.click()
})

const quotaReqIndex = requests.findIndex(
  (req) =>
    (req.config.method ?? 'get').toLowerCase() === 'post' &&
    (req.config.url ?? '').includes('/plugins/opencode-go-oauth/quota'),
)
assert.ok(quotaReqIndex >= 0, 'expected POST /plugins/opencode-go-oauth/quota request')
const quotaReq = requests.splice(quotaReqIndex, 1)[0]!
await act(async () => {
  quotaReq.resolve({
    config: quotaReq.config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: {
      subscription: { plan: 'Pro', tierName: 'Plus' },
      summary: [{ key: 'remaining', label: 'Remaining', value: 88, unit: '%' }],
      groups: [],
    },
  })
})

assert.ok(
  recordedRequests.some(
    (req) => req.method === 'post' && req.url.includes('/plugins/opencode-go-oauth/quota'),
  ),
)

await act(async () => {
  root.unmount()
})
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20))
})
await browser.happyDOM.close()
