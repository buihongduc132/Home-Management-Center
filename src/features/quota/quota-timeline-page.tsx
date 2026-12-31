import { useMemo, useState } from 'react'

import { useQuery } from '@tanstack/react-query'

import { AlertTriangle, Clock, Loader2, Plug, RefreshCw, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { TableEmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'
import { TableSurface, TableSurfaceContent, TableSurfaceHeader } from '@/components/shared/table-surface'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchQuotaProviders } from '@/lib/api/management/plugin-quota'
import {
  type QuotaCredential,
  type QuotaStatus,
  type QuotaWindow,
  fetchQuotaSnapshot,
  toQuotaApiError,
} from '@/lib/api/management/quota'
import { cn } from '@/lib/utils'
import { useSessionStore } from '@/stores/session-store'
import { useConsoleUiStore } from '@/stores/ui-store'

export type QuotaTimelineProviderInput = {
  provider: string
  name?: string | null
  displayName?: string | null
}

export type QuotaTimelineProviderGroup = {
  provider: string
  displayName: string
  items: QuotaCredential[]
}

const DEFAULT_PROVIDER_NAMES = new Map<string, string>([
  ['claude', 'Claude'],
  ['codex', 'Codex'],
  ['antigravity', 'Antigravity'],
  ['xai', 'xAI'],
  ['opencode-go', 'OpenCode Go'],
])

const PROGRESS_TONE_CLASSES: Record<QuotaStatus, string> = {
  healthy: 'bg-success',
  low: 'bg-warning',
  exhausted: 'bg-destructive',
  error: 'bg-destructive',
  unknown: 'bg-muted-foreground/40',
  unsupported: 'bg-info/60',
}

function normalizeProviderKey(value: string | null | undefined): string {
  const normalized = value?.trim().toLowerCase() ?? ''
  return normalized || 'unknown'
}

function resolveProviderDisplayName(
  canonicalProvider: string,
  providerLabels: ReadonlyMap<string, string>,
  rawProvider?: string,
): string {
  return (
    providerLabels.get(canonicalProvider) ??
    DEFAULT_PROVIDER_NAMES.get(canonicalProvider) ??
    (rawProvider?.trim() || canonicalProvider)
  )
}

export function groupQuotaTimelineByProvider(
  items: readonly QuotaCredential[],
  providers: readonly QuotaTimelineProviderInput[] = [],
): Map<string, QuotaTimelineProviderGroup> {
  const providerLabels = new Map<string, string>()
  for (const entry of providers) {
    const key = normalizeProviderKey(entry.provider)
    const label = entry.displayName?.trim() || entry.name?.trim()
    if (label) {
      providerLabels.set(key, label)
    }
  }

  const grouped = new Map<string, QuotaTimelineProviderGroup>()
  for (const item of items) {
    const key = normalizeProviderKey(item.provider)
    let group = grouped.get(key)
    if (!group) {
      group = {
        provider: key,
        displayName: resolveProviderDisplayName(key, providerLabels, item.provider),
        items: [],
      }
      grouped.set(key, group)
    }
    group.items.push(item)
  }

  return grouped
}

function resolveRemainingPercent(window: QuotaWindow): number | null {
  if (window.remainingRatio !== null && Number.isFinite(window.remainingRatio)) {
    return Math.round(Math.max(0, Math.min(1, window.remainingRatio)) * 100)
  }
  if (window.usedRatio !== null && Number.isFinite(window.usedRatio)) {
    return Math.round(Math.max(0, Math.min(1, 1 - window.usedRatio)) * 100)
  }
  if (
    window.remaining !== null &&
    window.limit !== null &&
    Number.isFinite(window.remaining) &&
    Number.isFinite(window.limit) &&
    window.limit > 0
  ) {
    return Math.round(Math.max(0, Math.min(1, window.remaining / window.limit)) * 100)
  }
  return null
}

function formatResetCountdown(isoTimestamp: string | null | undefined, nowMs = Date.now()): string | null {
  if (!isoTimestamp) return null
  const targetMs = Date.parse(isoTimestamp)
  if (!Number.isFinite(targetMs)) return null
  const diffMs = targetMs - nowMs
  if (diffMs <= 0) return '0m'

  const totalMinutes = Math.max(1, Math.round(diffMs / 60_000))
  if (totalMinutes < 60) {
    return `${totalMinutes}m`
  }

  const totalHours = Math.floor(totalMinutes / 60)
  const remainingMinutes = totalMinutes % 60
  if (totalHours < 24) {
    return remainingMinutes > 0 ? `${totalHours}h ${remainingMinutes}m` : `${totalHours}h`
  }

  const days = Math.floor(totalHours / 24)
  const remainingHours = totalHours % 24
  return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`
}

function getStatusBadgeVariant(
  status: QuotaStatus,
): 'success' | 'warning' | 'destructive' | 'unknown' | 'unsupported' {
  switch (status) {
    case 'healthy':
      return 'success'
    case 'low':
      return 'warning'
    case 'exhausted':
    case 'error':
      return 'destructive'
    case 'unsupported':
      return 'unsupported'
    default:
      return 'unknown'
  }
}

function getStatusBadgeLabel(credential: QuotaCredential, t: (key: string) => string): string {
  if (credential.status === 'unsupported' || credential.collectionStatus === 'unsupported') {
    return t('quotaTimelinePage.status.unsupported')
  }
  if (credential.status === 'error' || credential.collectionStatus === 'failed') {
    return t('quotaTimelinePage.status.error')
  }
  if (credential.status === 'exhausted') {
    return t('quotaTimelinePage.status.exhausted')
  }
  if (credential.status === 'low') {
    return t('quotaTimelinePage.status.low')
  }
  if (credential.status === 'healthy') {
    return t('quotaTimelinePage.status.healthy')
  }
  return t('quotaTimelinePage.status.unknown')
}

function QuotaTimelineWindowRow({ window }: { window: QuotaWindow }) {
  const { t } = useTranslation()
  const percent = resolveRemainingPercent(window)
  const label = window.label?.trim() || window.scopeId?.trim() || window.id
  const resetCountdown = formatResetCountdown(window.resetAt)

  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-foreground truncate font-medium">{label}</span>
        <div className="text-muted-foreground flex shrink-0 items-center gap-2 tabular-nums">
          {resetCountdown ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden="true" />
              {t('quotaTimelinePage.resetIn', { countdown: resetCountdown })}
            </span>
          ) : null}
          {percent !== null ? <span className="font-medium">{percent}%</span> : null}
        </div>
      </div>
      {percent !== null ? (
        <div
          className="bg-muted h-2 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div
            className={cn('h-full rounded-full transition-all', PROGRESS_TONE_CLASSES[window.status])}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
    </div>
  )
}

function QuotaTimelineCredentialRow({ credential }: { credential: QuotaCredential }) {
  const { t } = useTranslation()
  const windows =
    credential.primaryWindows.length > 0 ? credential.primaryWindows : credential.windows
  const earliestCountdown = formatResetCountdown(credential.earliestResetAt)
  const statusLabel = getStatusBadgeLabel(credential, t)
  const effectiveStatus: QuotaStatus =
    credential.status === 'unsupported' || credential.collectionStatus === 'unsupported'
      ? 'unsupported'
      : credential.status === 'error' || credential.collectionStatus === 'failed'
        ? 'error'
        : credential.status

  return (
    <div className="bg-card grid gap-2.5 rounded-md border p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{credential.name || credential.id}</p>
          {credential.account && credential.account !== credential.name ? (
            <p className="text-muted-foreground truncate text-xs">{credential.account}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {earliestCountdown ? (
            <Badge variant="outline" className="gap-1 tabular-nums">
              <Clock className="size-3" aria-hidden="true" />
              {t('quotaTimelinePage.resetIn', { countdown: earliestCountdown })}
            </Badge>
          ) : null}
          <Badge variant={getStatusBadgeVariant(effectiveStatus)}>{statusLabel}</Badge>
        </div>
      </div>

      {windows.length > 0 ? (
        <div className="grid gap-2">
          {windows.map((window) => (
            <QuotaTimelineWindowRow key={window.id} window={window} />
          ))}
        </div>
      ) : null}

      {credential.lastError?.message ? (
        <p className="text-destructive flex items-center gap-1.5 text-xs">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{credential.lastError.message}</span>
        </p>
      ) : null}
    </div>
  )
}

export function QuotaTimelinePage({ initialSearch = '' }: { initialSearch?: string } = {}) {
  const { t } = useTranslation()
  const baseUrl = useSessionStore((state) => state.baseUrl)
  const managementKey = useSessionStore((state) => state.managementKey)
  const sessionStatus = useSessionStore((state) => state.status)
  const openConnectionDialog = useConsoleUiStore((state) => state.openConnectionDialog)
  const [search, setSearch] = useState(initialSearch)

  const connected = sessionStatus === 'connected' && Boolean(baseUrl && managementKey)
  const session = useMemo(
    () => (connected ? { baseUrl, managementKey } : null),
    [baseUrl, connected, managementKey],
  )

  const credentialsQuery = useQuery({
    queryKey: ['quota-timeline', 'credentials', baseUrl],
    enabled: Boolean(session),
    queryFn: async ({ signal }) => {
      try {
        return await fetchQuotaSnapshot(session!, { limit: 200, offset: 0, sort: 'reset_at_asc' }, signal)
      } catch (error) {
        throw toQuotaApiError(error)
      }
    },
  })

  const providersQuery = useQuery({
    queryKey: ['quota-timeline', 'providers', baseUrl],
    enabled: Boolean(session),
    queryFn: ({ signal }) => fetchQuotaProviders(session!, signal),
  })

  const filteredItems = useMemo(() => {
    const items = credentialsQuery.data?.items ?? []
    const needle = search.trim().toLowerCase()
    if (!needle) return items
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(needle) ||
        item.id.toLowerCase().includes(needle) ||
        item.provider.toLowerCase().includes(needle) ||
        (item.account?.toLowerCase().includes(needle) ?? false),
    )
  }, [credentialsQuery.data?.items, search])

  const groupedProviders = useMemo(
    () => groupQuotaTimelineByProvider(filteredItems, providersQuery.data ?? []),
    [filteredItems, providersQuery.data],
  )

  if (!connected) {
    return (
      <section className="mx-auto grid w-full max-w-5xl gap-4">
        <div className="bg-card rounded-lg border p-6 shadow-sm">
          <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 gap-4">
              <div className="bg-primary/10 text-primary flex size-11 shrink-0 items-center justify-center rounded-md">
                <Plug className="size-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-normal">
                  {t('quotaTimelinePage.disconnected.title')}
                </h1>
                <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
                  {t('quotaTimelinePage.disconnected.description')}
                </p>
              </div>
            </div>
            <Button className="md:shrink-0" onClick={openConnectionDialog}>
              <Plug className="size-4" aria-hidden="true" />
              {t('quotaTimelinePage.disconnected.action')}
            </Button>
          </div>
        </div>
      </section>
    )
  }

  if (credentialsQuery.isPending) {
    return (
      <section className="grid gap-4">
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-48 rounded-lg" />
      </section>
    )
  }

  if (credentialsQuery.isError) {
    return (
      <section className="mx-auto grid w-full max-w-5xl gap-4">
        <div className="bg-card rounded-lg border p-6 shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 gap-3">
              <AlertTriangle className="text-destructive mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="text-lg font-semibold">{t('quotaTimelinePage.error.title')}</h1>
                <p className="text-muted-foreground mt-1 text-sm">
                  {credentialsQuery.error?.message || t('quotaTimelinePage.error.description')}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                void credentialsQuery.refetch()
                void providersQuery.refetch()
              }}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              {t('quotaTimelinePage.actions.refresh')}
            </Button>
          </div>
        </div>
      </section>
    )
  }

  const providerGroups = [...groupedProviders.values()]
  const isFetching = credentialsQuery.isFetching || providersQuery.isFetching

  return (
    <section className="grid w-full gap-4">
      <PageHeader
        title={t('quotaTimelinePage.header.title')}
        description={t('quotaTimelinePage.header.description')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                className="pl-9"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('quotaTimelinePage.filters.search')}
              />
            </div>
            <Button
              variant="outline"
              disabled={isFetching}
              onClick={() => {
                void credentialsQuery.refetch()
                void providersQuery.refetch()
              }}
            >
              {isFetching ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="size-4" aria-hidden="true" />
              )}
              {t('quotaTimelinePage.actions.refresh')}
            </Button>
          </div>
        }
      />

      {providerGroups.length === 0 ? (
        <TableSurface>
          <TableSurfaceContent>
            <TableEmptyState
              className="m-0"
              kind={search.trim() ? 'filtered-empty' : 'empty'}
              title={t(
                search.trim()
                  ? 'quotaTimelinePage.empty.noMatchesTitle'
                  : 'quotaTimelinePage.empty.title',
              )}
              description={t(
                search.trim()
                  ? 'quotaTimelinePage.empty.noMatchesDescription'
                  : 'quotaTimelinePage.empty.description',
              )}
            />
          </TableSurfaceContent>
        </TableSurface>
      ) : (
        <div className="grid gap-4">
          {providerGroups.map((group) => (
            <TableSurface key={group.provider}>
              <TableSurfaceHeader
                title={group.displayName}
                description={t('quotaTimelinePage.provider.count', { count: group.items.length })}
              />
              <TableSurfaceContent>
                <div className="grid gap-3 md:grid-cols-2">
                  {group.items.map((credential) => (
                    <QuotaTimelineCredentialRow key={credential.id} credential={credential} />
                  ))}
                </div>
              </TableSurfaceContent>
            </TableSurface>
          ))}
        </div>
      )}
    </section>
  )
}
