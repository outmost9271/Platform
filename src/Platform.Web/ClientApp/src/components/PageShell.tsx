import { AppShell, useMantineColorScheme, useMantineTheme } from '@mantine/core'
import { FC, PropsWithChildren, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { AppHeader } from '@Components/AppHeader'
import { AppNavbar } from '@Components/AppNavbar'
import { CustomColorModal } from '@Components/CustomColorModal'
import { IconTabsFocus } from '@Components/IconTabs'
import { Watermark } from '@Components/Watermark'
import { WithWiderScreen } from '@Components/WithWiderScreen'
import { getAdminGroup } from '@Components/admin/adminNavigation'
import { rememberNavigation } from '@Components/admin/navigationHistory'
import { useIsMobile } from '@Utils/ThemeOverride'
import { useUser } from '@Hooks/useUser'
import { Role } from '@Api'

export interface AppControlProps {
  openColorModal: () => void
}

export const PageShell: FC<PropsWithChildren> = ({ children }) => {
  const location = useLocation()
  const theme = useMantineTheme()
  const { colorScheme } = useMantineColorScheme()
  const { user, error } = useUser({ watchSession: true })
  const isMobile = useIsMobile()
  const tabFocus = useRef<string>(undefined)
  const [colorModalOpened, setColorModalOpened] = useState(false)
  const openColorModal = () => setColorModalOpened(true)

  const adminId = !error && user?.role === Role.Admin ? user.userId : undefined
  useEffect(() => {
    if (adminId) rememberNavigation(adminId, location)
  }, [adminId, location])

  return (
    <WithWiderScreen minWidth={getAdminGroup(location.pathname) ? 1080 : 0}>
      <Watermark
        text={!error ? (user?.userId ?? '') : ''}
        textColor={colorScheme === 'dark' ? theme.colors.gray[3] : theme.colors.gray[7]}
        rotate={-12}
        textSize={14}
        gutter={22}
        opacity={colorScheme === 'dark' ? 0.018 : 0.025}
      >
        <AppShell
          p={0}
          transitionDuration={0}
          header={isMobile ? { height: 60 } : undefined}
          navbar={isMobile ? undefined : { width: 65, breakpoint: 'sm', collapsed: { mobile: true } }}
        >
          {isMobile ? <AppHeader openColorModal={openColorModal} /> : <AppNavbar openColorModal={openColorModal} />}
          <AppShell.Main w="100%">
            <IconTabsFocus.Provider value={tabFocus}>{children}</IconTabsFocus.Provider>
            <CustomColorModal opened={colorModalOpened} onClose={() => setColorModalOpened(false)} />
          </AppShell.Main>
        </AppShell>
      </Watermark>
    </WithWiderScreen>
  )
}
