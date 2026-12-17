import { Tabs } from '@mantine/core'
import { Icon } from '@mdi/react'
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import classes from './IconTabs.module.css'
import layout from './WorkspacePage.module.css'

export interface WorkspaceNavigation {
  tabs: { tabKey: string; icon: string; label: string; count?: number }[]
  /** null when the requested page is not yet in the authorized tab list. */
  active: number | null
  onTabChange: (tabIndex: number, tabKey: string) => void
}

interface IconTabsProps extends WorkspaceNavigation {
  'aria-label': string
  aside: ReactNode
  asidePosition?: 'start' | 'end'
  children: ReactNode
}

export const IconTabsFocus = createContext<RefObject<string | undefined> | null>(null)

// Project and admin routes replace their tablist. Transfer focus only when the
// focused tab survives as the selected tab in the new route.
function useTabListFocus() {
  const focusRef = useContext(IconTabsFocus)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !focusRef) return
    const selected = element.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
    if (focusRef.current && selected?.dataset.tabKey === focusRef.current) selected.focus({ preventScroll: true })
    focusRef.current = undefined
    return () => {
      const focused = document.activeElement
      focusRef.current = focused instanceof HTMLElement && element.contains(focused) ? focused.dataset.tabKey : undefined
    }
  }, [focusRef])
  return list
}

export function IconTabs({ active, onTabChange, tabs, aside, asidePosition = 'start', children, 'aria-label': label }: IconTabsProps) {
  const list = useTabListFocus()
  // The committed route owns both the highlighted tab and the visible panel.
  const current = active === null ? null : tabs[active]?.tabKey ?? null
  return (
    <Tabs
      unstyled
      className={classes.workspace}
      value={current}
      keepMounted={false}
      onChange={(key) => {
        const index = tabs.findIndex((tab) => tab.tabKey === key)
        if (index >= 0) onTabChange(index, tabs[index].tabKey)
      }}
    >
      <header className={layout.header}>
        {asidePosition === 'start' && aside}
        <Tabs.List
          ref={list}
          aria-label={label}
          className={classes.panes}
          onKeyDownCapture={(event) => {
            // Leave browser history shortcuts and single-entry route actions alone.
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            if (event.altKey || event.ctrlKey || event.metaKey || tabs.length === 1) event.stopPropagation()
          }}
        >
          {tabs.map(({ tabKey, icon, label, count }, index) => (
            <Tabs.Tab
              key={tabKey}
              value={tabKey}
              data-tab-key={tabKey}
              tabIndex={current === null ? (index === 0 ? 0 : -1) : undefined}
              className={classes.default}
            >
              <span className={classes.inner}>
                <span className={classes.icon} aria-hidden="true"><Icon path={icon} size="100%" /></span>
                <span className={classes.label}>{label}</span>
                {count != null && <span className={classes.count}>{count}</span>}
              </span>
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {asidePosition === 'end' && aside}
      </header>
      {current === null ? <div className={layout.panel}>{children}</div> : tabs.map(({ tabKey }) => (
        <Tabs.Panel key={tabKey} value={tabKey} className={layout.panel}>
          {children}
        </Tabs.Panel>
      ))}
    </Tabs>
  )
}
