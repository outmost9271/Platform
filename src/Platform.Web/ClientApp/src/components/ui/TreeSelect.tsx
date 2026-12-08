import {
  Button,
  getTreeExpandedState,
  Group,
  InputBase,
  Popover,
  ScrollArea,
  Text,
  Tree,
  type TreeNodeData,
  UnstyledButton,
  useTree,
} from '@mantine/core'
import { mdiCheck, mdiChevronDown, mdiChevronRight, mdiChevronUp } from '@mdi/js'
import { Icon } from '@mdi/react'
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from 'react'
import { SearchInput } from './SearchInput'
import classes from '@Styles/TreeSelect.module.css'

export type TreeSelectNode = Omit<TreeNodeData, 'children' | 'label'> & {
  label: string
  children?: TreeSelectNode[]
}

interface TreeSelectProps {
  nodes: TreeSelectNode[]
  label: string
  searchLabel: string
  emptyLabel: string
  noResultsLabel?: string
  cancelLabel: string
  confirmLabel: string
  placeholder?: string
  clearOption?: { label: string; icon?: ReactNode }
  value: string | null
  onChange: (value: string | null) => void
  renderNodeIcon?: (node: TreeNodeData) => ReactNode
}

export function filterTree(nodes: TreeSelectNode[], query: string): TreeSelectNode[] {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return nodes
  const filterNodes = (items: TreeSelectNode[]): TreeSelectNode[] => items.flatMap((node) => {
    const children = node.children ? filterNodes(node.children) : []
    return children.length || node.label.toLocaleLowerCase().includes(normalized) ? [{ ...node, children }] : []
  })
  return filterNodes(nodes)
}

export function openTreePath(nodes: TreeSelectNode[], value: string | null) {
  const expanded: Record<string, boolean> = {}
  let selected: TreeSelectNode | undefined
  const visit = (node: TreeSelectNode): boolean => {
    if (node.value === value) selected = node
    const containsSelection = node.value === value || (node.children?.some(visit) ?? false)
    if (containsSelection && node.children?.length) expanded[node.value] = true
    return containsSelection
  }
  for (const root of nodes) {
    if (root.children?.length) expanded[root.value] = true
    if (!selected) visit(root)
  }
  return { selected, expanded }
}

// Keep the dropdown in the dialog's focus scope, but paint it above the dialog's scroll container.
const useTopLayer = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
const showInTopLayer = (element: HTMLDivElement | null) => {
  if (useTopLayer && element && !element.matches(':popover-open')) element.showPopover()
}

export function TreeSelect({
  nodes, label, searchLabel, emptyLabel, noResultsLabel = emptyLabel, cancelLabel, confirmLabel,
  placeholder = label, clearOption, value, onChange, renderNodeIcon,
}: TreeSelectProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState(value)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const searching = !!query.trim()
  const treeData = useMemo(() => filterTree(nodes, query), [nodes, query])
  const { selected, expanded: selectedPath } = useMemo(() => openTreePath(nodes, value), [nodes, value])
  const tree = useTree({
    selectedState: draft ? [draft] : [],
    expandedState: {
      ...(searching ? getTreeExpandedState(treeData, '*') : selectedPath),
      ...expanded,
    },
    onExpandedStateChange: setExpanded,
  })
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
    if (draft === null && !clearOption) return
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
            elements.floating.style.setProperty('--tree-select-available-height', `${availableHeight}px`)
          },
        },
      }}
      trapFocus
      closeOnEscape={false}
      classNames={{ dropdown: `${classes.dropdown} ${classes.treeDropdown}` }}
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
          <span className={classes.treeValue} data-placeholder={!selected || undefined}>
            {selected?.label ?? placeholder}
          </span>
        </InputBase>
      </Popover.Target>
      <Popover.Dropdown
        ref={showInTopLayer}
        data-field-surface="picker"
        popover={useTopLayer ? 'manual' : undefined}
        onKeyDownCapture={handleEscape}
      >
        <SearchInput
          data-mantine-stop-propagation="true"
          data-autofocus
          appearance="compact"
          placeholder={searchLabel}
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
            className={classes.treeOptions}
            classNames={{ content: classes.treeOptionsContent }}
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
                  className={classes.treeOption}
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
                    {renderNodeIcon && <span className={classes.treeLabelIcon}>{renderNodeIcon(node)}</span>}
                    {node.label}
                  </Text>
                  {nodeSelected && <Icon className={classes.treeCheck} path={mdiCheck} size="16px" />}
                </div>
              )}
            />
          </ScrollArea.Autosize>
        ) : (
          <Text size="sm" c="dimmed" ta="center" py="xs">
            {searching ? noResultsLabel : emptyLabel}
          </Text>
        )}
        {clearOption && (
          <UnstyledButton
            type="button"
            data-mantine-stop-propagation="true"
            className={classes.treeClear}
            aria-pressed={draft === null}
            onClick={() => setDraft(null)}
          >
            <span className={classes.treeClearIcon}>{clearOption.icon}</span>
            <span>{clearOption.label}</span>
            {draft === null && <Icon className={classes.treeCheck} path={mdiCheck} size="16px" />}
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
            {cancelLabel}
          </Button>
          <Button
            type="button"
            data-mantine-stop-propagation="true"
            size="xs"
            onClick={confirm}
            disabled={draft === null && !clearOption}
          >
            {confirmLabel}
          </Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  )
}
