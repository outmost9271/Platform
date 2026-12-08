import { generateColors } from '@mantine/colors-generator'
import {
  Button,
  ColorInput,
  Divider,
  FileInput,
  Grid,
  Group,
  Text,
  InputBase,
  type InputWrapperProps,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  TextInput,
  Title,
  useMantineTheme,
  ActionIcon,
  Tooltip,
} from '@mantine/core'
import { mdiCheck, mdiContentSaveOutline, mdiRestore } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorPreview } from '@Components/ColorPreview'
import { LogoBox } from '@Components/LogoBox'
import { AdminPage } from '@Components/admin/AdminPage'
import { SwitchLabel } from '@Components/admin/SwitchLabel'
import { webCryptoAvailable } from '@Utils/Crypto'
import { showErrorMsg } from '@Utils/Shared'
import { IMAGE_MIME_TYPES } from '@Utils/Shared'
import { OnceSWRConfig, useCaptchaConfig, useConfig } from '@Hooks/useConfig'
import { useSyncOnChange } from '@Hooks/useSyncOnChange'
import api, { AccountPolicy, ConfigEditModel, GlobalConfig } from '@Api'
import misc from '@Styles/Misc.module.css'

// Explanations can wrap without shifting a field away from its neighbours.
const platformFieldOrder: InputWrapperProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

