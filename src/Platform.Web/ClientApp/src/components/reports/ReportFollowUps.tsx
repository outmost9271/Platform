import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'

export function ReportFollowUps({ content, listRef }: { content?: string; listRef?: Ref<HTMLUListElement> }) {
  const { t } = useTranslation()

  return (
    <ul ref={listRef} className={classes.sources}>
      <li>
        <p className={content ? classes.text : classes.muted}>{content ?? t('reports.no_follow_ups')}</p>
      </li>
    </ul>
  )
}
