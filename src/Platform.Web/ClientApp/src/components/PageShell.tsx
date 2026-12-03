import { AppShell, useMantineColorScheme, useMantineTheme } from '@mantine/core'
import { FC, PropsWithChildren, useState } from 'react'
import { useLocation } from 'react-router'
import { AppHeader } from '@Components/AppHeader'
import { AppNavbar } from '@Components/AppNavbar'
import { CustomColorModal } from '@Components/CustomColorModal'
import { Watermark } from '@Components/Watermark'
import { WithWiderScreen } from '@Components/WithWiderScreen'
import { getAdminGroup } from '@Components/admin/adminNavigation'
import { useIsMobile } from '@Utils/ThemeOverride'
import { useUser } from '@Hooks/useUser'

export interface AppControlProps {
  openColorModal: () => void
}

export const PageShell: FC<PropsWithChildren> = ({ children }) => {
  const { pathname } = useLocation()
  const theme = useMantineTheme()
  const { colorScheme } = useMantineColorScheme()
  const { user, error } = useUser({ watchSession: true })
  const isMobile = useIsMobile()
  const [colorModalOpened, setColorModalOpened] = useState(false)
  const openColorModal = () => setColorModalOpened(true)

  return (
    <WithWiderScreen minWidth={getAdminGroup(pathname) ? 1080 : 0}>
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
          header={{ height: 60, collapsed: !isMobile }}
          navbar={{ width: 65, breakpoint: 'sm', collapsed: { mobile: true } }}
        >
          <AppHeader openColorModal={openColorModal} />
          <AppNavbar openColorModal={openColorModal} />
          <AppShell.Main w="100%">
            {children}
            <CustomColorModal opened={colorModalOpened} onClose={() => setColorModalOpened(false)} />
          </AppShell.Main>
        </AppShell>
      </Watermark>
    </WithWiderScreen>
  )
}
