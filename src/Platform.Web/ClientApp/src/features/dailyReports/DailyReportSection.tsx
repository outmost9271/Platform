import { Alert, Button, Group, Stack, Text, Textarea, Title } from '@mantine/core'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { usePermission } from '@App/session/useUser'
import { getApiErrorMessage, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { WorkspaceGuardProvider } from '@Shared/layout/WorkspaceGuard'
import { Empty } from '@Shared/ui/Empty'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { maxLength, reportLocation, selectedReport, type ReportText, type Selection } from './report'
import { ReportFollowUps } from './ReportFollowUps'
import { ReportToolbar } from './ReportToolbar'
import { useDailyReport } from './useDailyReport'
import classes from './DailyReport.module.css'

function ReportContent({ state }: { state: ReturnType<typeof useDailyReport> }) {
  const text = useBilingualText()
  const { input, draft, editing, saving, failure, blocked, save, reload, change, validate, reading } = state
  const fields = [
    { key: 'otherWork', label: text('其他工作', 'Other work'), placeholder: text('补充跟进记录以外的工作', 'Work not covered by the follow-ups') },
    { key: 'review', label: text('当日复盘', 'Daily review'), placeholder: text('回顾昨日目标，说明完成情况和未完成的原因', 'Review progress on yesterday’s goals and any obstacles') },
    { key: 'tomorrow', label: text('明日目标', 'Tomorrow’s goals'), placeholder: text('明天要完成什么？', 'What do you plan to accomplish tomorrow?') },
  ] as const
  if (!draft && !editing) return <Stack gap="xl">
    {fields.map(({ key, label }) => <section key={key}>
      <Title order={2} className={classes.label}>{label}</Title>
      <Text className={classes.prose}>{input[key] || '—'}</Text>
    </section>)}
  </Stack>

  function error(key: keyof ReportText) {
    if (validate && key !== 'otherWork' && !input[key].trim()) return text('请填写此项', 'Required')
  }
  return <form className={classes.editor} id="daily-report-form" noValidate onSubmit={(event) => {
    event.preventDefault()
    const key = !input.review.trim() ? 'review' : !input.tomorrow.trim() ? 'tomorrow' : undefined
    if (key) event.currentTarget.querySelector<HTMLTextAreaElement>(`textarea[name=${key}]`)?.focus()
    void save(true)
  }}>
    <Stack gap="lg">
      {!!failure && <Alert color="red">
        <Group justify="space-between" gap="xs">
          <Text size="sm">{getApiErrorMessage(failure, text('未能确认保存结果，请核对后再试。', 'Could not confirm the save. Check before retrying.'))}</Text>
          {blocked ? <Button variant="default" size="xs" onClick={reload}>{text('重新加载', 'Reload')}</Button>
            : draft && <Button variant="default" size="xs" onClick={() => void save(false)}>{text('重试保存草稿', 'Retry draft')}</Button>}
        </Group>
      </Alert>}
      {fields.map(({ key, label, placeholder }) => <Textarea key={key} name={key}
        label={key === 'otherWork' ? text('其他工作（选填）', 'Other work (optional)') : label}
        classNames={{ label: classes.label }} placeholder={placeholder} value={input[key]}
        onChange={(event) => change(key, event.currentTarget.value)} error={error(key)}
        required={key !== 'otherWork'} readOnly={reading || saving === 'submit' || blocked}
        maxLength={maxLength} autosize minRows={key === 'otherWork' ? 4 : 6} maxRows={12} />)}
    </Stack>
  </form>
}

function DailyWorkspace({ owner, selection, projects, select }: {
  owner: string; selection: Selection; projects: boolean; select: (next: Selection) => void
}) {
  const text = useBilingualText()
  const state = useDailyReport(selection, owner)
  const { view, readError, reload, reading } = state
  if (readError) return <Stack align="start">
    <ReadError error={readError} retry={reload} loading={reading} />
    {selection.userId !== owner && <Button variant="default" onClick={() => select({ ...selection, userId: owner })}>
      {text('返回我的日报', 'Back to my reports')}
    </Button>}
  </Stack>
  if (!view) return <WorkspacePending />
  return <>
    <ReportToolbar view={view} state={state} select={select} />
    {!view.report && view.userId !== owner ? <Empty appearance="panel" title={text('当天暂无已提交的日报', 'No submitted report for this day')}
      description={text('可在日历中选择带对勾的日期。', 'Choose a date marked with a check in the calendar.')} /> :
      <div className={classes.columns}>
        <ReportFollowUps items={view.followUps} projects={projects} />
        <ReportContent state={state} />
      </div>}
  </>
}

export function DailyReportSection() {
  const { user, status, error, mutate, allows } = usePermission()
  const text = useBilingualText()
  const [params, setParams] = useSearchParams()
  // A profile refresh after midnight must not replace the work in progress with a new day.
  const [openedOn] = useState(getBusinessToday)
  if (status === 'pending') return <WorkspacePending />
  if (status === 'anonymous' || isResourceUnavailable(error)) return <Alert>
    {text('请登录后查看日报。', 'Sign in to view daily reports.')} <Link to="/account/login">{text('登录', 'Sign in')}</Link>
  </Alert>
  if (!user?.userId || status !== 'authenticated') return <ReadError error={error} retry={() => void mutate()} />
  const owner = user.userId
  const selection = selectedReport(params, params.has('date') ? getBusinessToday() : openedOn, owner)
  return <WorkspaceGuardProvider>
    <DailyWorkspace key={`${owner}:${selection.userId}:${selection.date}:${allows('channels.access')}`}
      owner={owner} selection={selection} projects={allows('projects.access')}
      select={(next) => setParams(reportLocation(params, next, owner))} />
  </WorkspaceGuardProvider>
}
