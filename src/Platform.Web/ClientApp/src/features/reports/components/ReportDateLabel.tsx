import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiAlertCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '../DailyReports.module.css'
import type { Reminder } from '../model/reportGuidance'

export function ReportDateLabel({ label, reminders }: { label: string; reminders: readonly Reminder[] }) {
  const { t } = useTranslation()
  const [opened, setOpened] = useState(false)
  return (
    <span className={classes.dateLabel}>
      <span>{label}</span>
      {reminders.length > 0 && (
        <Tooltip
          multiline
          w={320}
          opened={opened}
          label={reminders.map((item) => t(`reports.guidance.${item.key}`, item.values ?? {})).join(' ')}
        >
          <ActionIcon
            type="button"
            color="red"
            className={classes.dateReminder}
            size="xs"
            variant="transparent"
            aria-label={t('reports.guidance.label')}
            onMouseEnter={() => setOpened(true)}
            onMouseLeave={() => setOpened(false)}
            onFocus={() => setOpened(true)}
            onBlur={() => setOpened(false)}
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setOpened(true)
            }}
          >
            <Icon path={mdiAlertCircleOutline} size={0.7} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      )}
    </span>
  )
}
