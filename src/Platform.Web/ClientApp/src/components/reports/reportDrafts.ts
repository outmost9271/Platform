/** Remove the retired draft store for the current account only. No new drafts are persisted. */
export function clearLegacyReportDrafts(userId: string) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = window[name]
      for (const key of Object.keys(storage)) {
        if (/^(edit:)?platform:(daily|weekly)-report-draft:/.test(key) && key.endsWith(`:${userId}`))
          storage.removeItem(key)
      }
    } catch {
      // Storage access is optional; the editor no longer reads or writes drafts.
    }
  }
}
