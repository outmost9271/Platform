import { Button, Group, type GroupProps } from '@mantine/core'
import type { ReactNode } from 'react'

/** Layout only. The form owns validation, submission, cancellation and busy locking. */
export function FormActions({
  onCancel,
  cancelLabel,
  submitLabel,
  saving,
  submitDisabled,
  ...groupProps
}: Omit<GroupProps, 'children'> & {
  onCancel: () => void
  cancelLabel: ReactNode
  submitLabel: ReactNode
  saving?: boolean
  submitDisabled?: boolean
}) {
  return (
    <Group justify="flex-end" {...groupProps}>
      <Button type="button" variant="default" onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button type="submit" loading={saving} disabled={submitDisabled}>
        {submitLabel}
      </Button>
    </Group>
  )
}
