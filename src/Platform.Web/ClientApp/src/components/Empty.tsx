import { Stack, Text, type MantineSize, type MantineSpacing } from '@mantine/core'
import { mdiInbox } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/Empty.module.css'

interface EmptyProps {
  appearance?: 'standard' | 'panel' | 'compact'
  title?: ReactNode
  description?: ReactNode
  action?: ReactNode
  fontSize?: string | MantineSize
  mdiPath?: string
  iconSize?: number
  illustration?: ReactNode
  gap?: MantineSpacing
  className?: string
}

export function Empty({ appearance = 'standard', title, description, action, fontSize,
  mdiPath = mdiInbox, iconSize, illustration, gap, className }: EmptyProps) {
  const { t } = useTranslation()
  const panel = appearance !== 'standard'
  const icon = illustration ?? (
    <Icon path={mdiPath} size={iconSize ?? (panel ? 1.15 : 4)} color={panel ? undefined : 'gray'} aria-hidden="true" />
  )
  const copy = description ?? (title ? null : t('common.content.no_data'))

  return (
    <Stack align="center" gap={gap} data-empty-appearance={appearance} className={[classes.box, className].filter(Boolean).join(' ')}>
      {panel ? <span className={classes.icon}>{icon}</span> : icon}
      <div role="status">
        {title && <Text fw={650}>{title}</Text>}
        {copy && <Text c="dimmed" size={fontSize ?? (panel ? 'sm' : undefined)} mt={title ? 3 : undefined}>{copy}</Text>}
      </div>
      {action}
    </Stack>
  )
}
