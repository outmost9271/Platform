import {
  ActionIcon,
  Badge,
  Box,
  getTreeExpandedState,
  Group,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Title,
  Tree,
  TreeNodeData,
  UnstyledButton,
  useTree,
} from '@mantine/core'
import {
  mdiAccountGroupOutline,
  mdiAccountQuestionOutline,
  mdiAccountKeyOutline,
  mdiChevronDown,
  mdiChevronRight,
  mdiDomain,
  mdiFolderOutline,
  mdiMagnify,
  mdiPencilOutline,
  mdiPlus,
  mdiTrashCanOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { FC, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildDepartmentTree, DepartmentTreeNode, filterDepartments } from '@Utils/Organization'
import { DepartmentModel } from '@Api'
import classes from '@Styles/DepartmentTree.module.css'
import controls from '@Styles/OrganizationControls.module.css'

export const ALL_DEPARTMENTS = 'all'
export const UNASSIGNED_DEPARTMENT = 'unassigned'

interface DepartmentTreeProps {
  departments: DepartmentModel[]
  selectedId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onEdit: (department: DepartmentModel) => void
  onAssignRoles: (department: DepartmentModel) => void
  onDelete: (department: DepartmentModel) => void
}

const toTreeData = (nodes: DepartmentTreeNode<DepartmentModel>[]): TreeNodeData[] =>
  nodes.map((node) => ({ value: node.id, label: node.name, children: toTreeData(node.children) }))

export const DepartmentTree: FC<DepartmentTreeProps> = ({
  departments,
  selectedId,
  onSelect,
  onCreate,
  onEdit,
  onAssignRoles,
  onDelete,
}) => {
  const [query, setQuery] = useState('')
  const [expandedState, setExpandedState] = useState<Record<string, boolean>>({})
  const [searchExpandedState, setSearchExpandedState] = useState<Record<string, boolean>>({})
  const { t } = useTranslation()
  const departmentMap = useMemo(
    () => new Map(departments.map((department) => [department.id, department])),
    [departments]
  )
  const rootId = departments.find((department) => !department.parentId)?.id
  const searching = !!query.trim()
  const treeData = useMemo(
    () => toTreeData(buildDepartmentTree(filterDepartments(departments, query))),
    [departments, query]
  )
  const tree = useTree({
    selectedState: [selectedId],
    expandedState: searching
      ? { ...getTreeExpandedState(treeData, '*'), ...searchExpandedState }
      : { ...(rootId ? { [rootId]: true } : {}), ...expandedState },
    onExpandedStateChange: searching ? setSearchExpandedState : setExpandedState,
  })

  const activateDepartment = (id: string, hasChildren: boolean) => {
    if (id === selectedId) {
      if (hasChildren) tree.toggleExpanded(id)
    } else {
      onSelect(id)
    }
  }

  const specialNode = (id: string, label: string, icon: string) => (
    <UnstyledButton
      className={classes.specialNode}
      data-active={selectedId === id || undefined}
      onClick={() => onSelect(id)}
    >
      <Group gap="sm" wrap="nowrap">
        <Icon path={icon} size={0.85} />
        <Text size="sm" fw={500}>
          {label}
        </Text>
      </Group>
    </UnstyledButton>
  )

  return (
    <Box component="aside" aria-labelledby="organization-heading" className={classes.panel}>
      <Group className={classes.header} justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <Icon path={mdiDomain} size={1} />
          <Title order={3} size="h4" id="organization-heading">
            {t('admin.content.departments.title')}
          </Title>
        </Group>
        <ActionIcon variant="light" aria-label={t('admin.button.departments.add')} onClick={onCreate}>
          <Icon path={mdiPlus} size={0.9} />
        </ActionIcon>
      </Group>
      <Box className={classes.search}>
        <TextInput
          size="sm"
          classNames={{ input: controls.input, section: controls.section }}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value)
            setSearchExpandedState({})
          }}
          aria-label={t('admin.placeholder.departments.search')}
          placeholder={t('admin.placeholder.departments.search')}
          leftSection={<Icon path={mdiMagnify} size={0.8} />}
        />
      </Box>
      <ScrollArea className={classes.treeScroll} scrollbarSize={5}>
        <Stack gap={4} px={2} pb="md">
          {specialNode(ALL_DEPARTMENTS, t('admin.content.departments.all'), mdiAccountGroupOutline)}
          {specialNode(UNASSIGNED_DEPARTMENT, t('admin.content.departments.unassigned'), mdiAccountQuestionOutline)}
          {treeData.length > 0 ? (
            <Tree
              data={treeData}
              tree={tree}
              levelOffset={12}
              expandOnClick={false}
              expandOnSpace={false}
              selectOnClick={false}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                const item = event.target
                if (!(item instanceof HTMLElement) || !item.matches('[role=treeitem]') || !item.dataset.value) return
                event.preventDefault()
                activateDepartment(item.dataset.value, item.hasAttribute('aria-expanded'))
              }}
              renderNode={({ node, hasChildren, expanded, elementProps }) => {
                const department = departmentMap.get(node.value)
                if (!department) return null

                const isHeadquarters = node.value === rootId
                const disclosure = (
                  <ActionIcon
                    className={classes.disclosure}
                    size="sm"
                    variant="transparent"
                    disabled={!hasChildren}
                    aria-expanded={hasChildren ? expanded : undefined}
                    aria-label={
                      expanded ? t('admin.content.departments.collapse') : t('admin.content.departments.expand')
                    }
                    onClick={(event) => {
                      event.stopPropagation()
                      tree.toggleExpanded(node.value)
                    }}
                    style={{ visibility: hasChildren ? undefined : 'hidden' }}
                  >
                    <Icon path={expanded ? mdiChevronDown : mdiChevronRight} size={0.75} />
                  </ActionIcon>
                )

                return (
                  <div
                    {...elementProps}
                    className={cx(elementProps.className, classes.node)}
                    data-headquarters={isHeadquarters || undefined}
                    data-active={selectedId === node.value || undefined}
                    onClick={(event) => {
                      elementProps.onClick(event)
                      activateDepartment(node.value, hasChildren)
                    }}
                  >
                    {!isHeadquarters && disclosure}
                    <Icon
                      className={classes.nodeIcon}
                      path={isHeadquarters ? mdiDomain : mdiFolderOutline}
                      size={0.85}
                    />
                    <Group className={classes.nodeContent} gap={4} wrap="nowrap">
                      <Text size="sm" fw={isHeadquarters ? 700 : 500} truncate style={{ flex: 1 }}>
                        {department.name}
                      </Text>
                      {!isHeadquarters && (
                        <Badge size="sm" variant="light">
                          {department.memberCount ?? 0}
                        </Badge>
                      )}
                    </Group>
                    <Group className={classes.nodeActions} gap={0} wrap="nowrap">
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        aria-label={t('admin.roleAssignment.title')}
                        onClick={(event) => {
                          event.stopPropagation()
                          onAssignRoles(department)
                        }}
                      >
                        <Icon path={mdiAccountKeyOutline} size={0.7} />
                      </ActionIcon>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        aria-label={t('admin.button.departments.edit')}
                        onClick={(event) => {
                          event.stopPropagation()
                          onEdit(department)
                        }}
                      >
                        <Icon path={mdiPencilOutline} size={0.7} />
                      </ActionIcon>
                      {!isHeadquarters && (
                        <ActionIcon
                          size="sm"
                          variant="subtle"
                          color="red"
                          aria-label={t('admin.button.departments.delete')}
                          onClick={(event) => {
                            event.stopPropagation()
                            onDelete(department)
                          }}
                        >
                          <Icon path={mdiTrashCanOutline} size={0.7} />
                        </ActionIcon>
                      )}
                    </Group>
                    {isHeadquarters && disclosure}
                  </div>
                )
              }}
            />
          ) : (
            <Text className={classes.empty} size="sm" c="dimmed" ta="center">
              {t(searching ? 'admin.content.departments.no_results' : 'admin.content.departments.empty')}
            </Text>
          )}
        </Stack>
      </ScrollArea>
    </Box>
  )
}
