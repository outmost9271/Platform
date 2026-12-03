import { describe, expect, it } from 'vitest'
import {
  buildDepartmentTree,
  filterDepartments,
  getDepartmentPickerExpanded,
  OrganizationDepartment,
} from './Organization'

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

describe('getDepartmentPickerExpanded', () => {
  const roots = buildDepartmentTree([
    department('root', 'Headquarters'),
    department('sales', 'Sales', 'root'),
    department('inside', 'Inside Sales', 'sales'),
    department('east', 'East Region', 'inside'),
    department('engineering', 'Engineering', 'root'),
    department('platform', 'Platform', 'engineering'),
  ])

  it('opens only the root by default and reveals the selected branch without opening its siblings', () => {
    expect(getDepartmentPickerExpanded(roots, null)).toEqual({ root: true })
    expect(getDepartmentPickerExpanded(roots, 'inside')).toEqual({ root: true, sales: true, inside: true })
    expect(getDepartmentPickerExpanded(roots, 'east')).toEqual({ root: true, sales: true, inside: true })
  })
})

describe('filterDepartments', () => {
  const departments = [
    department('root', 'Headquarters'),
    department('sales', 'Sales', 'root'),
    department('inside', 'Inside Sales', 'sales'),
    department('engineering', 'Engineering', 'root'),
  ]

  it('keeps matching nodes and their ancestors', () => {
    expect(filterDepartments(departments, 'inside').map((node) => node.id)).toEqual(['root', 'sales', 'inside'])
  })

  it('matches case-insensitively and preserves every matching branch', () => {
    expect(filterDepartments(departments, 'SALES').map((node) => node.id)).toEqual(['root', 'sales', 'inside'])
  })

  it('returns the complete collection for an empty query', () => {
    expect(filterDepartments(departments, '  ')).toBe(departments)
  })

  it('returns an empty collection when nothing matches', () => {
    expect(filterDepartments(departments, 'missing')).toEqual([])
  })
})
