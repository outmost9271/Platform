import {
  Avatar,
  Box,
  Button,
  Group,
  Image,
  Indicator,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { Dropzone } from '@mantine/dropzone'
import { notifications, showNotification, updateNotification } from '@mantine/notifications'
import {
  mdiCameraOutline,
  mdiCheck,
  mdiClose,
  mdiEmailOutline,
  mdiFingerprint,
  mdiLockOutline,
  mdiShieldLockOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useId, useLayoutEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { PasskeyModal } from '../components/PasskeyModal'
import { PasswordChangeModal } from '../components/PasswordChangeModal'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { FormActions } from '@Shared/ui/FormActions'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { IMAGE_MIME_TYPES } from '@Shared/utils/imageTypes'
import { showErrorMsg, tryGetErrorMsg } from '@Shared/api/clientErrors'
import { useExitSnapshot } from '@Shared/hooks/useExitSnapshot'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { useUser } from '@App/session/useUser'
import { sessionAccess } from '@App/session/access'
import api, { ProfileUpdateModel, ProfileUserInfoModel } from '@Api'
import misc from '@Shared/styles/Misc.module.css'
import classes from './Profile.module.css'

const Profile: FC = () => {
  const { user, error, mutate } = useUser()
  const { t } = useTranslation()
  usePageTitle(t('account.title.profile'))

  return (
    <WorkspacePage title={t('account.title.profile')}>
      <Box className={classes.profile}>
        {error?.status === 401 || error?.status === 403 ? (
          <Button component={Link} to="/account/login?from=/account/profile">
            {t('account.button.login')}
          </Button>
        ) : user ? (
          <ProfileEditor key={user.userId} user={user} mutate={mutate} />
        ) : error ? (
          <RetryNotice retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
            {tryGetErrorMsg(error, t)}
          </RetryNotice>
        ) : (
          <PendingRegion minHeight={36}><Loader mx="auto" /></PendingRegion>
        )}
      </Box>
    </WorkspacePage>
  )
}

function ProfileEditor({ user, mutate }: { user: ProfileUserInfoModel; mutate: ReturnType<typeof useUser>['mutate'] }) {
  const { localAccount } = sessionAccess(user)
  const identityLocked = !localAccount || !!user.isBuiltInAdministrator
  // Keep only edits locally so session and avatar refreshes cannot replace unsaved fields.
  const [draft, setDraft] = useState<ProfileUpdateModel>({})
  const [savingProfile, setSavingProfile] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [savingEmail, setSavingEmail] = useState(false)
  const [dropzoneOpened, setDropzoneOpened] = useState(false)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const { display: previewFile, onExitTransitionEnd } = useExitSnapshot(dropzoneOpened, avatarFile)
  const upload = useRef<File | null>(null)
  const uploadId = useId()
  useLayoutEffect(() => () => { notifications.hide(uploadId) }, [uploadId])

  const [mailEditOpened, setMailEditOpened] = useState(false)
  const [pwdChangeOpened, setPwdChangeOpened] = useState(false)
  const [passkeysOpened, setPasskeysOpened] = useState(false)
  const [email, setEmail] = useState('')
  const { t } = useTranslation()

  const profile = { ...user, ...draft }
  // The update returns no body. Patch the latest cache only if this is still the same account.
  const patchUser = (changes: ProfileUpdateModel | { email: string } | { avatar: string }) =>
    mutate((current) => (current && current.userId === user.userId ? { ...current, ...changes } : current), false)

  const closeAvatar = () => {
    if (upload.current) return
    setDropzoneOpened(false)
    setAvatarFile(null)
  }

  const onChangeAvatar = async () => {
    if (!dropzoneOpened || !avatarFile || upload.current || identityLocked) return

    upload.current = avatarFile
    setUploadingAvatar(true)
    showNotification({
      id: uploadId,
      color: 'orange',
      message: t('common.avatar.uploading'),
      loading: true,
      autoClose: false,
    })

    try {
      const { data: avatar } = await api.account.accountAvatar({ file: avatarFile })
      if (typeof avatar === 'string' && avatar) await patchUser({ avatar })
      updateNotification({
        id: uploadId,
        color: 'teal',
        message: t('common.avatar.uploaded'),
        icon: <Icon path={mdiCheck} size={1} />,
        autoClose: true,
        loading: false,
      })
      void mutate().catch(() => {})
      setDropzoneOpened(false)
      setAvatarFile(null)
    } catch (err) {
      updateNotification({
        id: uploadId,
        color: 'red',
        title: t('common.avatar.upload_failed'),
        message: tryGetErrorMsg(err, t),
        icon: <Icon path={mdiClose} size={1} />,
        autoClose: true,
        loading: false,
      })
    } finally {
      upload.current = null
      setUploadingAvatar(false)
    }
  }

  const onChangeProfile = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!localAccount || savingProfile) return
    const { userName, realName, phone, bio } = profile
    const update: ProfileUpdateModel = identityLocked ? { phone, bio } : { userName, realName, phone, bio }
    setSavingProfile(true)
    try {
      await api.account.accountUpdate(update)
      await patchUser(update)
      setDraft({})
      showNotification({
        color: 'teal',
        message: t('account.notification.profile.profile_updated'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setSavingProfile(false)
    }
  }

  const onChangeEmail = async () => {
    if (!localAccount || !email || savingEmail) return

    setSavingEmail(true)
    try {
      const res = await api.account.accountChangeEmail({ newMail: email })
      if (res.data.data) {
        showNotification({
          color: 'teal',
          title: t('common.email.sent.title'),
          message: t('common.email.sent.message'),
          icon: <Icon path={mdiCheck} size={1} />,
        })
      } else {
        await patchUser({ email })
      }
      setEmail('')
      setMailEditOpened(false)
    } catch (e) {
      showErrorMsg(e, t)
    } finally {
      setSavingEmail(false)
    }
  }

  return (
    <>
      <div className={classes.settings}>
        <form onSubmit={onChangeProfile} aria-busy={savingProfile}>
          <Stack inert={savingProfile || undefined}>
            {/* Mantine UI UserInfoIcons: keep the identity editable and the avatar keyboard accessible. */}
            <Group wrap="nowrap">
              <Indicator
                display="flex"
                position="bottom-end"
                offset={5}
                size={28}
                zIndex={1}
                color="var(--app-nav-active-bg)"
                disabled={identityLocked || uploadingAvatar}
                classNames={{ indicator: classes.camera }}
                label={<Icon path={mdiCameraOutline} size={0.65} aria-hidden />}
              >
                <Avatar
                  component="button"
                  type="button"
                  aria-label={t('common.avatar.save')}
                  disabled={identityLocked || uploadingAvatar}
                  alt=""
                  radius="md"
                  size={94}
                  src={user.avatar}
                  className={classes.avatar}
                  onClick={() => setDropzoneOpened(true)}
                >
                  {user.userName?.slice(0, 1) ?? 'U'}
                </Avatar>
              </Indicator>
              <TextInput
                label={t('account.label.username')}
                flex={1}
                miw={0}
                styles={{
                  // Balance the label above the field so the input itself shares the avatar's center.
                  root: { display: 'grid', gridTemplate: '1fr auto 1fr / minmax(0, 1fr)' },
                  label: { alignSelf: 'end' },
                }}
                value={(identityLocked ? user.userName : profile.userName) ?? ''}
                disabled={identityLocked}
                onChange={(event) => setDraft({ ...draft, userName: event.currentTarget.value })}
              />
            </Group>
            <SimpleGrid type="container" cols={{ base: 1, '26em': 2 }}>
              <TextInput
                label={t('account.label.phone')}
                type="tel"
                readOnly={!localAccount}
                value={profile.phone ?? ''}
                onChange={(event) => setDraft({ ...draft, phone: event.currentTarget.value })}
              />
              <TextInput
                label={t('account.label.real_name')}
                value={(identityLocked ? user.realName : profile.realName) ?? ''}
                disabled={identityLocked}
                onChange={(event) => setDraft({ ...draft, realName: event.currentTarget.value })}
              />
            </SimpleGrid>
            <Textarea
              label={t('account.label.bio')}
              readOnly={!localAccount}
              value={profile.bio ?? ''}
              placeholder={t('account.placeholder.bio')}
              autosize
              minRows={2}
              maxRows={4}
              onChange={(event) => setDraft({ ...draft, bio: event.currentTarget.value })}
            />
          </Stack>
          {localAccount ? (
            <Group justify="flex-end" mt="md">
              <Button type="submit" h="var(--app-toolbar-field-size)" loading={savingProfile}>
                {t('account.button.save_profile')}
              </Button>
            </Group>
          ) : <Text size="sm" c="dimmed" mt="md">{t('account.atrust.profile_read_only')}</Text>}
        </form>
        {localAccount && <Stack component="section">
          <Group gap="xs" wrap="nowrap">
            <Icon path={mdiShieldLockOutline} size={0.95} color="var(--mantine-color-anchor)" aria-hidden />
            <Title order={2} fz="var(--app-section-title-size)">{t('account.title.security')}</Title>
          </Group>
          <Paper bg="var(--app-page-field)" p="md" radius="md">
            <Group justify="space-between" gap="sm">
              <Stack gap={3} flex="1 1 10rem" miw={0}>
                <Group wrap="nowrap" gap={6}>
                  <Icon path={mdiEmailOutline} size={0.75} aria-hidden />
                  <Text size="sm" fw={600}>{t('account.label.email')}</Text>
                </Group>
                <Text size="sm" ff="monospace">{user.email || '—'}</Text>
              </Stack>
              <Button type="button" variant="light" onClick={() => setMailEditOpened(true)}>
                {t('account.button.update_email')}
              </Button>
            </Group>
          </Paper>
          <Group gap="sm">
            <Button
              type="button"
              variant="default"
              leftSection={<Icon path={mdiLockOutline} size={0.75} aria-hidden />}
              onClick={() => setPwdChangeOpened(true)}
            >
              {t('account.button.change_password')}
            </Button>
            <Button
              type="button"
              variant="default"
              leftSection={<Icon path={mdiFingerprint} size={0.8} aria-hidden />}
              onClick={() => setPasskeysOpened(true)}
            >
              {t('account.passkey.title')}
            </Button>
          </Group>
        </Stack>}
      </div>

      {localAccount && (
        <PasswordChangeModal
          opened={pwdChangeOpened}
          onClose={() => setPwdChangeOpened(false)}
          title={t('account.button.change_password')}
        />
      )}
      {localAccount && <PasskeyModal opened={passkeysOpened} onClose={() => setPasskeysOpened(false)} userId={user.userId} />}

      {localAccount && <DraggableModal
        opened={mailEditOpened}
        onClose={() => !savingEmail && setMailEditOpened(false)}
        title={t('account.button.update_email')}
      >
        <Stack>
          <Text>
            <Trans i18nKey="account.content.profile.update_email_note"></Trans>
          </Text>
          <TextInput
            required
            label={t('account.label.email_new')}
            type="email"
            w="100%"
            placeholder={user.email ?? 'user@example.invalid'}
            readOnly={savingEmail}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <FormActions
            saving={savingEmail}
            cancelDisabled={savingEmail}
            onCancel={() => {
              setEmail('')
              setMailEditOpened(false)
            }}
            cancelLabel={t('common.modal.cancel')}
            submitLabel={t('common.modal.confirm')}
            submitColor="orange"
            onSubmitClick={onChangeEmail}
          />
        </Stack>
      </DraggableModal>}

      {!identityLocked && <DraggableModal
        appearance="compact"
        opened={dropzoneOpened}
        onClose={closeAvatar}
        onExitTransitionEnd={onExitTransitionEnd}
        busy={uploadingAvatar}
        withCloseButton={false}
        title={t('common.avatar.save')}
      >
        <Dropzone
          disabled={uploadingAvatar || !dropzoneOpened}
          onDrop={(files) => {
            if (!upload.current && dropzoneOpened) setAvatarFile(files[0])
          }}
          onReject={() => {
            showNotification({
              color: 'red',
              title: t('common.error.file_invalid.title'),
              message: t('common.error.file_invalid.message'),
              icon: <Icon path={mdiClose} size={1} />,
            })
          }}
          m="0 auto 20px auto"
          miw={220}
          mih={220}
          maxSize={3 * 1024 * 1024}
          accept={IMAGE_MIME_TYPES}
        >
          <Group justify="center" gap="xl" mih={240} className={misc.noPointerEvents}>
            {previewFile ? (
              <AvatarPreview file={previewFile} />
            ) : (
              <Box>
                <Text size="xl" inline>
                  {t('common.content.drop_zone.content', {
                    type: t('common.content.drop_zone.type.avatar'),
                  })}
                </Text>
                <Text size="sm" c="dimmed" inline mt={7}>
                  {t('common.content.drop_zone.limit')}
                </Text>
              </Box>
            )}
          </Group>
        </Dropzone>
        <Button fullWidth loading={uploadingAvatar} onClick={onChangeAvatar}>
          {t('common.avatar.save')}
        </Button>
      </DraggableModal>}
    </>
  )
}

function AvatarPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    const element = image.current
    if (!element) return
    const url = URL.createObjectURL(file)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <Image ref={image} fit="contain" alt="avatar" />
}

export default Profile
