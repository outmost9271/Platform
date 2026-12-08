import type { UiTreeNode } from '@Components/ui/treeModel'
import { buildDepartmentTree, type DepartmentTreeNode, type OrganizationDepartment } from '@Utils/Organization'

const toNodes = (nodes: DepartmentTreeNode<OrganizationDepartment>[]): UiTreeNode[] =>
  nodes.map(({ id, name, children }) => ({ value: id, label: name, children: toNodes(children) }))

export const organizationTreeNodes = (departments: OrganizationDepartment[]) => toNodes(buildDepartmentTree(departments))
