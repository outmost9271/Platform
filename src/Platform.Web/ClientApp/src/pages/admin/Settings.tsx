import { generateColors } from '@mantine/colors-generator'
import {
  Alert,
  Button,
  ColorInput,
  Divider,
  FileInput,
  Grid,
  Group,
  Text,
  InputBase,
  type InputWrapperProps,
  Loader,
  SimpleGrid,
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
import { FC, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ColorPreview } from '@Components/ColorPreview'
import { LogoBox } from '@Components/LogoBox'
import { withAdminPage } from '@Components/admin/AdminPage'
import { WithAdminTab } from '@Components/admin/WithAdminTab'
import { adminAccessDenied, useAdminReadOptions } from '@Components/admin/useAdminReadOptions'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { firstLineSwitchStyles, SwitchLabel } from '@Components/admin/SwitchLabel'
import { webCryptoAvailable } from '@Utils/Crypto'
import { IMAGE_MIME_TYPES, tryGetErrorMsg } from '@Utils/Shared'
import { OnceSWRConfig, useCaptchaConfig, useConfig } from '@Hooks/useConfig'
import api, { AccountPolicy, ConfigEditModel, GlobalConfig } from '@Api'
import misc from '@Styles/Misc.module.css'
import classes from './Settings.module.css'

// Explanations can wrap without shifting a field away from its neighbours.
const platformFieldOrder: InputWrapperProps['inputWrapperOrder'] = ['label', 'input', 'description', 'error']

type SaveState =
  | { kind: 'idle' | 'saving' | 'resetting' | 'saved' }
  | { kind: 'config_failed' | 'logo_failed' | 'reset_failed'; detail: string }

const Configs: FC = () => {
  const { data, error, isValidating, mutate } = api.admin.useAdminGetConfigs({ ...OnceSWRConfig, ...useAdminReadOptions() })
  const configs = adminAccessDenied(error) ? undefined : data
  const { mutate: mutateCaptchaConfig } = useCaptchaConfig()
  const { mutate: mutateConfig } = useConfig()
  const { t } = useTranslation()
  const theme = useMantineTheme()
  const encryptionHelp = useId()
  const [state, setState] = useState<SaveState>({ kind: 'idle' })
  const busy = state.kind === 'saving' || state.kind === 'resetting'
  const [logo, setLogo] = useState<{ file: File; url: string } | null>(null)
  useEffect(() => {
    if (logo) return () => URL.revokeObjectURL(logo.url)
  }, [logo])

  // Keep unsaved fields separate from refreshes (including an independent logo reset).
  const [draft, setDraft] = useState<ConfigEditModel>({})
  const globalConfig = { ...configs?.globalConfig, ...draft.globalConfig }
  const accountPolicy = { ...configs?.accountPolicy, ...draft.accountPolicy }
  const changePlatform = (patch: GlobalConfig) => {
    setDraft((prev) => ({ ...prev, globalConfig: { ...prev.globalConfig, ...patch } }))
    setState({ kind: 'idle' })
  }
  const changePolicy = (patch: AccountPolicy) => {
    setDraft((prev) => ({ ...prev, accountPolicy: { ...prev.accountPolicy, ...patch } }))
    setState({ kind: 'idle' })
  }
  const color = globalConfig.customTheme ?? ''
  const validColor = /^#[0-9A-F]{6}$/i.test(color)
  const colors = validColor ? generateColors(color) : theme.colors.brand

  const updateConfig = async () => {
    if (busy || !configs) return
    setState({ kind: 'saving' })

    // An unchanged retry after partial success must not overwrite the configuration again.
    if (state.kind !== 'logo_failed') {
      const conf = { globalConfig: { ...globalConfig, customTheme: validColor ? color : '' }, accountPolicy }
      try {
        await api.admin.adminUpdateConfigs(conf)
      } catch (e) {
        setState({ kind: 'config_failed', detail: tryGetErrorMsg(e, t) })
        return
      }
      void mutate(conf, { revalidate: false })
      setDraft({})
      void mutateCaptchaConfig()
    }

    try {
      if (logo) {
        await api.admin.adminUpdateLogo({ file: logo.file })
        setLogo(null)
      }
      setState({ kind: 'saved' })
    } catch (e) {
      setState({ kind: 'logo_failed', detail: tryGetErrorMsg(e, t) })
    } finally {
      // The settings already took effect, even if the separate upload failed.
      void mutate()
      void mutateConfig()
    }
  }

  const onResetLogo = async () => {
    if (busy) return
    setState({ kind: 'resetting' })
    try {
      await api.admin.adminResetLogo()
      setLogo(null)
      void mutate({ ...configs, globalConfig: { ...configs?.globalConfig, logoHash: '', faviconHash: '' } })
      void mutateConfig((current) => ({ ...current, logoUrl: null }))
      setState({ kind: 'idle' })
    } catch (e) {
      setState({ kind: 'reset_failed', detail: tryGetErrorMsg(e, t) })
    }
  }

  const retry = error && (
    <RetryNotice loading={isValidating} onRetry={() => void mutate()} retryLabel={t('common.button.retry')}>
      {tryGetErrorMsg(error, t)}
    </RetryNotice>
  )
  if (!configs) {
    return (
      <WithAdminTab>
        <Stack w="100%" gap="md">
          <Stack gap="sm">
            <Title order={2}>{t('admin.content.settings.platform.title')}</Title>
            <Divider />
            {retry || <PendingRegion minHeight={300}><Loader size="sm" /></PendingRegion>}
          </Stack>
          <Stack gap="sm">
            <Title order={2}>{t('admin.content.settings.account.title')}</Title>
            <Divider />
          </Stack>
        </Stack>
      </WithAdminTab>
    )
  }

  const buttonLabels = {
    saving: t('admin.content.settings.saving'),
    resetting: t('admin.content.settings.resetting'),
    saved: t('admin.content.settings.saved'),
    logo_failed: t('admin.content.settings.retry_logo'),
  }

  return (
    <WithAdminTab>
      <Button
        className={misc.fixedButton}
        __vars={{
          '--fixed-right': 'calc(0.05 * (100vw - 70px - 2rem) + 1rem)',
        }}
        variant="filled"
        size="md"
        leftSection={
          busy ? <Loader size="xs" /> : <Icon path={state.kind === 'saved' ? mdiCheck : mdiContentSaveOutline} size={1} />
        }
        onClick={updateConfig}
        disabled={busy || state.kind === 'saved'}
        aria-busy={busy}
        aria-live="polite"
      >
        {state.kind === 'idle' || state.kind === 'config_failed' || state.kind === 'reset_failed'
          ? t('admin.button.save')
          : buttonLabels[state.kind]}
      </Button>
      <Stack w="100%" gap="md" aria-busy={busy} inert={busy || undefined}>
        {retry}
        {'detail' in state && (
          <Alert
            role="alert"
            color={state.kind === 'logo_failed' ? 'orange' : 'red'}
            title={t(`admin.content.settings.${state.kind}`)}
          >
            {state.detail}
          </Alert>
        )}
        <Stack gap="sm">
          <Title order={2}>{t('admin.content.settings.platform.title')}</Title>
          <Divider />
          <Grid align="flex-start">
            <Grid.Col span="auto" miw={0}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.name.label')}
                description={t('admin.content.settings.platform.name.description')}
                placeholder="YIIXCRM"
                value={globalConfig.title ?? ''}
                onChange={(e) => changePlatform({ title: e.currentTarget.value })}
              />
            </Grid.Col>
            <Grid.Col span="auto" miw={0}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.slogan.label')}
                description={t('admin.content.settings.platform.slogan.description')}
                placeholder="客户管理系统"
                value={globalConfig.slogan ?? ''}
                onChange={(e) => changePlatform({ slogan: e.currentTarget.value })}
              />
            </Grid.Col>
            <Grid.Col span="auto" miw={0}>
              <FileInput
                size="sm"
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.logo.label')}
                description={t('admin.content.settings.platform.logo.description')}
                placeholder={
                  globalConfig.faviconHash
                    ? t('admin.placeholder.settings.logo.custom')
                    : t('admin.placeholder.settings.logo.default')
                }
                accept={IMAGE_MIME_TYPES.join(',')}
                value={logo?.file ?? null}
                onChange={(file) => {
                  setLogo(file ? { file, url: URL.createObjectURL(file) } : null)
                  setState({ kind: 'idle' })
                }}
                rightSectionPointerEvents="all"
                rightSection={
                  <Tooltip label={t('common.button.reset')}>
                    <ActionIcon type="button" aria-label={t('common.button.reset')} onClick={onResetLogo}>
                      <Icon path={mdiRestore} size={0.85} />
                    </ActionIcon>
                  </Tooltip>
                }
              />
            </Grid.Col>
            <Grid.Col span="content">
              <Group gap="sm" align="flex-end" wrap="nowrap">
                {[20, 40, 60, 80].map((size) => (
                  <Stack align="center" justify="space-between" gap={0} key={size}>
                    <LogoBox size={size} url={logo?.url} />
                    <Text fw="bold" ta="center" size="xs">
                      {size}px
                    </Text>
                  </Stack>
                ))}
              </Group>
            </Grid.Col>
          </Grid>
          <Grid columns={4} align="flex-start">
            <Grid.Col span={2}>
              <TextInput
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.description.label')}
                description={t('admin.content.settings.platform.description.description')}
                placeholder="YIIXCRM 客户管理系统"
                value={globalConfig.description ?? ''}
                onChange={(e) => changePlatform({ description: e.currentTarget.value })}
              />
            </Grid.Col>
            <Grid.Col span={1}>
              <ColorInput
                size="sm"
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.color.label')}
                description={t('admin.content.settings.platform.color.description')}
                placeholder={t('common.content.color.custom.placeholder')}
                value={color}
                onChange={(customTheme) => {
                  if (customTheme !== color) changePlatform({ customTheme })
                }}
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
            <Grid.Col span={4} className={classes.footerRow}>
              <TextInput
                classNames={{ root: classes.footerField, wrapper: classes.footerControl, description: classes.help }}
                inputWrapperOrder={platformFieldOrder}
                label={t('admin.content.settings.platform.footer.label')}
                description={t('admin.content.settings.platform.footer.description')}
                placeholder={t('admin.placeholder.settings.footer')}
                value={globalConfig.footerInfo ?? ''}
                onChange={(e) => changePlatform({ footerInfo: e.currentTarget.value })}
              />
              <Switch
                className={classes.encryption}
                checked={globalConfig.apiEncryption ?? false}
                disabled={!webCryptoAvailable}
                readOnly
                label={<Text component="span" fw={500}>{t('admin.content.settings.platform.api_encryption.label')}</Text>}
                aria-describedby={encryptionHelp}
                onChange={(e) => changePlatform({ apiEncryption: e.currentTarget.checked })}
              />
              <Stack id={encryptionHelp} className={classes.help} gap={1}>
                <Text size="xs" c="dimmed">{t('admin.content.settings.platform.api_encryption.description')}</Text>
                {!webCryptoAvailable && (
                  <Text size="xs" c="alert" fw={500}>{t('admin.content.settings.platform.api_encryption.not_available')}</Text>
                )}
              </Stack>
            </Grid.Col>
          </Grid>
        </Stack>
        <Stack gap="sm">
          <Title order={2}>{t('admin.content.settings.account.title')}</Title>
          <Divider />
          <SimpleGrid cols={4}>
            <Switch
              styles={firstLineSwitchStyles}
              checked={accountPolicy.allowRegister ?? true}
              label={SwitchLabel(
                t('admin.content.settings.account.allow_register.label'),
                t('admin.content.settings.account.allow_register.description')
              )}
              onChange={(e) => changePolicy({ allowRegister: e.currentTarget.checked })}
            />
            <Switch
              styles={firstLineSwitchStyles}
              checked={accountPolicy.emailConfirmationRequired ?? false}
              label={SwitchLabel(
                t('admin.content.settings.account.email_confirmation_required.label'),
                t('admin.content.settings.account.email_confirmation_required.description')
              )}
              onChange={(e) => changePolicy({ emailConfirmationRequired: e.currentTarget.checked })}
            />
            <Switch
              styles={firstLineSwitchStyles}
              checked={accountPolicy.activeOnRegister ?? true}
              label={SwitchLabel(
                t('admin.content.settings.account.auto_active.label'),
                t('admin.content.settings.account.auto_active.description')
              )}
              onChange={(e) => changePolicy({ activeOnRegister: e.currentTarget.checked })}
            />
            <Switch
              styles={firstLineSwitchStyles}
              checked={accountPolicy.useCaptcha ?? false}
              label={SwitchLabel(
                t('admin.content.settings.account.use_captcha.label'),
                t('admin.content.settings.account.use_captcha.description')
              )}
              onChange={(e) => changePolicy({ useCaptcha: e.currentTarget.checked })}
            />
          </SimpleGrid>
          <TextInput
            label={t('admin.content.settings.account.email_domain_list.label')}
            description={t('admin.content.settings.account.email_domain_list.description')}
            placeholder={t('admin.placeholder.settings.email_domain_list')}
            value={accountPolicy.emailDomainList ?? ''}
            onChange={(e) => changePolicy({ emailDomainList: e.currentTarget.value })}
          />
        </Stack>
      </Stack>
    </WithAdminTab>
  )
}

export default withAdminPage(Configs)
