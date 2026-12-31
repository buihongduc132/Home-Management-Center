import { useEffect, useMemo, useState } from 'react'

import { Check, Copy, ExternalLink, KeyRound, Loader2, Plug, XCircle } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { PageHeader } from '@/components/shared/page-header'
import { ProviderLogo } from '@/components/shared/provider-logo'
import { TableSurface, TableSurfaceContent, TableSurfaceHeader } from '@/components/shared/table-surface'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  getCredentialOAuthProviderHint,
  getCredentialOAuthProviderLabel,
} from '@/features/credentials/credential-display'
import { useCredentialOAuth } from '@/features/credentials/use-credential-oauth'
import { useCredentialWorkbench } from '@/features/credentials/use-credential-workbench'
import type { CredentialOAuthProvider } from '@/lib/api/management/credentials'
import { cn } from '@/lib/utils'
import { useConsoleUiStore } from '@/stores/ui-store'

async function copyToClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.setAttribute('readonly', 'true')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.append(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

export function OAuthLoginPage({ initialProvider }: { initialProvider?: string } = {}) {
  const { t } = useTranslation()
  const openConnectionDialog = useConsoleUiStore((state) => state.openConnectionDialog)
  const workbench = useCredentialWorkbench()
  const oauth = useCredentialOAuth(workbench, () => {})

  const [selectedProvider, setSelectedProvider] = useState<CredentialOAuthProvider>(
    initialProvider?.trim() || 'claude',
  )
  const [copiedUrl, setCopiedUrl] = useState(false)
  const [redirectUrl, setRedirectUrl] = useState('')
  const [callbackState, setCallbackState] = useState('')
  const [callbackCode, setCallbackCode] = useState('')
  const [callbackError, setCallbackError] = useState<string | null>(null)

  useEffect(() => {
    if (!workbench.oauthProviders.length) return
    const normalizedInitial = initialProvider?.trim()
    if (
      normalizedInitial &&
      workbench.oauthProviders.some((item) => item.id === normalizedInitial)
    ) {
      setSelectedProvider(normalizedInitial)
      return
    }
    if (!workbench.oauthProviders.some((item) => item.id === selectedProvider)) {
      setSelectedProvider(workbench.oauthProviders[0]!.id)
    }
  }, [initialProvider, selectedProvider, workbench.oauthProviders])

  const selectedOption = useMemo(
    () =>
      workbench.oauthProviders.find((item) => item.id === selectedProvider) ??
      workbench.oauthProviders[0] ??
      null,
    [selectedProvider, workbench.oauthProviders],
  )

  const activeSession = oauth.oauthSessions[selectedProvider] ?? null
  const activeStatus = oauth.oauthStatuses[selectedProvider] ?? null

  useEffect(() => {
    setCallbackState(activeSession?.state ?? '')
    setRedirectUrl('')
    setCallbackCode('')
    setCallbackError(null)
  }, [activeSession?.provider, activeSession?.state])

  if (!workbench.connected) {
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
                  {t('oauthLoginPage.disconnected.title')}
                </h1>
                <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
                  {t('oauthLoginPage.disconnected.description')}
                </p>
              </div>
            </div>
            <Button className="md:shrink-0" onClick={openConnectionDialog}>
              <Plug className="size-4" aria-hidden="true" />
              {t('oauthLoginPage.disconnected.action')}
            </Button>
          </div>
        </div>
      </section>
    )
  }

  const normalizedStatus = activeStatus?.status?.trim().toLowerCase() || 'unknown'

  const handleCopyUrl = async (url: string) => {
    try {
      await copyToClipboard(url)
      setCopiedUrl(true)
      toast.success(t('oauthLoginPage.toast.urlCopied'))
      setTimeout(() => setCopiedUrl(false), 1800)
    } catch {
      toast.error(t('oauthLoginPage.toast.copyFailed'))
    }
  }

  const handleCallbackSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!redirectUrl.trim() && !callbackCode.trim()) {
      setCallbackError(t('oauthLoginPage.validation.callbackRequired'))
      return
    }
    try {
      setCallbackError(null)
      await oauth.onSubmitOAuthCallback({
        provider: selectedProvider,
        redirectUrl: redirectUrl.trim(),
        code: callbackCode.trim(),
        state: callbackState.trim(),
        error: '',
      })
    } catch (error) {
      setCallbackError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <section className="grid w-full gap-4">
      <PageHeader
        title={t('oauthLoginPage.header.title')}
        description={t('oauthLoginPage.header.description')}
      />

      <TableSurface>
        <TableSurfaceHeader
          title={t('oauthLoginPage.providers.title')}
          description={t('oauthLoginPage.providers.description')}
        />
        <TableSurfaceContent className="grid gap-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {workbench.oauthProviders.map((provider) => {
              const selected = provider.id === selectedProvider
              const label = getCredentialOAuthProviderLabel(t, provider)
              const hint = getCredentialOAuthProviderHint(t, provider)
              return (
                <button
                  key={provider.id}
                  type="button"
                  onClick={() => setSelectedProvider(provider.id)}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                    selected
                      ? 'border-primary bg-primary/5 ring-primary/20 ring-1'
                      : 'hover:bg-muted/50',
                  )}
                >
                  <ProviderLogo providerId={provider.id} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{label}</span>
                      {provider.source === 'plugin' ? (
                        <Badge variant="outline" className="text-[10px]">
                          {t('oauthLoginPage.providers.pluginBadge')}
                        </Badge>
                      ) : null}
                    </div>
                    {hint ? (
                      <p className="text-muted-foreground mt-0.5 truncate text-xs">{hint}</p>
                    ) : null}
                  </div>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={workbench.mutating || !selectedOption}
              onClick={() => void oauth.onStartOAuth(selectedProvider)}
            >
              {workbench.mutating ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <KeyRound className="size-4" aria-hidden="true" />
              )}
              {t('oauthLoginPage.actions.start')}
            </Button>

            {activeSession ? (
              <Button
                type="button"
                variant="destructiveText"
                onClick={() => void oauth.onCancelOAuth(selectedProvider)}
              >
                <XCircle className="size-4" aria-hidden="true" />
                {t('oauthLoginPage.actions.cancel')}
              </Button>
            ) : null}
          </div>
        </TableSurfaceContent>
      </TableSurface>

      {activeSession ? (
        <TableSurface>
          <TableSurfaceHeader
            title={t('oauthLoginPage.session.title')}
            description={t('oauthLoginPage.session.description')}
          />
          <TableSurfaceContent className="grid gap-4 lg:grid-cols-[1fr_auto]">
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={normalizedStatus === 'ok' ? 'success' : normalizedStatus === 'error' ? 'destructive' : 'outline'}>
                  {t(`credentialsPage.oauth.statuses.${normalizedStatus}`, {
                    defaultValue: normalizedStatus,
                  })}
                </Badge>
                {activeSession.state ? (
                  <span className="text-muted-foreground font-mono text-xs">
                    state: {activeSession.state}
                  </span>
                ) : null}
              </div>

              <div className="bg-muted/40 grid gap-2 rounded-md border p-3">
                <span className="text-muted-foreground text-xs font-medium">
                  {t('oauthLoginPage.session.authUrl')}
                </span>
                <p className="font-mono text-xs break-all select-all">{activeSession.url}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleCopyUrl(activeSession.url)}
                  >
                    {copiedUrl ? (
                      <Check className="size-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {t('oauthLoginPage.actions.copyUrl')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" asChild>
                    <a href={activeSession.url} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      {t('oauthLoginPage.actions.openUrl')}
                    </a>
                  </Button>
                </div>
              </div>

              {activeSession.userCode ? (
                <div className="bg-muted/40 flex items-center justify-between rounded-md border p-3 text-sm">
                  <span className="text-muted-foreground">{t('oauthLoginPage.session.userCode')}</span>
                  <span className="font-mono font-semibold">{activeSession.userCode}</span>
                </div>
              ) : null}

              <form className="grid gap-3 rounded-md border p-3" onSubmit={(e) => void handleCallbackSubmit(e)}>
                <h3 className="text-sm font-medium">{t('oauthLoginPage.callback.title')}</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    value={redirectUrl}
                    onChange={(e) => setRedirectUrl(e.target.value)}
                    placeholder={t('oauthLoginPage.callback.redirectPlaceholder')}
                    disabled={workbench.mutating}
                  />
                  <Input
                    value={callbackState}
                    onChange={(e) => setCallbackState(e.target.value)}
                    placeholder={t('oauthLoginPage.callback.statePlaceholder')}
                    disabled={workbench.mutating}
                  />
                </div>
                <Input
                  value={callbackCode}
                  onChange={(e) => setCallbackCode(e.target.value)}
                  placeholder={t('oauthLoginPage.callback.codePlaceholder')}
                  disabled={workbench.mutating}
                />
                {callbackError ? (
                  <p className="text-destructive text-xs">{callbackError}</p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" variant="outline" disabled={workbench.mutating}>
                    {t('oauthLoginPage.actions.submitCallback')}
                  </Button>
                  {activeSession.state ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={workbench.mutating}
                      onClick={() =>
                        void oauth.onCheckOAuthStatus(selectedProvider, activeSession.state!)
                      }
                    >
                      {t('oauthLoginPage.actions.checkStatus')}
                    </Button>
                  ) : null}
                </div>
              </form>
            </div>

            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border p-4">
              <QRCodeSVG value={activeSession.url} size={160} />
              <span className="text-muted-foreground text-xs">
                {t('oauthLoginPage.session.qrHint')}
              </span>
            </div>
          </TableSurfaceContent>
        </TableSurface>
      ) : null}
    </section>
  )
}
