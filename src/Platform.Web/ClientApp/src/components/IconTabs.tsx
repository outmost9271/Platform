import { Group, GroupProps, MantineColor, Tabs, useMantineColorScheme, useMantineTheme } from '@mantine/core'
import { clamp } from '@mantine/hooks'
import React, { createContext, FC, useContext, useLayoutEffect, useRef, useState } from 'react'
import { LogoHeader } from '@Components/LogoHeader'
import { useIsMobile } from '@Utils/ThemeOverride'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import classes from '@Styles/IconTabs.module.css'

interface TabProps {
  tabKey: string
  color?: MantineColor
  icon?: React.ReactNode
  label?: React.ReactNode
}

interface IconTabsProps extends GroupProps {
  position?: React.CSSProperties['justifyContent']
  tabs: TabProps[]
  grow?: boolean
  active?: number
  withIcon?: boolean
  disabled?: boolean
  aside?: React.ReactNode
  onTabChange?: (tabIndex: number, tabKey: string) => void
}

export const IconTabsFocus = createContext<React.RefObject<string | undefined> | null>(null)

// Project and admin routes replace their tablist. Transfer focus only when the
// focused tab survives as the selected tab in the new route.
function useTabListFocus() {
  const focusRef = useContext(IconTabsFocus)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !focusRef) return
    const selected = element.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
    if (focusRef.current && selected?.dataset.tabKey === focusRef.current) selected.focus()
    focusRef.current = undefined
    return () => {
      const focused = document.activeElement
      focusRef.current = focused instanceof HTMLElement && element.contains(focused) ? focused.dataset.tabKey : undefined
    }
  }, [focusRef])
  return list
}

export const IconTabs: FC<IconTabsProps> = (props) => {
  const { active, onTabChange, tabs, withIcon, aside, disabled, children, ...others } = props
  const [activeTab, setActiveTab] = useState(active ?? 0)
  const list = useTabListFocus()
  const isMobile = useIsMobile()
  const theme = useMantineTheme()
  const { colorScheme } = useMantineColorScheme()
  const resolveColor = (color?: MantineColor) =>
    color ? theme.colors[theme.primaryColor][colorScheme === 'dark' ? 4 : 6] : undefined
  const current = clamp(active ?? activeTab, 0, tabs.length - 1)

  useSyncOnChange([active], () => setActiveTab(active ?? 0))

  return (
    <Tabs
      unstyled
      className={classes.workspace}
      value={tabs[current]?.tabKey ?? null}
      keepMounted={false}
      onChange={(key) => {
        const index = tabs.findIndex((tab) => tab.tabKey === key)
        if (index < 0) return
        if (active === undefined) setActiveTab(index)
        onTabChange?.(index, tabs[index].tabKey)
      }}
    >
      <Group gap={0} justify="space-between" w="100%" wrap="nowrap">
        {aside}
        {withIcon && !isMobile && <LogoHeader className={classes.brand} />}
        <Group
          renderRoot={({ children: items, ...props }) => (
            <Tabs.List {...props} ref={list}>
              {items}
            </Tabs.List>
          )}
          className={classes.panes}
          onKeyDownCapture={(event) => {
            // Leave browser history shortcuts and single-entry route actions alone.
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            if (event.altKey || event.ctrlKey || event.metaKey || tabs.length === 1) event.stopPropagation()
          }}
          {...others}
        >
          {tabs.map(({ tabKey, icon, label, color }) => (
            <Tabs.Tab
              key={tabKey}
              value={tabKey}
              data-tab-key={tabKey}
              className={classes.default}
              disabled={disabled}
              __vars={{ '--tab-active-color': resolveColor(color) }}
            >
              <span className={classes.inner}>
                {icon && <span className={classes.icon}>{icon}</span>}
                {label && <span className={classes.label}>{label}</span>}
              </span>
            </Tabs.Tab>
          ))}
        </Group>
      </Group>
      {children !== undefined &&
        tabs.map(({ tabKey }) => (
          <Tabs.Panel key={tabKey} value={tabKey} className={classes.panel}>
            {children}
          </Tabs.Panel>
        ))}
    </Tabs>
  )
}
