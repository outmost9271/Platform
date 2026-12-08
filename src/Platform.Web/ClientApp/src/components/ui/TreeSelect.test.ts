import { expect, it } from 'vitest'
import { filterTree, openTreePath, type TreeSelectNode } from './TreeSelect'

const nodes: TreeSelectNode[] = [{
  value: 'products', label: 'Products', children: [
    { value: 'hardware', label: 'Hardware', children: [{ value: 'sensor', label: 'Sensor' }] },
    { value: 'software', label: 'Software', children: [{ value: 'portal', label: 'Portal' }] },
  ],
}]

it('shows only the roots and the selected branch', () => {
  expect(openTreePath(nodes, null)).toEqual({ selected: undefined, expanded: { products: true } })
  expect(openTreePath(nodes, 'sensor')).toEqual({
    selected: { value: 'sensor', label: 'Sensor' }, expanded: { products: true, hardware: true },
  })
})

it('keeps ancestors when searching and hides unrelated branches', () => {
  expect(filterTree(nodes, ' SENSOR ')).toMatchObject([
    { value: 'products', children: [{ value: 'hardware', children: [{ value: 'sensor' }] }] },
  ])
  expect(filterTree(nodes, 'nonsense')).toEqual([])
  expect(filterTree(nodes, '  ')).toBe(nodes)
})
