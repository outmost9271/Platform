import { Badge, Checkbox, Indicator, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { mdiCheckBold, mdiFlagOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { StageData, StageDefinition } from '../api/projectApi'
import { useStageText } from '../model/projectLabels'
import { closingStage } from '../model/workflow'
import css from './HorizontalStages.module.css'

type Props = {
  stages: StageDefinition[]
  position: number
  view: number
  closed: boolean
  saved: Record<string, StageData>
  draft: StageData
  editing: boolean
  busy: boolean
  onView: (stage: number) => void
  onCheck: (task: string, checked: boolean) => void
}

export function HorizontalStages({ stages, position, view, closed, saved, draft, editing, busy, onView, onCheck }: Props) {
  const text = useBilingualText()
  const stageText = useStageText()
  const strip = useRef<HTMLElement>(null)
  const selected = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    // Reveal the selected column in a narrow container without scrolling the form vertically.
    const area = strip.current
    const button = selected.current
    if (!area || !button) return
    const edge = area.getBoundingClientRect()
    const item = button.getBoundingClientRect()
    if (item.left < edge.left) area.scrollLeft += item.left - edge.left
    else if (item.right > edge.right) area.scrollLeft += item.right - edge.right
  }, [view])

  return <nav ref={strip} className={css.strip} aria-label={text('项目阶段', 'Project stages')}>
    {stages.map(({ number, name, tasks }, index) => {
      const current = index === position
      const done = closed || index < position
      const future = index > position
      // A rollback retains later records, but they must not look completed on the new path.
      const state = future ? undefined : current ? draft : saved[number]
      const closing = number === closingStage
      const result = closing && state?.fields.项目结果
      const locked = !current || !editing || busy || (closing && result !== 'won')
      const label = stageText(name)
      const category = number === 1 ? text('线索', 'Lead') : number <= 3 ? text('商机', 'Deal') : text('项目', 'Bid')
      return <div className={css.column} key={number} data-done={done} data-future={future}>
        <UnstyledButton type="button" ref={number === view ? selected : undefined} className={css.heading}
          aria-pressed={number === view} aria-current={current ? 'step' : undefined} disabled={future || busy} onClick={() => onView(number)}>
          <Indicator disabled={!done} position="bottom-end" offset={4} size={16} color="teal.9" zIndex={1}
            classNames={{ indicator: css.check }} label={<Icon path={mdiCheckBold} size={0.48} aria-hidden />}>
            <span className={css.node} aria-hidden>{closing ? <Icon path={mdiFlagOutline} size={0.9} /> : category}</span>
          </Indicator>
          <span className={css.caption}>
            <span>{index + 1} {label}</span>
            {done && <VisuallyHidden>{text('已完成', 'Completed')}</VisuallyHidden>}
            {current && !closed && <Badge variant="light" size="sm">{text('当前', 'Now')}</Badge>}
          </span>
        </UnstyledButton>
        <div className={css.tasks} role="group" aria-label={text(`${label}确认事项`, `${label} checklist`)}>
          {result === 'lost' || result === 'invalid' ? <span className={css.exempt}>
            {text('无需确认交付', 'No delivery checks required')}
          </span> : tasks.map(task => <Checkbox key={task} size="xs" radius="xl" labelPosition="left" label={stageText(task)}
            checked={state?.completedTasks.includes(task) ?? false} disabled={locked}
            classNames={{ root: css.task, body: css.body, inner: css.inner, labelWrapper: css.copy, label: css.label, input: css.box, icon: css.tick }}
            onChange={event => onCheck(task, event.currentTarget.checked)} />)}
        </div>
      </div>
    })}
  </nav>
}
