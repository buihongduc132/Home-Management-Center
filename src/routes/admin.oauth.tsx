import { createFileRoute } from '@tanstack/react-router'

import { OAuthLoginPage } from '@/features/oauth/oauth-login-page'

export const Route = createFileRoute('/admin/oauth')({
  component: OAuthLoginRoute,
  validateSearch: (search: Record<string, unknown>) => ({
    provider:
      typeof search.provider === 'string' && search.provider.trim()
        ? search.provider.trim()
        : undefined,
  }),
})

function OAuthLoginRoute() {
  const search = Route.useSearch()
  return <OAuthLoginPage initialProvider={search.provider} />
}
