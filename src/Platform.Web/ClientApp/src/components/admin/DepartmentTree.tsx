import { Badge } from '@mantine/core'
import { mdiAccountGroupOutline, mdiAccountQuestionOutline, mdiDomain } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { NavigationTree } from '@Components/ui/NavigationTree'
import { RowAction } from '@Components/ui/RowAction'
import type { OrganizationDepartment } from '@Utils/Organization'
import { organizationTreeNodes } from './organizationTreeNodes'

export const ALL_DEPARTMENTS = 'all'
export const UNASSIGNED_DEPARTMENT = 'unassigned'

interface DepartmentTreeProps<T extends OrganizationDepartment> {
  departments: T[]
  isLoading?: boolean
  variant?: 'departments' | 'roleGroups'
  paths?: ReadonlyMap<string, string>
  selectedId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onEdit: (department: T) => void
  onDelete: (department: T) => void
}

export function DepartmentTree<T extends OrganizationDepartment>({
  departments, isLoading, variant = 'departments', paths, selectedId, onSelect, onCreate, onEdit, onDelete,
}: DepartmentTreeProps<T>) {
  const { t } = useTranslation()
  const roles = variant === 'roleGroups'
  const rootId = departments.find((department) => !department.parentId)?.id
  const nodes = useMemo(() => organizationTreeNodes(departments), [departments])
  const byId = useMemo(() => new Map(departments.map((department) => [department.id, department])), [departments])

  return (
    <NavigationTree
      nodes={nodes}
      selectedId={selectedId}
      onSelect={onSelect}
      loading={isLoading}
      title={t(roles ? 'admin.roleGroups.title' : 'admin.content.departments.title')}
      icon={<Icon path={mdiDomain} size={1} aria-hidden="true" />}
      searchLabel={t(roles ? 'admin.roleGroups.search' : 'admin.placeholder.departments.search')}
      emptyLabel={t(roles ? 'admin.roleGroups.empty' : 'admin.content.departments.empty')}
      noResultsLabel={t(roles ? 'admin.roleGroups.empty' : 'admin.content.departments.no_results')}
      expandLabel={t('admin.content.departments.expand')}
      collapseLabel={t('admin.content.departments.collapse')}
      featuredNode={rootId}
      nodeHints={paths}
      metaDescription={roles ? t('admin.roleGroups.direct_hint') : undefined}
      create={{ label: t(roles ? 'admin.roleGroups.add' : 'admin.button.departments.add'), onClick: onCreate }}
      quickItems={[
        { value: ALL_DEPARTMENTS, label: t(roles ? 'admin.roleGroups.all' : 'admin.content.departments.all'),
          icon: <Icon path={mdiAccountGroupOutline} size={0.85} aria-hidden="true" /> },
        { value: UNASSIGNED_DEPARTMENT, label: t('admin.content.departments.unassigned'),
          icon: <Icon path={mdiAccountQuestionOutline} size={0.85} aria-hidden="true" /> },
      ]}
      renderNodeIcon={(id) => id === rootId ? <Icon path={mdiDomain} size={0.85} /> : null}
      renderNodeMeta={(id) => {
        if (id === rootId) return null
        const count = byId.get(id)?.memberCount
        if (roles && count == null) return null
        const label = roles ? t('admin.roleGroups.direct_count', { count }) : undefined
        return <Badge size="sm" variant="light" aria-label={label} title={label}>{count ?? 0}</Badge>
      }}
      renderNodeActions={(id) => {
        const department = byId.get(id)
        if (!department) return null
        return <>
          <RowAction action="edit" appearance="compact"
            label={t(roles ? 'admin.roleGroups.edit' : 'admin.button.departments.edit')} onClick={() => onEdit(department)} />
          {id !== rootId && <RowAction action="delete" appearance="compact"
            label={t(roles ? 'admin.roleGroups.delete' : 'admin.button.departments.delete')} onClick={() => onDelete(department)} />}
        </>
      }}
    />
  )
}
