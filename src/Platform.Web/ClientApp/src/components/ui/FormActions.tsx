import { Button, Group, type GroupProps } from '@mantine/core'
import type { ReactNode } from 'react'

/** Layout only. The form owns validation, submission, cancellation and busy locking. */
export function FormActions({
  onCancel,
  cancelLabel,
  cancelDisabled,
  submitLabel,
  saving,
  submitDisabled,
  submitColor,
  ...groupProps
}: Omit<GroupProps, 'children'> & {
  onCancel: () => void
  cancelLabel: ReactNode
  cancelDisabled?: boolean
  submitLabel: ReactNode
  saving?: boolean
  submitDisabled?: boolean
  submitColor?: string
}) {
  return (
    <Group justify="flex-end" {...groupProps} data-form-actions>
      <Button type="button" variant="default" onClick={onCancel} disabled={cancelDisabled}>
        {cancelLabel}
      </Button>
      <Button type="submit" color={submitColor} loading={saving} disabled={submitDisabled}>
        {submitLabel}
      </Button>
    </Group>
  )
}
