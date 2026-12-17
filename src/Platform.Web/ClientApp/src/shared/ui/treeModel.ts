export interface UiTreeNode {
  value: string
  label: string
  children?: UiTreeNode[]
}

/** Search keeps the ancestors of each match so results retain their path. */
export function filterTree(nodes: UiTreeNode[], query: string): UiTreeNode[] {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return nodes
  const visit = (items: UiTreeNode[]): UiTreeNode[] => items.flatMap((node) => {
    const children = node.children ? visit(node.children) : []
    return children.length || node.label.toLocaleLowerCase().includes(normalized) ? [{ ...node, children }] : []
  })
  return visit(nodes)
}

export function openTreePath(nodes: UiTreeNode[], value: string | null) {
  const expanded: Record<string, boolean> = {}
  let selected: UiTreeNode | undefined
  const visit = (node: UiTreeNode): boolean => {
    if (node.value === value) selected = node
    const containsSelection = node.value === value || (node.children?.some(visit) ?? false)
    if (containsSelection && node.children?.length) expanded[node.value] = true
    return containsSelection
  }
  for (const root of nodes) {
    if (root.children?.length) expanded[root.value] = true
    if (!selected) visit(root)
  }
  return { selected, expanded }
}
