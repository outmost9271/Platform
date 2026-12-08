import {
  Button,
  getTreeExpandedState,
  Group,
  InputBase,
  Popover,
  ScrollArea,
  Text,
  TextInput,
  Tree,
  TreeNodeData,
  UnstyledButton,
  useTree,
} from '@mantine/core'
import { mdiAccountOutline, mdiCheck, mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiMagnify } from '@mdi/js'
import { Icon } from '@mdi/react'
import { KeyboardEvent, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  buildDepartmentTree,
  DepartmentTreeNode,
  filterDepartments,
  getDepartmentPickerExpanded,
  OrganizationDepartment,
} from '@Utils/Organization'
import classes from '@Styles/OrganizationControls.module.css'

interface DepartmentSelectProps {
  departments: OrganizationDepartment[]
  roleGroups?: boolean
  label: string
  value: string | null
  onChange: (value: string | null) => void
  clearable?: boolean
}

const toTreeData = (nodes: DepartmentTreeNode<OrganizationDepartment>[]): TreeNodeData[] =>
  nodes.map((node) => ({ value: node.id, label: node.name, children: toTreeData(node.children) }))

// Keep the dropdown in the dialog's focus scope, but paint it above the dialog's scroll container.
const useTopLayer = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
const showInTopLayer = (element: HTMLDivElement | null) => {
  if (useTopLayer && element && !element.matches(':popover-open')) element.showPopover()
}

