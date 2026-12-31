import { Navigate, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/oauth')({
  component: OAuthRedirect,
})

;(Route as unknown as { _fullPath?: string })._fullPath = '/oauth'

function OAuthRedirect() {
  return <Navigate to="/admin/oauth" search={{ provider: undefined }} replace />
}
