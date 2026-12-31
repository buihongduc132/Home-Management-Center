import { type ReactNode, useEffect, useRef, useState } from 'react'

import {
  AlertTriangle,
  ExternalLink,
  Gauge,
  KeyRound,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { queryPluginQuota } from '@/lib/api/management/plugin-quota'
import type { PluginStoreEntry } from '@/lib/api/management/plugin-store'
import type { SystemPluginReportStatus } from '@/lib/api/management/system-nodes'
import { cn } from '@/lib/utils'
import { useSessionStore } from '@/stores/session-store'

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral'

export type PluginReportView = SystemPluginReportStatus & {
  servingHome: string | null
}

export const badgeToneStyles: Record<BadgeTone, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  info: 'border-info/30 bg-info/10 text-info',
  warning: 'border-warning/35 bg-warning/12 text-warning-foreground dark:text-warning',
  danger: 'border-destructive/30 bg-destructive/10 text-destructive',
  neutral: 'border-border bg-muted text-muted-foreground',
}

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: BadgeTone
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium',
        badgeToneStyles[tone],
      )}
    >
      {children}
    </span>
  )
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function getPluginTitle(plugin: PluginStoreEntry) {
  return plugin.name || plugin.id
}

export function getPluginSourceLabel(plugin: PluginStoreEntry) {
  return plugin.sourceName || plugin.sourceId || plugin.sourceUrl
}

export function buildRepositoryUrl(repository: string) {
  const trimmed = repository.trim()
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://github.com/${trimmed.replace(/^\/+/, '')}`
}

export function formatVersion(version: string) {
  const trimmed = version.trim()
  if (!trimmed) return ''
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`
}

export function getInstallTypeLabel(value: string) {
  return value
    .split('-')
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}`)
    .join(' ')
}

export function getAuthTone(plugin: PluginStoreEntry): BadgeTone {
  return plugin.authRequired ? 'warning' : 'neutral'
}

export function getEffectiveTone(plugin: PluginStoreEntry): BadgeTone {
  if (plugin.effectiveEnabled) return 'success'
  if (plugin.installed && !plugin.effectiveEnabled) return 'warning'
  return 'neutral'
}

export function DetailRow({ label, value, href }: { label: string; value: string; href?: string }) {
  const { t } = useTranslation()
  const displayValue = value || t('pluginPage.status.notAvailable')

  return (
    <div className="grid gap-1 sm:grid-cols-[150px_minmax(0,1fr)]">
      <span className="text-muted-foreground text-xs">{label}</span>
      {href ? (
        <a
          className="text-primary inline-flex min-w-0 items-center gap-1 break-all hover:underline"
          href={href}
          target="_blank"
          rel="noreferrer"
        >
          {displayValue}
          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
        </a>
      ) : (
        <span className="min-w-0 break-all">{displayValue}</span>
      )}
    </div>
  )
}

export type PluginDetailSheetProps = {
  plugin: PluginStoreEntry | null
  onClose: () => void
  onManageAuth: () => void
  onOpenConfig: (plugin: PluginStoreEntry) => void
  reports: PluginReportView[]
  supportsOAuth?: boolean
  oauthProvider?: string | null
  supportsQuota?: boolean
  supportsReset?: boolean
  workerSummary?: { workerLoaded: number; workerTotal: number }
}

type QuotaProbeResult = Awaited<ReturnType<typeof queryPluginQuota>>

