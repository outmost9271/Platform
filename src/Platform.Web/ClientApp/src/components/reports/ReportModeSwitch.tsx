import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'
import type { ReportMode } from './reportModes'

export function ReportModeSwitch({
  target,
  onToggle,
  disabled,
}: {
  target: ReportMode
  onToggle: () => void
  disabled: boolean
}) {
  const { t } = useTranslation()
  return (
    <Button
      type="button"
      variant="light"
      color="gray"
      className={classes.modeSwitch}
      size="compact-sm"
      radius={0}
      onClick={onToggle}
      disabled={disabled}
    >
      {t(`reports.create.switch_to_${target}`)}
    </Button>
  )
}
