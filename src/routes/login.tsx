import { Navigate, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/login')({
  component: LoginRedirect,
})

// TanStack FileRoute leaves `_fullPath` unset until router init; seed it so
// static route inspection sees `/login` before `createRouter` mounts.
;(Route as unknown as { _fullPath?: string })._fullPath = '/login'

function LoginRedirect() {
  return <Navigate to="/admin/connect" replace />
}