const Configs: FC = () => {
  const { data: configs, error, mutate } = api.admin.useAdminGetConfigs(OnceSWRConfig)
  const { mutate: mutateCaptchaConfig } = useCaptchaConfig()

  const { mutate: mutateConfig } = useConfig()
  const [disabled, setDisabled] = useState(false)
  const [globalConfig, setGlobalConfig] = useState<GlobalConfig | null | undefined>(configs?.globalConfig)
  const [accountPolicy, setAccountPolicy] = useState<AccountPolicy | null | undefined>(configs?.accountPolicy)
  const [color, setColor] = useState<string | undefined | null>(configs?.globalConfig?.customTheme)
  const [logoFile, setLogoFile] = useState<File | null>(null)

  const { t } = useTranslation()

  const [saved, setSaved] = useState(true)
  const theme = useMantineTheme()

  useSyncOnChange([configs], () => {
    if (configs) {
      setGlobalConfig(configs.globalConfig)
      setAccountPolicy(configs.accountPolicy)
      setColor(configs.globalConfig?.customTheme)
    }
  })

  const updateConfig = async (conf: ConfigEditModel) => {
    setDisabled(true)

    try {
      await api.admin.adminUpdateConfigs(conf)

      if (logoFile) {
        await api.admin.adminUpdateLogo({ file: logoFile })
      }

      mutate({ ...conf })
      mutateConfig({ ...conf.globalConfig })
      mutateCaptchaConfig()
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setDisabled(false)
    }
  }

  const onResetLogo = async () => {
    setDisabled(true)
    setLogoFile(null)

    try {
      await api.admin.adminResetLogo()
      mutate({ ...configs, globalConfig: { ...globalConfig, faviconHash: '' } })
      mutateConfig({ ...configs, logoUrl: '' })
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setDisabled(false)
    }
  }

  const colors = color && /^#[0-9A-F]{6}$/i.test(color) ? generateColors(color) : theme.colors.brand

  if (!configs) {
    return (
      <AdminPage>
        <Stack w="100%" gap="sm">
          <Title order={2}>{t('admin.content.settings.platform.title')}</Title>
          <Divider />
          {error ? (
            <Button variant="default" onClick={() => void mutate()}>
              {t('common.button.retry')}
            </Button>
          ) : (
            <Skeleton animate={false} h={180} aria-busy="true" />
          )}
        </Stack>
      </AdminPage>
    )
  }

  return (
    <AdminPage>
      <Button
        className={misc.fixedButton}
        __vars={{
          '--fixed-right': 'calc(0.05 * (100vw - 70px - 2rem) + 1rem)',
        }}
        variant="filled"
        size="md"
        leftSection={<Icon path={saved ? mdiContentSaveOutline : mdiCheck} size={1} />}
        onClick={() => {
          updateConfig({
            globalConfig: {
              ...globalConfig,
              customTheme: color && /^#[0-9A-F]{6}$/i.test(color) ? color : '',
            },
            accountPolicy,
          })
          setSaved(false)
          setTimeout(() => {
            setSaved(true)
          }, 500)
        }}
        disabled={!saved || disabled}
      >
        {t('admin.button.save')}
      </Button>
      <Stack w="100%" gap="md">
        <Stack gap="sm">
          <Title order={2}>{t('admin.content.settings.platform.title')}</Title>
          <Divider />
          <Grid columns={4} align="flex-start">
            <Grid.Col span={1}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.name.label')}
                description={t('admin.content.settings.platform.name.description')}
                placeholder="YIIXCRM"
                disabled={disabled}
                value={globalConfig?.title ?? ''}
                onChange={(e) => {
                  setGlobalConfig({ ...globalConfig, title: e.currentTarget.value })
                }}
              />
            </Grid.Col>
            <Grid.Col span={1}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.slogan.label')}
                description={t('admin.content.settings.platform.slogan.description')}
                placeholder="客户管理系统"
                disabled={disabled}
                value={globalConfig?.slogan ?? ''}
                onChange={(e) => {
                  setGlobalConfig({ ...globalConfig, slogan: e.currentTarget.value })
                }}
              />
            </Grid.Col>
            <Grid.Col span={1}>
              <FileInput
                size="sm"
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.logo.label')}
                description={t('admin.content.settings.platform.logo.description')}
                placeholder={
                  globalConfig?.faviconHash
                    ? t('admin.placeholder.settings.logo.custom')
                    : t('admin.placeholder.settings.logo.default')
                }
                disabled={disabled}
                accept={IMAGE_MIME_TYPES.join(',')}
                value={logoFile}
                onChange={setLogoFile}
                rightSection={
                  <Tooltip label={t('common.button.reset')}>
                    <ActionIcon type="button" aria-label={t('common.button.reset')} onClick={onResetLogo}>
                      <Icon path={mdiRestore} size={0.85} />
                    </ActionIcon>
                  </Tooltip>
                }
              />
            </Grid.Col>
            <Grid.Col p={0} span={1}>
              <Group gap="sm" align="flex-end" justify="center">
                {[20, 40, 60, 80].map((size) => (
                  <Stack align="center" justify="space-between" gap={0} key={size}>
                    <LogoBox size={size} url={logoFile ? URL.createObjectURL(logoFile) : undefined} />
                    <Text fw="bold" ta="center" size="xs">
                      {size}px
                    </Text>
                  </Stack>
                ))}
              </Group>
            </Grid.Col>
            <Grid.Col span={2}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.description.label')}
                description={t('admin.content.settings.platform.description.description')}
                placeholder="YIIXCRM 客户管理系统"
                disabled={disabled}
                value={globalConfig?.description ?? ''}
                onChange={(e) => {
                  setGlobalConfig({ ...globalConfig, description: e.currentTarget.value })
                }}
              />
            </Grid.Col>
            <Grid.Col span={1}>
              <ColorInput
                size="sm"
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.color.label')}
                description={t('admin.content.settings.platform.color.description')}
                placeholder={t('common.content.color.custom.placeholder')}
                disabled={disabled}
                value={color ?? ''}
                onChange={setColor}
              />
            </Grid.Col>
            <Grid.Col span={1}>
              <InputBase
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.color_palette.label')}
                description={t('admin.content.settings.platform.color_palette.description')}
                h="100%"
                variant="unstyled"
                component={ColorPreview}
                colors={colors}
                displayColorsInfo={false}
                classNames={{
                  input: misc.flex,
                }}
              />
            </Grid.Col>
            <Grid.Col span={3}>
              <TextInput
                label={t('admin.content.settings.platform.footer.label')}
                description={t('admin.content.settings.platform.footer.description')}
                placeholder={t('admin.placeholder.settings.footer')}
                disabled={disabled}
                value={globalConfig?.footerInfo ?? ''}
                onChange={(e) => {
                  setGlobalConfig({ ...globalConfig, footerInfo: e.currentTarget.value })
                }}
              />
            </Grid.Col>
            <Grid.Col span={1} className={misc.alignCenter}>
              <Switch
                checked={globalConfig?.apiEncryption ?? false}
                disabled={disabled || !webCryptoAvailable}
                readOnly
                label={SwitchLabel(
                  t('admin.content.settings.platform.api_encryption.label'),
                  t('admin.content.settings.platform.api_encryption.description'),
                  webCryptoAvailable ? null : t('admin.content.settings.platform.api_encryption.not_available')
                )}
                onChange={(e) =>
                  setGlobalConfig({
                    ...globalConfig,
                    apiEncryption: e.currentTarget.checked,
                  })
                }
              />
            </Grid.Col>
          </Grid>
        </Stack>
        <Stack gap="sm">
          <Title order={2}>{t('admin.content.settings.account.title')}</Title>
          <Divider />
          <SimpleGrid cols={4}>
            <Switch
              checked={accountPolicy?.allowRegister ?? true}
              disabled={disabled}
              label={SwitchLabel(
                t('admin.content.settings.account.allow_register.label'),
                t('admin.content.settings.account.allow_register.description')
              )}
              onChange={(e) =>
                setAccountPolicy({
                  ...accountPolicy,
                  allowRegister: e.currentTarget.checked,
                })
              }
            />
            <Switch
              checked={accountPolicy?.emailConfirmationRequired ?? false}
              disabled={disabled}
              label={SwitchLabel(
                t('admin.content.settings.account.email_confirmation_required.label'),
                t('admin.content.settings.account.email_confirmation_required.description')
              )}
              onChange={(e) =>
                setAccountPolicy({
                  ...accountPolicy,
                  emailConfirmationRequired: e.currentTarget.checked,
                })
              }
            />
            <Switch
              checked={accountPolicy?.activeOnRegister ?? true}
              disabled={disabled}
              label={SwitchLabel(
                t('admin.content.settings.account.auto_active.label'),
                t('admin.content.settings.account.auto_active.description')
              )}
              onChange={(e) =>
                setAccountPolicy({
                  ...accountPolicy,
                  activeOnRegister: e.currentTarget.checked,
                })
              }
            />
            <Switch
              checked={accountPolicy?.useCaptcha ?? false}
              disabled={disabled}
              label={SwitchLabel(
                t('admin.content.settings.account.use_captcha.label'),
                t('admin.content.settings.account.use_captcha.description')
              )}
              onChange={(e) =>
                setAccountPolicy({
                  ...accountPolicy,
                  useCaptcha: e.currentTarget.checked,
                })
              }
            />
          </SimpleGrid>
          <TextInput
            label={t('admin.content.settings.account.email_domain_list.label')}
            description={t('admin.content.settings.account.email_domain_list.description')}
            placeholder={t('admin.placeholder.settings.email_domain_list')}
            value={accountPolicy?.emailDomainList ?? ''}
            onChange={(e) => {
              setAccountPolicy({ ...accountPolicy, emailDomainList: e.currentTarget.value })
            }}
          />
        </Stack>
      </Stack>
    </AdminPage>
  )
}

export default Configs