export function PluginDetailSheet({
  plugin,
  onClose,
  onManageAuth,
  onOpenConfig,
  reports,
  supportsOAuth = false,
  oauthProvider = null,
  supportsQuota = false,
  supportsReset = false,
  workerSummary,
}: PluginDetailSheetProps) {
  const { t } = useTranslation()
  const baseUrl = useSessionStore((state) => state.baseUrl)
  const managementKey = useSessionStore((state) => state.managementKey)
  const [authIndex, setAuthIndex] = useState('')
  const [probePending, setProbePending] = useState(false)
  const [probeError, setProbeError] = useState<string | null>(null)
  const [probeResult, setProbeResult] = useState<QuotaProbeResult | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setAuthIndex('')
    setProbePending(false)
    setProbeError(null)
    setProbeResult(null)
  }, [plugin?.id])

  useEffect(() => () => abortRef.current?.abort(), [])

  if (!plugin) return null

  const repositoryUrl = buildRepositoryUrl(plugin.repository)
  const homepageUrl = /^https?:\/\//i.test(plugin.homepage) ? plugin.homepage : ''
  const oauthHref = `#/admin/oauth${oauthProvider ? `?provider=${encodeURIComponent(oauthProvider)}` : ''}`

  const handleQueryQuota = async () => {
    if (!baseUrl || !managementKey) {
      setProbeError(t('pluginPage.detail.quotaProbeNotConnected'))
      return
    }
    const trimmedIndex = authIndex.trim() || plugin.id
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setProbePending(true)
    setProbeError(null)
    try {
      const result = await queryPluginQuota(
        { baseUrl, managementKey },
        {
          index: trimmedIndex,
          provider: plugin.id,
          plugin: plugin.id,
          direct: true,
        },
        controller.signal,
      )
      if (!controller.signal.aborted) {
        setProbeResult(result)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setProbeResult(null)
        setProbeError(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (!controller.signal.aborted) {
        setProbePending(false)
      }
    }
  }

  return (
    <Sheet open={Boolean(plugin)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{getPluginTitle(plugin)}</SheetTitle>
          <SheetDescription>{plugin.id}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-6">
          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.identity')}</h3>
            <div className="grid gap-2 text-sm">
              <DetailRow
                label={t('pluginPage.fields.source')}
                value={getPluginSourceLabel(plugin)}
              />
              <DetailRow label={t('pluginPage.fields.author')} value={plugin.author} />
              <DetailRow
                label={t('pluginPage.fields.repository')}
                value={plugin.repository}
                href={repositoryUrl}
              />
              <DetailRow
                label={t('pluginPage.fields.homepage')}
                value={plugin.homepage}
                href={homepageUrl}
              />
              <DetailRow label={t('pluginPage.fields.license')} value={plugin.license} />
              <DetailRow
                label={t('pluginPage.fields.installType')}
                value={getInstallTypeLabel(plugin.installType)}
              />
            </div>
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.capabilities')}</h3>
            <div className="flex flex-wrap gap-2">
              <StatusBadge tone={supportsOAuth ? 'info' : 'neutral'}>
                {t('pluginPage.detail.capOAuth')}
              </StatusBadge>
              <StatusBadge tone={supportsQuota ? 'info' : 'neutral'}>
                {t('pluginPage.detail.capQuota')}
              </StatusBadge>
              <StatusBadge tone={supportsReset ? 'info' : 'neutral'}>
                {t('pluginPage.detail.capReset')}
              </StatusBadge>
              <StatusBadge tone={plugin.registered ? 'success' : 'neutral'}>
                {t('pluginPage.detail.capHomeRegistered')}
              </StatusBadge>
              {workerSummary ? (
                <StatusBadge
                  tone={
                    workerSummary.workerTotal > 0 &&
                    workerSummary.workerLoaded === workerSummary.workerTotal
                      ? 'success'
                      : 'neutral'
                  }
                >
                  {t('pluginPage.detail.capWorkers', {
                    loaded: workerSummary.workerLoaded,
                    total: workerSummary.workerTotal,
                  })}
                </StatusBadge>
              ) : null}
            </div>
            {supportsOAuth ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="md" asChild>
                  <a href={oauthHref}>
                    <KeyRound className="size-4" aria-hidden="true" />
                    {t('pluginPage.detail.oauthLogin')}
                  </a>
                </Button>
              </div>
            ) : null}
            <p className="text-muted-foreground rounded-md border border-dashed p-2.5 text-xs leading-5">
              {t('pluginPage.detail.v0DeprecationNote')}
            </p>
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.quotaProbeTitle')}</h3>
            <p className="text-muted-foreground text-xs leading-5">
              {t('pluginPage.detail.quotaProbeDescription')}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                data-testid="plugin-quota-auth-index"
                value={authIndex}
                onChange={(event) => setAuthIndex(event.target.value)}
                placeholder={t('pluginPage.detail.quotaProbePlaceholder')}
                disabled={probePending}
              />
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={probePending}
                onClick={() => void handleQueryQuota()}
              >
                {probePending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Gauge className="size-4" aria-hidden="true" />
                )}
                {t('pluginPage.detail.queryQuota')}
              </Button>
            </div>
            {probeError ? (
              <p className="text-destructive flex items-center gap-1.5 text-xs">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="break-all">{probeError}</span>
              </p>
            ) : null}
            {probeResult ? (
              probeResult.kind === 'queued' ? (
                <p className="text-muted-foreground text-xs">
                  {t('pluginPage.detail.quotaProbeQueued', {
                    id: probeResult.id,
                    accepted: probeResult.accepted,
                  })}
                </p>
              ) : (
                <div className="bg-muted/30 grid gap-2 rounded-md border p-3 text-xs">
                  {probeResult.plan ? (
                    <p className="font-medium">{probeResult.plan}</p>
                  ) : null}
                  {probeResult.summary.map((item, idx) => (
                    <div key={`${item.label}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{item.label}</span>
                      <span className="font-mono font-medium">
                        {item.value ?? '-'}
                        {item.unit ? ` ${item.unit}` : ''}
                      </span>
                    </div>
                  ))}
                  {probeResult.windows.map((win, idx) => (
                    <div key={`${win.label}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{win.label}</span>
                      <span className="font-mono">
                        {win.remaining !== null ? `${Math.round(win.remaining * 100)}%` : '-'}
                      </span>
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.state')}</h3>
            <div className="flex flex-wrap gap-2">
              <StatusBadge tone={plugin.installed ? 'success' : 'neutral'}>
                {plugin.installed
                  ? t('pluginPage.badges.installed')
                  : t('pluginPage.badges.notInstalled')}
              </StatusBadge>
              <StatusBadge tone={plugin.configured ? 'success' : 'neutral'}>
                {plugin.configured
                  ? t('pluginPage.badges.configured')
                  : t('pluginPage.badges.notConfigured')}
              </StatusBadge>
              <StatusBadge tone={plugin.registered ? 'success' : 'neutral'}>
                {plugin.registered
                  ? t('pluginPage.badges.registered')
                  : t('pluginPage.badges.notRegistered')}
              </StatusBadge>
              <StatusBadge tone={getEffectiveTone(plugin)}>
                {plugin.effectiveEnabled
                  ? t('pluginPage.badges.effective')
                  : t('pluginPage.badges.inactive')}
              </StatusBadge>
              <StatusBadge tone={getAuthTone(plugin)}>
                {plugin.authRequired
                  ? t('pluginPage.badges.authMayBeRequired')
                  : t('pluginPage.badges.authNotRequired')}
              </StatusBadge>
            </div>
            <div className="flex flex-wrap gap-2">
              {(plugin.installed || plugin.configured) && (
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => onOpenConfig(plugin)}
                >
                  <SlidersHorizontal className="size-4" aria-hidden="true" />
                  {t('pluginPage.actions.configure')}
                </Button>
              )}
              {plugin.authRequired ? (
                <Button type="button" variant="outline" size="md" onClick={onManageAuth}>
                  <KeyRound className="size-4" aria-hidden="true" />
                  {t('pluginPage.actions.manageAuth')}
                </Button>
              ) : null}
            </div>
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.version')}</h3>
            <div className="grid gap-2 text-sm">
              <DetailRow
                label={t('pluginPage.fields.availableVersion')}
                value={formatVersion(plugin.version)}
              />
              <DetailRow
                label={t('pluginPage.fields.installedVersion')}
                value={formatVersion(plugin.installedVersion)}
              />
              <DetailRow
                label={t('pluginPage.fields.platforms')}
                value={
                  plugin.platforms.length
                    ? plugin.platforms
                        .map((platform) => `${platform.goos}/${platform.goarch}`)
                        .join(', ')
                    : ''
                }
              />
            </div>
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <h3 className="text-sm font-semibold">{t('pluginPage.detail.rollout')}</h3>
            {reports.length > 0 ? (
              <div className="grid gap-2">
                {reports.map((report, index) => {
                  const reportPlugin = report.plugins.find((item) => item.id === plugin.id)
                  const reportStatus = [
                    reportPlugin?.installStatus,
                    reportPlugin?.loadStatus,
                    reportPlugin?.deleteStatus,
                  ]
                    .filter(Boolean)
                    .join(' / ')

                  return (
                    <div
                      key={`${report.nodeId}-${report.clientIp}-${index}`}
                      className="rounded-md border p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={report.ok === false ? 'danger' : report.ok ? 'success' : 'neutral'}
                        >
                          {report.status ?? t('pluginPage.status.unknown')}
                        </StatusBadge>
                        <span className="font-mono text-xs">
                          {report.nodeId ?? report.clientIp ?? '-'}
                        </span>
                      </div>
                      <p className="text-muted-foreground mt-2 text-xs leading-5">
                        {t('pluginPage.detail.reportMeta', {
                          phase: report.phase ?? t('pluginPage.status.unknown'),
                          time:
                            formatDateTime(report.updatedAt) ?? t('pluginPage.status.notAvailable'),
                          status: reportStatus || t('pluginPage.status.notAvailable'),
                        })}
                      </p>
                      {report.servingHome ? (
                        <p className="text-muted-foreground mt-1 text-xs leading-5">
                          {t('pluginPage.detail.reportServingHome', {
                            home: report.servingHome,
                          })}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm leading-6">
                {t('pluginPage.detail.noReports')}
              </p>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
