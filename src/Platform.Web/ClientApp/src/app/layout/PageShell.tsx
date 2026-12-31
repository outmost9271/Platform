import { AppShell, useMantineColorScheme, useMantineTheme } from '@mantine/core'
import { FC, PropsWithChildren, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { SWRConfig, useSWRConfig } from 'swr'
import { AppNavbar } from './AppNavbar'
import { CustomColorModal } from '@App/theme/CustomColorModal'
import { ProjectPreferences } from '@Features/projects/public/ProjectPreferences'
import { IconTabsFocus } from './IconTabs'
import { Watermark } from './Watermark'
import { rememberNavigation } from '@App/navigation/navigationHistory'
import { sessionFor } from '@App/session/sessionCache'
import { sessionAccess } from '@App/session/access'
import type { ProfileUserInfoModel } from '@Api'

export interface AppControlProps {
  openColorModal: () => void
  openPreferences: () => void
}

export const PageShell: FC<PropsWithChildren<{ user: ProfileUserInfoModel }>> = ({ children, user }) => {
  const location = useLocation()
  const theme = useMantineTheme()
  const { colorScheme } = useMantineColorScheme()
  const { cache, mutate } = useSWRConfig()
  const session = sessionFor(cache, mutate)
  const { generation } = session
  const workspace = useMemo(() => session.workspace(generation), [session, generation])
  const tabFocus = useRef<string>(undefined)
  const [colorModalOpened, setColorModalOpened] = useState(false)
  const openColorModal = () => setColorModalOpened(true)
  const [preferencesSession, setPreferencesSession] = useState<number>()

  const { localAdminId: adminId } = sessionAccess(user)
  useEffect(() => {
    if (adminId) rememberNavigation(adminId, location)
  }, [adminId, location])

  return (
    <Watermark
      text={user.userId ?? ''}
      textColor={colorScheme === 'dark' ? theme.colors.gray[3] : theme.colors.gray[7]}
      rotate={-12}
      textSize={14}
      gutter={22}
      opacity={colorScheme === 'dark' ? 0.018 : 0.025}
    >
      <AppShell p={0} transitionDuration={0} navbar={{ width: 65, breakpoint: 0 }}>
        <AppNavbar openColorModal={openColorModal} openPreferences={() => setPreferencesSession(generation)} />
        <AppShell.Main w="100%">
          <SWRConfig key={generation} value={workspace}>
            <IconTabsFocus.Provider value={tabFocus}>{children}</IconTabsFocus.Provider>
            {preferencesSession === generation && user.userId &&
              <ProjectPreferences userId={user.userId} onClose={() => setPreferencesSession(undefined)} />}
          </SWRConfig>
          <CustomColorModal opened={colorModalOpened} onClose={() => setColorModalOpened(false)} />
        </AppShell.Main>
      </AppShell>
    </Watermark>
  )
}
