import { ActionIcon, AppShell, Avatar, Menu, MenuDivider, Stack, Tooltip, useMantineColorScheme } from '@mantine/core'
import {
  mdiAccountCircleOutline,
  mdiCached,
  mdiFileChartOutline,
  mdiFolderOutline,
  mdiHandshakeOutline,
  mdiHomeVariantOutline,
  mdiInformationOutline,
  mdiLogin,
  mdiLogout,
  mdiNoteTextOutline,
  mdiPalette,
  mdiTranslate,
  mdiWeatherNight,
  mdiWeatherSunny,
  mdiWrenchOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { FC, startTransition, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import { LogoBox } from '@Components/LogoBox'
import type { AppControlProps } from '@Components/PageShell'
import { adminGroups, getAdminGroup, matchesNavPath } from '@Components/admin/adminNavigation'
import { getGroupDestination, getModeDestination, rememberNavigation } from '@Components/admin/navigationHistory'
import { clearLocalCache } from '@Utils/Cache'
import { LanguageMap, SupportedLanguages, useLanguage } from '@Utils/I18n'
import { Permission, type PermissionCode, useLogOut, usePermission, useUser } from '@Hooks/useUser'
import { Role } from '@Api'
import classes from '@Styles/AppNavbar.module.css'
import misc from '@Styles/Misc.module.css'

interface NavbarItem {
  icon: string
  label: string
  link: string
  permission?: PermissionCode
}

const publicItems: NavbarItem[] = [
  { icon: mdiHomeVariantOutline, label: 'common.tab.home', link: '/' },
  { icon: mdiNoteTextOutline, label: 'common.tab.post', link: '/posts' },
  { icon: mdiFileChartOutline, label: 'common.tab.reporting', link: '/reports' },
  { icon: mdiHandshakeOutline, label: 'common.tab.customer_management', link: '/customers' },
  { icon: mdiFolderOutline, label: 'common.tab.projects', link: '/projects', permission: Permission.ProjectsAccess },
  { icon: mdiInformationOutline, label: 'common.tab.about', link: '/about' },
]

const tooltipEvents = { hover: true, focus: true, touch: false }

const NavbarLink: FC<NavbarItem & { isActive: boolean }> = ({ icon, label, link, isActive }) => {
  const { t } = useTranslation()
  const title = t(label)

  return (
    <Tooltip label={title} classNames={classes} position="right" events={tooltipEvents}>
      <ActionIcon
        component={Link}
        to={link}
        aria-label={title}
        aria-current={isActive ? 'location' : undefined}
        data-active={isActive || undefined}
        className={classes.link}
      >
        <Icon path={icon} size={1} />
      </ActionIcon>
    </Tooltip>
  )
}

export const AppNavbar: FC<AppControlProps> = ({ openColorModal }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const [languageOpened, setLanguageOpened] = useState(false)
  const { colorScheme, toggleColorScheme } = useMantineColorScheme()

  const logout = useLogOut()
  const { user, error } = useUser()
  const { allows } = usePermission()
  const { t } = useTranslation()
  const { setLanguage, supportedLanguages } = useLanguage()

  const loggedIn = user && !error
  const adminId = loggedIn && user.role === Role.Admin ? user.userId : undefined
  const activeGroup = adminId ? getAdminGroup(location.pathname) : undefined
  const adminMode = activeGroup !== undefined
  const adminLabel = t('common.tab.admin')
  const languageLabel = t('common.tab.switch_language')

  useEffect(() => {
    if (adminId) rememberNavigation(adminId, location)
  }, [adminId, location])

  const switchMode = () => {
    if (!adminId) return
    rememberNavigation(adminId, location)
    const destination = getModeDestination(adminId, !adminMode)
    startTransition(() => navigate(destination))
  }

  const links =
    adminId && adminMode
      ? adminGroups.map((group) => {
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
      : publicItems
          .filter((item) => !item.permission || (loggedIn && allows(item.permission)))
          .map((item) => (
            <NavbarLink key={item.label} {...item} isActive={matchesNavPath(location.pathname, item.link)} />
          ))

  return (
    <AppShell.Navbar className={classes.navbar} data-modal-workspace-sidebar>
      {/* Logo */}
      <AppShell.Section grow>
        <LogoBox size="100%" className={classes.logo} component={Link} to="/" />
      </AppShell.Section>

      <AppShell.Section className={cx(classes.section, misc.justifyCenter)}>{links}</AppShell.Section>

      <AppShell.Section className={cx(classes.section, misc.justifyEnd)}>
        <Stack w="100%" align="center" justify="center" gap={5}>
          {adminId && (
            <Tooltip label={adminLabel} classNames={classes} position="right" events={tooltipEvents}>
              <ActionIcon
                className={classes.link}
                aria-label={adminLabel}
                aria-pressed={adminMode}
                data-active={adminMode || undefined}
                data-admin-toggle
                onClick={switchMode}
              >
                <Icon path={mdiWrenchOutline} size={1} />
              </ActionIcon>
            </Tooltip>
          )}

          {/* Language */}
          <Menu position="right" offset={24} width={160} onChange={setLanguageOpened}>
            <Tooltip
              label={languageLabel}
              classNames={classes}
              position="right"
              events={tooltipEvents}
              disabled={languageOpened}
            >
              <Menu.Target>
                <ActionIcon className={classes.link} aria-label={languageLabel}>
                  <Icon path={mdiTranslate} size={1} />
                </ActionIcon>
              </Menu.Target>
            </Tooltip>

            <Menu.Dropdown>
              {supportedLanguages.map((lang: SupportedLanguages) => (
                <Menu.Item key={lang} fw={500} onClick={() => setLanguage(lang)}>
                  {LanguageMap[lang] ?? lang}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>

          {/* Color Mode */}
          <Tooltip
            label={t('common.tab.theme.switch_to', {
              theme: colorScheme === 'dark' ? t('common.tab.theme.light') : t('common.tab.theme.dark'),
            })}
            classNames={classes}
            position="right"
          >
            <ActionIcon onClick={() => toggleColorScheme()} className={classes.link}>
              {colorScheme === 'dark' ? (
                <Icon path={mdiWeatherSunny} size={1} />
              ) : (
                <Icon path={mdiWeatherNight} size={1} />
              )}
            </ActionIcon>
          </Tooltip>

          {/* User Info */}
          <Menu position="right-end" offset={24}>
            <Menu.Target>
              <ActionIcon className={classes.link}>
                {user?.avatar ? (
                  <Avatar alt="avatar" src={user?.avatar} radius="md" size="md">
                    {user.userName?.slice(0, 1) ?? 'U'}
                  </Avatar>
                ) : (
                  <Icon path={mdiAccountCircleOutline} size={1} />
                )}
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {loggedIn && (
                <>
                  <Menu.Label>{user?.userName}</Menu.Label>
                  <Menu.Item
                    component={Link}
                    to="/account/profile"
                    leftSection={<Icon path={mdiAccountCircleOutline} size={1} />}
                  >
                    {t('common.tab.account.profile')}
                  </Menu.Item>
                </>
              )}
              <Menu.Item onClick={clearLocalCache} leftSection={<Icon path={mdiCached} size={1} />}>
                {t('common.tab.account.clean_cache')}
              </Menu.Item>
              <Menu.Item onClick={openColorModal} leftSection={<Icon path={mdiPalette} size={1} />}>
                {t('common.content.color.title')}
              </Menu.Item>
              <MenuDivider />
              {loggedIn ? (
                <Menu.Item color="red" onClick={logout} leftSection={<Icon path={mdiLogout} size={1} />}>
                  {t('common.tab.account.logout')}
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
