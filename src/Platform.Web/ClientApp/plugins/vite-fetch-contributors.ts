import process from 'node:process'
import { Plugin } from 'vite'

export function fetchContributors(enabled = true): Plugin {
  let contributorsData: any[] = []

  return {
    name: 'fetch-contributors',
    async buildStart() {
      contributorsData = []
      if (!enabled) return
      try {
        // Build-only credential: never expose this through VITE_* or the virtual module.
        const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
        const headers: Record<string, string> = { Accept: 'application/vnd.github+json' }
        if (token) headers.Authorization = `Bearer ${token}`
        const response = await fetch('https://api.github.com/repos/outmost9271/Platform/contributors', {
          headers,
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) {
          console.warn(
            `Failed to fetch contributors from GitHub (HTTP ${response.status}); private repositories require GH_TOKEN or GITHUB_TOKEN with repository read access`
          )
          return
        }
        const contributors = (await response.json()) as any[]
        contributorsData = contributors
          .filter((c) => !c.login.includes('bot') && c.contributions)
          .map((c: any) => ({
            login: c.login,
            html_url: c.html_url,
            avatar_url: c.avatar_url,
            contributions: c.contributions,
          }))
        console.log('Contributors data fetched')
      } catch {
        console.warn('Error fetching contributors from GitHub; continuing without contributor data')
      }
    },
    resolveId(id) {
      if (id === 'virtual:contributors') {
        return id
      }
    },
    load(id) {
      if (id === 'virtual:contributors') {
        return `export default ${JSON.stringify(contributorsData)}`
      }
    },
  }
}
