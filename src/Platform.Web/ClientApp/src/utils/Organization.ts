export interface OrganizationDepartment {
  id: string
  name: string
  parentId?: string | null
  sortOrder?: number
  memberCount?: number
}

export type DepartmentTreeNode<T extends OrganizationDepartment> = T & {
  children: DepartmentTreeNode<T>[]
}

const wouldCreateCycle = <T extends OrganizationDepartment>(
  department: T,
  parentId: string,
  departments: Map<string, T>
) => {
  const visited = new Set<string>()
  let current: string | null | undefined = parentId

  while (current && !visited.has(current)) {
    if (current === department.id) return true
    visited.add(current)
    current = departments.get(current)?.parentId
  }

  return false
}

/** Builds a deterministic tree and safely promotes orphaned or cyclic nodes to roots. */
export const buildDepartmentTree = <T extends OrganizationDepartment>(departments: T[]): DepartmentTreeNode<T>[] => {
  const source = new Map(departments.map((department) => [department.id, department]))
  const nodes = new Map(
    departments.map((department) => [department.id, { ...department, children: [] } as DepartmentTreeNode<T>])
  )
  const roots: DepartmentTreeNode<T>[] = []

  for (const department of departments) {
    const node = nodes.get(department.id)!
    const parent = department.parentId ? nodes.get(department.parentId) : undefined

    if (parent && parent !== node && !wouldCreateCycle(department, department.parentId!, source)) {
      parent.children.push(node)
    } else {
      roots.push(node)
    }
  }

  const sortNodes = (items: DepartmentTreeNode<T>[]) => {
    items.sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    )
    items.forEach((item) => sortNodes(item.children))
  }
  sortNodes(roots)

  return roots
}

/** Opens the root and the selected branch while leaving unrelated branches collapsed. */
export const getDepartmentPickerExpanded = <T extends OrganizationDepartment>(
  roots: DepartmentTreeNode<T>[],
  selected: string | null
): Record<string, boolean> => {
  const expanded: Record<string, boolean> = {}
  const revealSelection = (node: DepartmentTreeNode<T>): boolean => {
    if (node.id !== selected && !node.children.some(revealSelection)) return false
    if (node.children.length) expanded[node.id] = true
    return true
  }
  for (const root of roots) {
    if (root.children.length) expanded[root.id] = true
    revealSelection(root)
  }
  return expanded
}

/** Keeps matching departments and all of their ancestors so filtered results retain context. */
export const filterDepartments = <T extends OrganizationDepartment>(departments: T[], query: string): T[] => {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return departments

  const byId = new Map(departments.map((department) => [department.id, department]))
  const included = new Set<string>()

  for (const department of departments) {
    if (!department.name.toLocaleLowerCase().includes(normalized)) continue

    let current: T | undefined = department
    const visited = new Set<string>()
    while (current && !visited.has(current.id)) {
      included.add(current.id)
      visited.add(current.id)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
  }

  return departments.filter((department) => included.has(department.id))
}

export const subtreeIds = (nodes: OrganizationDepartment[], root: string): Set<string> => {
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    if (!node.parentId) continue
    const siblings = children.get(node.parentId) ?? []
    siblings.push(node.id)
    children.set(node.parentId, siblings)
  }
  const ids = new Set<string>()
  const pending = [root]
  while (pending.length) {
    const id = pending.pop()!
    if (ids.has(id)) continue
    ids.add(id)
    for (const child of children.get(id) ?? []) pending.push(child)
  }
  return ids
}

export const namedTreePaths = (nodes: OrganizationDepartment[]) => {
  const options: { id: string; label: string }[] = []
  const visit = (node: DepartmentTreeNode<OrganizationDepartment>, prefix: string) => {
    const label = prefix ? `${prefix} / ${node.name}` : node.name
    options.push({ id: node.id, label })
    node.children.forEach((child) => visit(child, label))
  }
  buildDepartmentTree(nodes).forEach((root) => visit(root, ''))
  return options
}
