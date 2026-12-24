import useSWR from 'swr'
import { loadProjectsData, projectsBaseUrl, type ProjectMetadata } from '../api/projectApi'

// The home menu and the project workspace must observe the same account-scoped cache entry.
export function useProjectMetadata(userId: string | undefined) {
  return useSWR<ProjectMetadata>(userId ? [`${projectsBaseUrl}/metadata`, userId] : null,
    ([url]: [string, string]) => loadProjectsData<ProjectMetadata>(url), {
      keepPreviousData: false, shouldRetryOnError: false, refreshInterval: 0, revalidateOnFocus: true,
    })
}
