import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiSwapHorizontal } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'
import type { ReportListMode } from './reportModes'

export function ReportModeSwitch({
  target,
  onToggle,
  composer = false,
  disabled = false,
}: {
  target: ReportListMode
  onToggle: () => void
  composer?: boolean
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const label = t(`reports.${composer ? 'create' : 'view'}.switch_to_${target}`)

  return (
    <Tooltip label={label} events={{ hover: true, focus: true, touch: false }}>
      <ActionIcon
        type="button"
        variant="light"
        color="gray"
        className={classes.modeSwitch}
        radius={0}
        aria-label={label}
        onClick={onToggle}
        disabled={disabled}
      >
        <Icon path={mdiSwapHorizontal} size={0.9} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  )
}
