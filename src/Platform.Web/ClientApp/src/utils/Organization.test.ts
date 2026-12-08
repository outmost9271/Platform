import { describe, expect, it } from 'vitest'
import { buildDepartmentTree, type OrganizationDepartment } from './Organization'

const department = (id: string, name: string, parentId: string | null = null, sortOrder = 0) =>
  ({ id, name, parentId, sortOrder }) satisfies OrganizationDepartment

describe('buildDepartmentTree', () => {
  it('builds nested departments and sorts siblings deterministically', () => {
    const tree = buildDepartmentTree([
      department('child-b', 'Beta', 'root', 2),
      department('root', 'Headquarters'),
      department('child-a', 'Alpha', 'root', 1),
      department('other', 'Operations'),
    ])

    expect(tree.map((node) => node.id)).toEqual(['root', 'other'])
    expect(tree[0].children.map((node) => node.id)).toEqual(['child-a', 'child-b'])
  })

  it('promotes orphaned nodes instead of hiding them', () => {
    const tree = buildDepartmentTree([department('orphan', 'Orphan', 'missing')])
    expect(tree).toHaveLength(1)
    expect(tree[0].id).toBe('orphan')
  })

  it('breaks invalid cycles without dropping nodes or recursing forever', () => {
    const tree = buildDepartmentTree([
      department('a', 'A', 'b'),
      department('b', 'B', 'a'),
      department('c', 'C', 'a'),
    ])

    expect(tree).toHaveLength(2)
    expect(JSON.stringify(tree)).toContain('"id":"c"')
  })
})
