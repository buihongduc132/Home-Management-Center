import { createFileRoute } from '@tanstack/react-router'

import { QuotaTimelinePage } from '@/features/quota/quota-timeline-page'

export const Route = createFileRoute('/admin/quota')({
  component: QuotaTimelineRoute,
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === 'string' && search.q.trim() ? search.q.trim() : undefined,
  }),
})

function QuotaTimelineRoute() {
  const search = Route.useSearch()
  return <QuotaTimelinePage initialSearch={search.q} />
}
