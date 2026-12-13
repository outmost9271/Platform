import { useEffect, useState } from 'react'

/** Keep the input responsive, but commit the new query and its first page in the same render. */
export function usePagedSearch(initial: string, setPage: (page: number) => void) {
  const [input, setInput] = useState(initial)
  const [query, setQuery] = useState(initial.trim())
  const next = input.trim()
  useEffect(() => {
    if (next === query) return
    const timer = window.setTimeout(() => {
      setQuery(next)
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [next, query, setPage])
  // A simultaneous filter change should not first fetch page one of the old term.
  const apply = () => {
    setQuery(next)
    setPage(1)
  }
  return { input, setInput, query, pending: next !== query, apply }
}
