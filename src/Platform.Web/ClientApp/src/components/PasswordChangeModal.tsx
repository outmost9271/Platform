import { ModalProps, PasswordInput, Stack } from '@mantine/core'
import { useInputState } from '@mantine/hooks'
import { showNotification } from '@mantine/notifications'
import { mdiCheck, mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePasswordConfig } from '@Components/AccountView'
import { DraggableModal } from '@Components/DraggableModal'
import { StrengthPasswordInput } from '@Components/StrengthPasswordInput'
import { FormActions } from '@Components/ui/FormActions'
import { encryptApiData } from '@Utils/Crypto'
import { showErrorMsg } from '@Utils/Shared'
import { useLogOut } from '@App/session/useUser'
import api from '@Api'

export const PasswordChangeModal: FC<ModalProps> = (props) => {
  const [oldPwd, setOldPwd] = useInputState('')
  const [pwd, setPwd] = useInputState('')
  const [retypedPwd, setRetypedPwd] = useInputState('')

  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const logout = useLogOut()
  const { t } = useTranslation()
  const { config, loading, notice } = usePasswordConfig()

  const clearPasswords = () => {
    setOldPwd('')
    setPwd('')
    setRetypedPwd('')
  }
  const close = () => {
    if (pending.current) return
    clearPasswords()
    props.onClose()
  }

  const onChangePwd = async () => {
    if (!props.opened || !config || pending.current) return
    if (!pwd || !retypedPwd) {
      showNotification({
        color: 'red',
        title: t('account.password.empty'),
        message: t('common.error.check_input'),
        icon: <Icon path={mdiClose} size={1} />,
      })
      return
    }
    if (pwd !== retypedPwd) {
      showNotification({
        color: 'red',
        title: t('account.password.not_match'),
        message: t('common.error.check_input'),
        icon: <Icon path={mdiClose} size={1} />,
      })
      return
    }

    pending.current = true
    setSaving(true)
    try {
      await api.account.accountChangePassword({
        old: await encryptApiData(t, oldPwd, config.apiPublicKey),
        new: await encryptApiData(t, pwd, config.apiPublicKey),
      })
    } catch (e) {
      pending.current = false
      setSaving(false)
      showErrorMsg(e, t)
      return
    }

    clearPasswords()
    showNotification({
      color: 'teal',
      message: t('account.notification.profile.password_updated'),
      icon: <Icon path={mdiCheck} size={1} />,
    })
    await logout({ notify: false })
  }

  return (
    <DraggableModal
      {...props}
      busy={saving}
      onClose={close}
      closeButtonProps={{ ...props.closeButtonProps, disabled: saving }}
    >
      <Stack>
        <PasswordInput
          required
          label={t('account.label.password_old')}
          placeholder="P4ssW@rd"
          w="100%"
          value={oldPwd}
          onChange={setOldPwd}
        />
        <StrengthPasswordInput value={pwd} onChange={setPwd} />
        <PasswordInput
          required
          label={t('account.label.password_retype')}
          placeholder="P4ssW@rd"
          w="100%"
          value={retypedPwd}
          onChange={setRetypedPwd}
        />

        {notice}
        <FormActions
          saving={saving || loading}
          submitDisabled={!config || saving}
          cancelDisabled={saving}
          onCancel={close}
          cancelLabel={t('common.modal.cancel')}
          submitLabel={t('common.modal.confirm_update')}
          submitColor="orange"
          onSubmitClick={onChangePwd}
        />
      </Stack>
    </DraggableModal>
  )
}
