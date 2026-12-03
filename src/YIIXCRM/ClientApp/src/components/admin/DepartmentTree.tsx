import {
  ActionIcon,
  Badge,
  Box,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tree,
  TreeNodeData,
  UnstyledButton,
} from '@mantine/core'
import {
  mdiAccountGroupOutline,
  mdiAccountQuestionOutline,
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
import { buildDepartmentTree, filterDepartments } from '@Utils/Organization'
import { DepartmentModel } from '@Api'
import classes from '@Styles/DepartmentTree.module.css'

export const ALL_DEPARTMENTS = 'all'
export const UNASSIGNED_DEPARTMENT = 'unassigned'

interface DepartmentTreeProps {
  departments: DepartmentModel[]
  selectedId: string
  onSelect: (id: string) => void
  onCreate: () => void
  onEdit: (department: DepartmentModel) => void
  onDelete: (department: DepartmentModel) => void
}

export const DepartmentTree: FC<DepartmentTreeProps> = ({
  departments,
  selectedId,
  onSelect,
  onCreate,
  onEdit,
  onDelete,
}) => {
  const [query, setQuery] = useState('')
  const { t } = useTranslation()
  const departmentMap = useMemo(() => new Map(departments.map((department) => [department.id, department])), [departments])
  const tree = useMemo(
    () => buildDepartmentTree(filterDepartments(departments, query)),
    [departments, query]
  )

  const toTreeData = (nodes: typeof tree): TreeNodeData[] =>
    nodes.map((node) => ({
      value: node.id,
      label: node.name,
      children: toTreeData(node.children),
    }))

  const specialNode = (id: string, label: string, icon: string, count?: number) => (
    <UnstyledButton
      className={classes.specialNode}
      data-active={selectedId === id || undefined}
      onClick={() => onSelect(id)}
    >
      <Group gap="sm" wrap="nowrap">
        <Icon path={icon} size={0.85} />
        <Text size="sm" fw={500} style={{ flex: 1 }}>
          {label}
        </Text>
        {count !== undefined && (
          <Text size="xs" className={classes.muted} span>
            {count}
          </Text>
        )}
      </Group>
    </UnstyledButton>
  )

  return (
    <Paper className={classes.panel} radius="lg" shadow="sm">
      <Group className={classes.header} justify="space-between" px="md" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <Icon path={mdiDomain} size={1} />
          <Text fw={700}>{t('admin.content.departments.title')}</Text>
        </Group>
        <ActionIcon variant="light" aria-label={t('admin.button.departments.add')} onClick={onCreate}>
          <Icon path={mdiPlus} size={0.9} />
        </ActionIcon>
      </Group>
      <Box className={classes.search}>
        <TextInput
          size="sm"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder={t('admin.placeholder.departments.search')}
          leftSection={<Icon path={mdiMagnify} size={0.8} />}
        />
      </Box>
      <ScrollArea className={classes.treeScroll} scrollbarSize={5} offsetScrollbars>
        <Stack gap={4} px="sm" pb="md">
          {specialNode(ALL_DEPARTMENTS, t('admin.content.departments.all'), mdiAccountGroupOutline)}
          {specialNode(UNASSIGNED_DEPARTMENT, t('admin.content.departments.unassigned'), mdiAccountQuestionOutline)}
          {tree.length > 0 ? (
            <Tree
              data={toTreeData(tree)}
              levelOffset="md"
              withLines
              expandOnClick={false}
              renderNode={({ node, hasChildren, expanded, elementProps, tree: controller }) => {
                const department = departmentMap.get(node.value)
                if (!department) return null

                return (
                  <div
                    {...elementProps}
                    className={cx(elementProps.className, classes.node)}
                    data-active={selectedId === node.value || undefined}
                    onClick={(event) => {
                      elementProps.onClick(event)
                      onSelect(node.value)
                    }}
                  >
                    <Group gap={5} wrap="nowrap">
                      <ActionIcon
                        size="sm"
                        variant="transparent"
                        aria-label={expanded ? t('admin.content.departments.collapse') : t('admin.content.departments.expand')}
                        onClick={(event) => {
                          event.stopPropagation()
                          controller.toggleExpanded(node.value)
                        }}
                        style={{ visibility: hasChildren ? undefined : 'hidden' }}
                      >
                        <Icon path={expanded ? mdiChevronDown : mdiChevronRight} size={0.75} />
                      </ActionIcon>
                      <Icon path={mdiFolderOutline} size={0.85} />
                      <Group className={classes.nodeContent} gap="xs" wrap="nowrap">
                        <Text size="sm" fw={500} truncate style={{ flex: 1 }}>
                          {department.name}
                        </Text>
                        <Badge size="sm" variant="light">
                          {department.memberCount ?? 0}
                        </Badge>
                      </Group>
                      <Group className={classes.nodeActions} gap={0} wrap="nowrap">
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
                      </Group>
                    </Group>
                  </div>
                )
              }}
            />
          ) : query ? (
            <Text className={classes.empty} size="sm" c="dimmed" ta="center">
              {t('admin.content.departments.no_results')}
            </Text>
          ) : (
            <Text className={classes.empty} size="sm" c="dimmed" ta="center">
              {t('admin.content.departments.empty')}
            </Text>
          )}
        </Stack>
      </ScrollArea>
    </Paper>
  )
}
