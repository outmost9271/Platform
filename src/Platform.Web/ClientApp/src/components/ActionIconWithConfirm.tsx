import { ActionIcon, MantineColor, MantineSpacing, Text, Tooltip } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { Icon } from '@mdi/react'
import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/ActionIcons.module.css'

export interface ActionIconWithConfirmProps {
  iconPath: string
  color?: MantineColor
  size?: MantineSpacing
  title: string
  message: string
  disabled?: boolean
  onClick: () => Promise<void>
}

export const ActionIconWithConfirm: FC<ActionIconWithConfirmProps> = ({
  iconPath,
  color,
  size,
  title,
  message,
  disabled,
  onClick,
}) => {
  const { t } = useTranslation()
  const modals = useModals()

  return (
    <Tooltip label={title}>
      <ActionIcon
        aria-label={title}
        color={color}
        className={color === 'red' ? classes.danger : undefined}
        disabled={disabled}
        size={size}
        onClick={() =>
          modals.openConfirmModal({
            title,
            children: <Text size="sm">{message}</Text>,
            labels: { cancel: t('common.modal.cancel'), confirm: t('common.modal.confirm') },
            confirmProps: { color },
            onConfirm: onClick,
          })
        }
      >
        <Icon path={iconPath} size={0.85} />
      </ActionIcon>
    </Tooltip>
  )
}
