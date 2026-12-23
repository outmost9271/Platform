import { Stack, Text, ThemeIcon, type MantineSize, type MantineSpacing } from '@mantine/core'
import { mdiInbox } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import classes from './Empty.module.css'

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
    <ThemeIcon variant="light" radius="lg" size={panel ? 48 : 64} aria-hidden="true">
      <Icon path={mdiPath} size={Math.min(iconSize ?? 1.5, panel ? 1.25 : 1.6)} />
    </ThemeIcon>
  )
  const copy = description ?? (title ? null : t('common.content.no_data'))

  return (
    <Stack align="center" gap={gap} data-empty-appearance={appearance} className={[classes.box, className].filter(Boolean).join(' ')}>
      {icon}
      <div role="status">
        {title && <Text fw={650}>{title}</Text>}
        {copy && <Text c="dimmed" size={fontSize ?? (panel ? 'sm' : undefined)} mt={title ? 3 : undefined}>{copy}</Text>}
      </div>
      {action}
    </Stack>
  )
}
