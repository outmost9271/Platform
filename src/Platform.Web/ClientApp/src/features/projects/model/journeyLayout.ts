// Keep the alternate layout local to the URL, so two tabs can compare the same project.
export function journeyLayout(params: URLSearchParams) {
  const horizontal = params.get('layout') === 'horizontal'
  function viewParams(view?: string) {
    const query = new URLSearchParams()
    if (view && view !== 'stage') query.set('view', view)
    if (horizontal) query.set('layout', 'horizontal')
    return query
  }
  function projectPath(id?: string) {
    return `/projects${id ? `/${encodeURIComponent(id)}` : ''}${horizontal ? '?layout=horizontal' : ''}`
  }
  return { horizontal, viewParams, projectPath }
}
