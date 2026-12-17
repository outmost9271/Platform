import { useInputState } from '@mantine/hooks'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

export function usePasswordConfirmation() {
  const { t } = useTranslation()
  const [password, setPassword] = useInputState('')
  const [confirmation, setConfirmation] = useInputState('')
  const [checked, setChecked] = useState(false)
  const matches = password === confirmation
  const invalid = checked && !matches
  const validateConfirmation = () => {
    setChecked(true)
    return matches
  }

  return {
    password,
    setPassword,
    validateConfirmation,
    confirmationProps: {
      required: true,
      label: t('account.label.password_retype'),
      value: confirmation,
      onChange: setConfirmation,
      onBlur: validateConfirmation,
      // Native required validation can stop submission before the form's onSubmit.
      onInvalid: validateConfirmation,
      'aria-invalid': invalid || undefined,
      error: invalid ? t('account.password.not_match') : undefined,
    },
  }
}
