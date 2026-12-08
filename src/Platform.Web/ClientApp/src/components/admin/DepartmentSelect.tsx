import { mdiAccountOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { TreeSelect, type TreeSelectNode } from '@Components/ui/TreeSelect'
import { buildDepartmentTree, type DepartmentTreeNode, type OrganizationDepartment } from '@Utils/Organization'

interface DepartmentSelectProps {
  departments: OrganizationDepartment[]
  roleGroups?: boolean
  label: string
  value: string | null
  onChange: (value: string | null) => void
  clearable?: boolean
}

const toNodes = (nodes: DepartmentTreeNode<OrganizationDepartment>[]): TreeSelectNode[] =>
  nodes.map(({ id, name, children }) => ({ value: id, label: name, children: toNodes(children) }))

/** Supplies business data, translations and the unassigned option to the shared tree picker. */
export function DepartmentSelect({ departments, roleGroups, clearable, ...props }: DepartmentSelectProps) {
  const { t } = useTranslation()
  const nodes = useMemo(() => toNodes(buildDepartmentTree(departments)), [departments])
  const unassigned = t('admin.content.departments.unassigned')
  return (
    <TreeSelect
      {...props}
      nodes={nodes}
      searchLabel={t(roleGroups ? 'admin.roleGroups.search' : 'admin.placeholder.departments.search')}
      emptyLabel={t(roleGroups ? 'admin.roleGroups.empty' : 'admin.content.departments.empty')}
      noResultsLabel={t(roleGroups ? 'admin.roleGroups.empty' : 'admin.content.departments.no_results')}
      cancelLabel={t('common.modal.cancel')}
      confirmLabel={t('common.modal.confirm')}
      placeholder={clearable ? unassigned : undefined}
      clearOption={clearable ? { label: unassigned, icon: <Icon path={mdiAccountOutline} size={0.85} /> } : undefined}
    />
  )
}
