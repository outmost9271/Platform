import {
  AccordionChevron,
  Button,
  CheckIcon,
  Combobox,
  getTreeExpandedState,
  Group,
  Input,
  InputBase,
  NavLink,
  Popover,
  ScrollArea,
  Text,
  Tree,
  type TreeNodeData,
  useTree,
} from '@mantine/core'
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from 'react'
import { SearchInput } from './SearchInput'
import classes from './TreeSelect.module.css'
import { filterTree, openTreePath, type UiTreeNode } from './treeModel'

interface TreeSelectProps {
  nodes: UiTreeNode[]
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
    if (!opened || (draft === null && !clearOption)) return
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
      classNames={{ dropdown: classes.treeDropdown }}
    >
      <Popover.Target>
        <InputBase
          ref={trigger}
          component="button"
          type="button"
          label={label}
          aria-label={label}
          pointer
          variant="filled"
          rightSectionPointerEvents="none"
          rightSection={<Combobox.Chevron aria-hidden />}
          onClick={toggle}
          data-mantine-stop-propagation={opened ? 'true' : undefined}
          onKeyDown={handleEscape}
        >
          <Text span inherit truncate display="block" ta="start">
            {selected?.label ?? <Input.Placeholder>{placeholder}</Input.Placeholder>}
          </Text>
        </InputBase>
      </Popover.Target>
      <Popover.Dropdown
        inert={!opened || undefined}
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
              classNames={{ label: classes.treeOption }}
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
              renderNode={({ node, hasChildren, selected: nodeSelected, elementProps }) => (
                <div
                  {...elementProps}
                  onClick={(event) => {
                    elementProps.onClick(event)
                    choose(node.value, hasChildren)
                  }}
                >
                  <AccordionChevron size={16} className={classes.chevron} aria-hidden />
                  {renderNodeIcon?.(node)}
                  <Text span flex={1} size="sm" truncate title={typeof node.label === 'string' ? node.label : undefined}>
                    {node.label}
                  </Text>
                  {nodeSelected && <CheckIcon size={16} />}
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
          <NavLink
            component="button"
            type="button"
            data-mantine-stop-propagation="true"
            className={classes.treeClear}
            active={draft === null}
            aria-pressed={draft === null}
            leftSection={clearOption.icon}
            label={clearOption.label}
            rightSection={draft === null ? <CheckIcon size={16} /> : undefined}
            onClick={() => setDraft(null)}
          />
        )}
        <Group justify="flex-end" gap="xs" mt="xs" wrap="nowrap">
          <Button
            type="button"
            data-mantine-stop-propagation="true"
            size="xs"
            variant="light"
            color="gray"
            onClick={closeAndFocus}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            data-mantine-stop-propagation="true"
            size="xs"
            leftSection={<CheckIcon size={13} />}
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
