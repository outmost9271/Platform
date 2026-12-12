import type { Ref } from 'react'
import classes from '@Styles/DailyReports.module.css'

export function ReportFollowUps({ content, listRef }: { content: string; listRef?: Ref<HTMLUListElement> }) {
  return (
    <ul ref={listRef} className={classes.sources}>
      <li>
        <p className={classes.text}>{content}</p>
      </li>
    </ul>
  )
}
