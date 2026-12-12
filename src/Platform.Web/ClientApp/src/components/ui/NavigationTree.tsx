import { ActionIcon, Box, Group, ScrollArea, Skeleton, Stack, Text, Title, Tooltip, Tree, UnstyledButton, getTreeExpandedState, useTree } from '@mantine/core'
import { mdiChevronDown, mdiChevronRight, mdiFolderOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { type ReactNode, useId, useMemo, useState } from 'react'
import classes from '@Styles/NavigationTree.module.css'
import { SearchInput } from './SearchInput'
import { filterTree, type UiTreeNode } from './treeModel'

interface NavigationTreeProps {
  nodes: UiTreeNode[]
  selectedId: string
  onSelect: (value: string) => void
  title: string
  icon?: ReactNode
  searchLabel: string
  emptyLabel: string
  noResultsLabel?: string
  expandLabel: string
  collapseLabel: string
  loading?: boolean
  featuredNode?: string
  quickItems?: readonly { value: string; label: string; icon?: ReactNode }[]
  create?: { label: string; onClick: () => void }
  metaDescription?: string
  nodeHints?: ReadonlyMap<string, string>
  renderNodeIcon?: (value: string) => ReactNode
  renderNodeMeta?: (value: string) => ReactNode
  renderNodeActions?: (value: string) => ReactNode
}

/** Immediate navigation; unlike TreeSelect, there is no draft or confirmation. */
export function NavigationTree({
  nodes, selectedId, onSelect, title, icon, searchLabel, emptyLabel, noResultsLabel = emptyLabel,
  expandLabel, collapseLabel, loading, featuredNode, quickItems, create,
  metaDescription, nodeHints, renderNodeIcon, renderNodeMeta, renderNodeActions,
}: NavigationTreeProps) {
  const heading = useId()
  const [focusedNode, setFocusedNode] = useState<string>()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [searchExpanded, setSearchExpanded] = useState<Record<string, boolean>>({})
  const searching = !!query.trim()
  const treeData = useMemo(() => filterTree(nodes, query), [nodes, query])
  const tree = useTree({
    selectedState: [selectedId],
    expandedState: searching
      ? { ...getTreeExpandedState(treeData, '*'), ...searchExpanded }
      : { ...(featuredNode ? { [featuredNode]: true } : {}), ...expanded },
    onExpandedStateChange: searching ? setSearchExpanded : setExpanded,
  })
  const activate = (id: string, hasChildren: boolean) => {
    if (id !== selectedId) onSelect(id)
    else if (hasChildren) tree.toggleExpanded(id)
  }

  return (
    <Box component="aside" aria-labelledby={heading} className={classes.panel}>
      <Group className={classes.header} justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          {icon}
          <Title order={3} size="h4" id={heading}>{title}</Title>
        </Group>
        {create && (
          <ActionIcon type="button" variant="light" aria-label={create.label} onClick={create.onClick}>
            <Icon path={mdiPlus} size={0.9} aria-hidden="true" />
          </ActionIcon>
        )}
      </Group>
      <Box className={classes.search}>
        <SearchInput placeholder={searchLabel} value={query} onChange={(event) => {
          setQuery(event.currentTarget.value)
          setSearchExpanded({})
        }} />
        {metaDescription && <Text size="xs" c="dimmed" mt="xs">{metaDescription}</Text>}
      </Box>
      <ScrollArea className={classes.treeScroll} classNames={nodeHints ? { content: classes.treeContent } : undefined} scrollbarSize={5}>
        <Stack gap={4} px={2} pb="md">
          {quickItems?.map((item) => (
            <UnstyledButton key={item.value} className={classes.specialNode} aria-pressed={selectedId === item.value}
              data-active={selectedId === item.value || undefined} onClick={() => onSelect(item.value)}>
              <Group gap="sm" wrap="nowrap">{item.icon}<Text size="sm" fw={500}>{item.label}</Text></Group>
            </UnstyledButton>
          ))}
          {treeData.length > 0 ? (
            <Tree data={treeData} tree={tree} levelOffset={12}
              expandOnClick={false} expandOnSpace={false} selectOnClick={false}
              onFocus={(event) => {
                // Mantine places keyboard focus on the treeitem, not the rendered label.
                const item = event.target
                if (nodeHints && item.matches('[role=treeitem]:focus-visible')) setFocusedNode(item.dataset.value)
              }}
              onBlur={() => setFocusedNode(undefined)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setFocusedNode(undefined)
                if (event.key !== 'Enter' && event.key !== ' ') return
                const item = event.target
                if (!(item instanceof HTMLElement) || !item.matches('[role=treeitem]') || !item.dataset.value) return
                event.preventDefault()
                activate(item.dataset.value, item.hasAttribute('aria-expanded'))
              }}
              renderNode={({ node, hasChildren, expanded: isOpen, elementProps }) => {
                const featured = node.value === featuredNode
                const hint = nodeHints?.get(node.value)
                const label = <Text size="sm" fw={featured ? 700 : 500} truncate style={{ flex: 1 }}>{node.label}</Text>
                const disclosure = (
                  <ActionIcon type="button" className={classes.disclosure} size="sm" variant="transparent"
                    disabled={!hasChildren} aria-expanded={hasChildren ? isOpen : undefined}
                    aria-label={isOpen ? collapseLabel : expandLabel}
                    onClick={(event) => { event.stopPropagation(); tree.toggleExpanded(node.value) }}
                    style={{ visibility: hasChildren ? undefined : 'hidden' }}>
                    <Icon path={isOpen ? mdiChevronDown : mdiChevronRight} size={0.75} aria-hidden="true" />
                  </ActionIcon>
                )
                return (
                  <div {...elementProps} className={cx(elementProps.className, classes.node)}
                    data-featured={featured || undefined} data-active={selectedId === node.value || undefined}
                    onClick={(event) => { elementProps.onClick(event); activate(node.value, hasChildren) }}>
                    {!featured && disclosure}
                    <span className={classes.nodeIcon} aria-hidden="true">
                      {renderNodeIcon?.(node.value) ?? <Icon path={mdiFolderOutline} size={0.85} />}
                    </span>
                    <Group className={classes.nodeContent} gap={4} wrap="nowrap"
                      onMouseEnter={() => setFocusedNode(undefined)}>
                      {hint ? (
                        <Tooltip label={hint} multiline maw={360} style={{ overflowWrap: 'anywhere' }}
                          opened={focusedNode === node.value ? true : undefined}>
                          {label}
                        </Tooltip>
                      ) : label}
                      {renderNodeMeta?.(node.value)}
                    </Group>
                    {renderNodeActions && <Group className={classes.nodeActions} gap={0} wrap="nowrap"
                      onClick={(event) => event.stopPropagation()}>{renderNodeActions(node.value)}</Group>}
                    {featured && disclosure}
                  </div>
                )
              }}
            />
          ) : loading ? <Skeleton animate={false} h={32} aria-busy="true" /> : (
            <Text className={classes.empty} size="sm" c="dimmed" ta="center" role="status">
              {searching ? noResultsLabel : emptyLabel}
            </Text>
          )}
        </Stack>
      </ScrollArea>
    </Box>
  )
}