export const DepartmentSelect = ({
  departments,
  label,
  value,
  onChange,
  clearable,
  roleGroups,
}: DepartmentSelectProps) => {
  const { t } = useTranslation()
  const searchLabel = t(roleGroups ? 'admin.roleGroups.search' : 'admin.placeholder.departments.search')
  const trigger = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState(value)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const roots = useMemo(() => buildDepartmentTree(departments), [departments])
  const searching = !!query.trim()
  const treeData = useMemo(
    () => toTreeData(searching ? buildDepartmentTree(filterDepartments(departments, query)) : roots),
    [departments, query, roots, searching]
  )
  const tree = useTree({
    selectedState: draft ? [draft] : [],
    expandedState: {
      ...(searching ? getTreeExpandedState(treeData, '*') : getDepartmentPickerExpanded(roots, value)),
      ...expanded,
    },
    onExpandedStateChange: setExpanded,
  })
  const selected = departments.find((department) => department.id === value)
  const toggle = () => {
    if (!opened) {
      setDraft(value)
      setQuery('')
      setExpanded({})
    }
    setOpened(!opened)
  }
  const closeAndFocus = () => {
    setOpened(false)
    trigger.current?.focus({ preventScroll: true })
  }
  // Modal handles Escape on window capture, before React capture handlers run.
  // Mark every focusable picker target with Mantine's opt-out, then close only this picker.
  const handleEscape = (event: KeyboardEvent) => {
    if (!opened || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    closeAndFocus()
  }
  const choose = (id: string, hasChildren: boolean) => {
    if (id === draft) {
      if (hasChildren) tree.toggleExpanded(id)
    } else {
      setDraft(id)
    }
  }
  const confirm = () => {
    if (draft === null && !clearable) return
    if (draft !== value) onChange(draft)
    closeAndFocus()
  }

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      width="target"
      offset={6}
      withinPortal={!useTopLayer}
      floatingStrategy="fixed"
      middlewares={{
        flip: { padding: 8 },
        size: {
          padding: 8,
          apply: ({ elements, availableHeight }) => {
            elements.floating.style.setProperty('--department-picker-available-height', `${availableHeight}px`)
          },
        },
      }}
      trapFocus
      closeOnEscape={false}
      classNames={{ dropdown: `${classes.dropdown} ${classes.departmentDropdown}` }}
    >
      <Popover.Target>
        <InputBase
          ref={trigger}
          component="button"
          type="button"
          label={label}
          aria-label={label}
          pointer
          rightSectionPointerEvents="none"
          rightSection={<Icon path={opened ? mdiChevronUp : mdiChevronDown} size={0.85} />}
          onClick={toggle}
          data-mantine-stop-propagation={opened ? 'true' : undefined}
          onKeyDown={handleEscape}
        >
          <span className={classes.departmentValue} data-placeholder={!selected || undefined}>
            {selected?.name ?? (clearable ? t('admin.content.departments.unassigned') : label)}
          </span>
        </InputBase>
      </Popover.Target>
      <Popover.Dropdown
        ref={showInTopLayer}
        data-field-surface="picker"
        popover={useTopLayer ? 'manual' : undefined}
        onKeyDownCapture={handleEscape}
      >
        <TextInput
          data-mantine-stop-propagation="true"
          data-autofocus
          size="xs"
          aria-label={searchLabel}
          placeholder={searchLabel}
          leftSection={<Icon path={mdiMagnify} size={0.75} />}
          value={query}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
          }}
          onChange={(event) => {
            setQuery(event.currentTarget.value)
            setExpanded({})
          }}
        />
        {treeData.length ? (
          <ScrollArea.Autosize
            className={classes.departmentOptions}
            classNames={{ content: classes.departmentOptionsContent }}
            type="auto"
            scrollbars="y"
            offsetScrollbars="y"
            scrollbarSize={8}
            overscrollBehavior="contain"
          >
            <Tree
              attributes={{ node: { 'data-mantine-stop-propagation': 'true' } }}
              aria-label={label}
              data={treeData}
              tree={tree}
              levelOffset={14}
              expandOnClick={false}
              expandOnSpace={false}
              selectOnClick={false}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                const item = event.target instanceof HTMLElement && event.target.closest<HTMLElement>('[role=treeitem]')
                if (!item || item !== event.target || !item.dataset.value) return
                event.preventDefault()
                choose(item.dataset.value, item.hasAttribute('aria-expanded'))
              }}
              renderNode={({ node, expanded: nodeExpanded, hasChildren, selected: nodeSelected, elementProps }) => (
                <div
                  {...elementProps}
                  className={classes.departmentOption}
                  onClick={(event) => {
                    elementProps.onClick(event)
                    choose(node.value, hasChildren)
                  }}
                >
                  {hasChildren ? (
                    <Icon aria-hidden="true" path={nodeExpanded ? mdiChevronDown : mdiChevronRight} size={0.85} />
                  ) : (
                    <span aria-hidden="true" />
                  )}
                  <Text span size="sm" truncate title={typeof node.label === 'string' ? node.label : undefined}>
                    {node.label}
                  </Text>
                  {nodeSelected && <Icon className={classes.departmentCheck} path={mdiCheck} size="16px" />}
                </div>
              )}
            />
          </ScrollArea.Autosize>
        ) : (
          <Text size="sm" c="dimmed" ta="center" py="xs">
            {t(
              roleGroups
                ? 'admin.roleGroups.empty'
                : searching
                  ? 'admin.content.departments.no_results'
                  : 'admin.content.departments.empty'
            )}
          </Text>
        )}
        {clearable && (
          <UnstyledButton
            type="button"
            data-mantine-stop-propagation="true"
            className={classes.departmentClear}
            aria-pressed={draft === null}
            onClick={() => setDraft(null)}
          >
            <Icon path={mdiAccountOutline} size={0.85} />
            <span>{t('admin.content.departments.unassigned')}</span>
            {draft === null && <Icon className={classes.departmentCheck} path={mdiCheck} size="16px" />}
          </UnstyledButton>
        )}
        <Group justify="flex-end" gap="xs" mt="xs" wrap="nowrap">
          <Button
            type="button"
            data-mantine-stop-propagation="true"
            size="xs"
            variant="default"
            onClick={closeAndFocus}
          >
            {t('common.modal.cancel')}
          </Button>
          <Button
            type="button"
            data-mantine-stop-propagation="true"
            size="xs"
            onClick={confirm}
            disabled={draft === null && !clearable}
          >
            {t('common.modal.confirm')}
          </Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  )
}
