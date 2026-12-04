import { mdiClipboardCheckOutline, mdiFolderOutline, mdiMessageTextOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Styles/DailyReports.module.css'
import type { DailyReportEntry } from './dailyReportExamples'

const sourceIcons = {
  service_ticket: mdiClipboardCheckOutline,
  implementation_ticket: mdiFolderOutline,
  customer_follow_up: mdiMessageTextOutline,
}

export function ReportFollowUps({
  items,
  listRef,
}: {
  items: readonly DailyReportEntry['followUps'][number][]
  listRef?: Ref<HTMLUListElement>
}) {
  const { t } = useTranslation()

  if (!items.length) return <p className={classes.muted}>{t('reports.no_follow_ups')}</p>

  return (
    <ul ref={listRef} className={classes.sources}>
      {items.map(({ id, source, title, content }) => (
        <li key={`${source}-${id}`} className={classes.source}>
          <div className={classes.sourceMeta}>
            <Icon path={sourceIcons[source]} size={0.72} aria-hidden="true" />
            <span>{t(`reports.source.${source}`)}</span>
            <span className={classes.reference}>{id}</span>
          </div>
          <h4>{title}</h4>
          <p className={classes.text}>{content}</p>
        </li>
      ))}
    </ul>
  )
}
