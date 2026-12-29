import { AppShell, Avatar, Center, Menu, Stack, Tooltip, UnstyledButton, useMantineColorScheme } from '@mantine/core'
import {
  mdiAccountCircleOutline,
  mdiAccountSwitchOutline,
  mdiCached,
  mdiCheck,
  mdiCogOutline,
  mdiLogin,
  mdiLogout,
  mdiPalette,
  mdiTranslate,
  mdiWeatherNight,
  mdiWeatherSunny,
  mdiWrenchOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, startTransition, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import { LogoBox } from './LogoBox'
import type { AppControlProps } from './PageShell'
import { adminGroups, getAdminGroup } from '@App/navigation/adminNavigation'
import { getGroupDestination, getModeDestination, rememberNavigation } from '@App/navigation/navigationHistory'
import { defaultDestination, type NavbarItem, usePublicNavigation } from '@App/navigation/publicNavigation'
import { clearLocalCache } from '@App/session/Cache'
import { aTrustView } from '@App/session/atrust'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { LanguageMap, SupportedLanguages, useLanguage } from '@Shared/i18n/I18n'
import { useConfig } from '@Hooks/useConfig'
import { useLogOut, usePermission } from '@App/session/useUser'
import { Role } from '@Api'
import classes from './AppNavbar.module.css'

// Mantine UI · NavbarMinimal. The router owns selection; placeholders reserve the same space as links.
const navTooltip = {
  position: 'right',
  offset: 20,
  transitionProps: { duration: 0 },
  events: { hover: true, focus: true, touch: false },
  classNames: { tooltip: classes.tooltip },
} as const

const NavSlot = () => <span aria-hidden="true" className={classes.slot} />

const NavbarLink: FC<NavbarItem & { isActive: boolean }> = ({ icon, label, link, isActive }) => {
  const { t } = useTranslation()
  const title = t(label)

  return (
    <Tooltip label={title} {...navTooltip}>
      <UnstyledButton
        component={Link}
        to={link}
        aria-label={title}
        aria-current={isActive ? 'location' : undefined}
        data-active={isActive || undefined}
        className={classes.link}
      >
        <Icon path={icon} size={1} aria-hidden />
      </UnstyledButton>
    </Tooltip>
  )
}

export const AppNavbar: FC<AppControlProps> = ({ openColorModal, openPreferences }) => {
  const text = useBilingualText()
  const location = useLocation()
  const navigate = useNavigate()
  const [languageOpened, setLanguageOpened] = useState(false)
  const { colorScheme, toggleColorScheme } = useMantineColorScheme()

  const logout = useLogOut()
  const session = usePermission()
  const { status, role, mutate, isValidating } = session
  const { config } = useConfig()
  const publicItems = usePublicNavigation(session)
  const { t } = useTranslation()
  const { language, setLanguage, supportedLanguages } = useLanguage()

  const user = status === 'authenticated' ? session.user : undefined
  const unresolved = status === 'pending' || status === 'unavailable'
  const adminId = role === Role.Admin ? user?.userId : undefined
  const activeGroup = getAdminGroup(location.pathname)
  const adminMode = activeGroup !== undefined
  const adminLabel = t('common.tab.admin')
  const languageLabel = t('common.tab.switch_language')

  const themeLabel = t('common.tab.theme.switch_to', {
    theme: colorScheme === 'dark' ? t('common.tab.theme.light') : t('common.tab.theme.dark'),
  })

  const switchMode = () => {
    if (!adminId) return
    rememberNavigation(adminId, location)
    const destination = getModeDestination(adminId, !adminMode)
    startTransition(() => navigate(destination))
  }

  const links =
    adminMode
      ? adminGroups.map((group) => {
          if (!adminId) return <NavSlot key={group.label} />
          const isActive = group === activeGroup
          return (
            <NavbarLink
              key={group.label}
              icon={group.icon}
              label={group.label}
              link={
                isActive
                  ? `${location.pathname}${location.search}${location.hash}`
                  : getGroupDestination(adminId, group)
              }
              isActive={isActive}
            />
          )
        })
      : publicItems.map(({ placeholder, ...item }) =>
          placeholder ? <NavSlot key={item.link} /> : <NavbarLink key={item.link} {...item} />
        )

  return (
    <AppShell.Navbar withBorder={false} className={classes.navbar} data-modal-workspace-sidebar>
      <Center>
        <LogoBox
          size={40}
          className={classes.logo}
          component={Link}
          to={defaultDestination.link}
          aria-label={`${config.title || 'YIIXCRM'} · ${t(defaultDestination.label)}`}
        />
      </Center>
      <AppShell.Section className={classes.navbarMain} aria-busy={status === 'pending' || undefined}>
        <Stack align="center" justify="center" gap="var(--nav-gap)">{links}</Stack>
      </AppShell.Section>

      <AppShell.Section>
        <Stack align="center" justify="center" gap={6}>
          {unresolved && <NavSlot />}
          {adminId && (
            <Tooltip label={adminLabel} {...navTooltip}>
              <UnstyledButton
                className={classes.link}
                aria-label={adminLabel}
                aria-pressed={adminMode}
                data-active={adminMode || undefined}
                data-admin-toggle
                onClick={switchMode}
              >
                <Icon path={mdiWrenchOutline} size={0.9} aria-hidden />
              </UnstyledButton>
            </Tooltip>
          )}

          {/* Language */}
          <Menu position="right" offset={24} width={160} onChange={setLanguageOpened}>
            <Tooltip label={languageLabel} {...navTooltip} disabled={languageOpened}>
              <Menu.Target>
                <UnstyledButton className={classes.link} aria-label={languageLabel}>
                  <Icon path={mdiTranslate} size={0.9} aria-hidden />
                </UnstyledButton>
              </Menu.Target>
            </Tooltip>

            <Menu.Dropdown className={classes.dropdown}>
              {supportedLanguages.map((lang: SupportedLanguages) => (
                <Menu.Item
                  key={lang}
                  onClick={() => setLanguage(lang)}
                  aria-current={lang === language || undefined}
                  rightSection={lang === language && <Icon path={mdiCheck} size={0.7} aria-hidden />}
                >
                  {LanguageMap[lang] ?? lang}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>

          {/* Color Mode */}
          <Tooltip label={themeLabel} {...navTooltip}>
            <UnstyledButton aria-label={themeLabel} onClick={() => toggleColorScheme()} className={classes.link}>
              <Icon path={colorScheme === 'dark' ? mdiWeatherSunny : mdiWeatherNight} size={0.9} aria-hidden />
            </UnstyledButton>
          </Tooltip>

          {/* User Info */}
          <Menu position="right-end" offset={24}>
            <Menu.Target>
              <UnstyledButton
                className={classes.link}
                aria-label={t('common.tab.account.menu', { defaultValue: '账号菜单' })}
                disabled={status === 'pending'}
              >
                {user?.avatar ? (
                  <Avatar alt="" src={user.avatar} radius="md" size="md">
                    {user.userName?.slice(0, 1) ?? 'U'}
                  </Avatar>
                ) : (
                  <Icon path={mdiAccountCircleOutline} size={1} aria-hidden />
                )}
              </UnstyledButton>
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              {user && (
                <>
                  <Menu.Label>{user?.userName}</Menu.Label>
                  <Menu.Item
                    component={Link}
                    to="/account/profile"
                    leftSection={<Icon path={mdiAccountCircleOutline} size={1} />}
                  >
                    {t('common.tab.account.profile')}
                  </Menu.Item>
                  {aTrustView && user.aTrustLogin && user.canSwitchATrust && (
                    <Menu.Item component="a" href="/sso/atrust/start" leftSection={<Icon path={mdiAccountSwitchOutline} size={1} aria-hidden />}>
                      {t('account.atrust.switch')}
                    </Menu.Item>
                  )}
                  {session.allows('projects.access') && <Menu.Item onClick={openPreferences} leftSection={<Icon path={mdiCogOutline} size={1} aria-hidden />}>
                    {text('个人配置', 'Preferences')}
                  </Menu.Item>}
                </>
              )}
              <Menu.Item onClick={clearLocalCache} leftSection={<Icon path={mdiCached} size={1} />}>
                {t('common.tab.account.clean_cache')}
              </Menu.Item>
              <Menu.Item onClick={openColorModal} leftSection={<Icon path={mdiPalette} size={1} />}>
                {t('common.content.color.title')}
              </Menu.Item>
              {unresolved ? (
                <Menu.Item disabled={isValidating} onClick={() => void mutate()} leftSection={<Icon path={mdiCached} size={1} />}>
                  {t('common.button.retry')}
                </Menu.Item>
              ) : user ? (
                <Menu.Item mt="xs" color="red" onClick={() => void logout()} leftSection={<Icon path={mdiLogout} size={1} />}>
                  {t(aTrustView ? 'account.atrust.logout' : 'common.tab.account.logout')}
                </Menu.Item>
              ) : (
                <Menu.Item
                  component={Link}
                  to={`/account/login?from=${location.pathname}`}
                  leftSection={<Icon path={mdiLogin} size={1} />}
                >
                  {t('common.tab.account.login')}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </Stack>
      </AppShell.Section>
    </AppShell.Navbar>
  )
}
