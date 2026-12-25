import { Alert, Button, Group, Loader, Stack, Text, Textarea } from '@mantine/core'
import {
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiHistory,
  mdiRefresh,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { type FormEvent, useRef, useState } from 'react'
import { Link } from 'react-router'
import useSWR from 'swr'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { FormActions } from '@Shared/ui/FormActions'
import { formatDateTime } from '@Shared/utils/businessDate'
import {
  type DailyReportFollowUp,
  dailyReportQueryUrl,
  loadDailyReport,
} from '../api/dailyReportsApi'
import type { AutoSaveStatus } from '../hooks/useDailyReportEditor'
import {
  type DraftFieldErrors,
  type DraftFields,
  MAX_REPORT_TEXT_LENGTH,
} from '../model/dailyReportModel'
import { FollowUpReferences } from './FollowUpReferences'
import classes from '../DailyReports.module.css'

interface ReportEditorProps {
  mode: 'draft' | 'edit'
  reloading: boolean
  selfId: string
  followUps: DailyReportFollowUp[]
  previousSubmittedDate: string | null
  draft: DraftFields
  dirty: boolean
  lastSavedAt: string | null
  autoSaveStatus: AutoSaveStatus
  submitting: boolean
  saveError: string | null
  authExpired: boolean
  conflict: string | null
  fieldErrors: DraftFieldErrors
  onChangeField: (field: keyof DraftFields, value: string) => void
  onRetryDraftSave: () => void
  onReloadLatest: () => void
  onCancelEdit: () => void
  onSubmit: () => Promise<{ ok: boolean; firstErrorField?: keyof DraftFields }>
}

export function ReportEditor({
  mode,
  reloading,
  selfId,
  followUps,
  previousSubmittedDate,
  draft,
  dirty,
  lastSavedAt,
  autoSaveStatus,
  submitting,
  saveError,
  authExpired,
  conflict,
  fieldErrors,
  onChangeField,
  onRetryDraftSave,
  onReloadLatest,
  onCancelEdit,
  onSubmit,
}: ReportEditorProps) {
  const text = useBilingualText()
  const isRevision = mode === 'edit'
  const [showPreviousGoals, setShowPreviousGoals] = useState(false)

  const otherWorkRef = useRef<HTMLTextAreaElement>(null)
  const reviewRef = useRef<HTMLTextAreaElement>(null)
  const tomorrowRef = useRef<HTMLTextAreaElement>(null)

  // Load previous submitted report's "tomorrow" goals on demand to aid writing today's review.
  const prevUrl =
    showPreviousGoals && previousSubmittedDate
      ? dailyReportQueryUrl({ date: previousSubmittedDate })
      : null
  const prevKey = prevUrl ? `${prevUrl}#${selfId}` : null
  const previousQuery = useSWR(prevKey, prevUrl ? () => loadDailyReport(prevUrl) : null, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const result = await onSubmit()
    if (!result.ok && result.firstErrorField) {
      const target =
        result.firstErrorField === 'otherWork'
          ? otherWorkRef.current
          : result.firstErrorField === 'review'
            ? reviewRef.current
            : tomorrowRef.current
      target?.focus()
    }
  }

  const renderCharCount = (value: string) => (
    <span className={cx(classes.charCount, value.length > MAX_REPORT_TEXT_LENGTH && classes.charCountOver)}>
      {value.length} / {MAX_REPORT_TEXT_LENGTH}
    </span>
  )

  const renderAutoSaveStatus = () => {
    if (isRevision) {
      return (
        <span className={classes.autosaveStatus} role="status">
          {text(
            '编辑已提交日报不会自动发布，点击「保存修改」生效并更新跟进快照。',
            'Changes to a submitted report are not auto-published. Save to apply and refresh the follow-up snapshot.',
          )}
        </span>
      )
    }
    if (autoSaveStatus === 'saving') {
      return (
        <span className={classes.autosaveStatus} role="status">
          <Loader size={12} />
          {text('正在保存草稿…', 'Saving draft…')}
        </span>
      )
    }
    if (autoSaveStatus === 'pending') {
      return (
        <span className={classes.autosaveStatus} role="status">
          {text('有未保存修改，稍后自动保存草稿…', 'Unsaved changes · auto-saving shortly…')}
        </span>
      )
    }
    if (autoSaveStatus === 'saved' || (lastSavedAt && !dirty && !conflict && !saveError)) {
      return (
        <span className={classes.autosaveStatus} role="status">
          <Icon path={mdiCheckCircleOutline} size={0.75} aria-hidden />
          {lastSavedAt
            ? text(`私人草稿已保存 · ${formatDateTime(lastSavedAt)}`, `Draft saved · ${formatDateTime(lastSavedAt)}`)
            : text('私人草稿已保存', 'Draft saved')}
        </span>
      )
    }
    return (
      <span className={classes.autosaveStatus} role="status">
        {text('输入暂停约 1 秒后自动保存私人草稿', 'Private draft auto-saves ~1s after you pause typing')}
      </span>
    )
  }

  return (
    <form aria-label={text('填写日报', 'Write daily report')} onSubmit={(event) => void handleSubmit(event)}
      inert={reloading} aria-busy={submitting || reloading || undefined} noValidate>
      <Stack gap="xl" miw={0}>
        {conflict && (
          <Alert
            color="orange"
            role="alert"
            icon={<Icon path={mdiAlertOutline} size={0.9} aria-hidden />}
            title={text('日报版本已变化', 'Report changed on server')}
          >
            <Stack gap="xs">
              <Text size="sm">{conflict}</Text>
              <Text size="xs" c="dimmed">
                {text(
                  '您当前输入的内容仍保留在下方，建议先复制重要文字，再刷新载入最新日报。',
                  'Your current input is still preserved below. Copy any text you need before reloading the latest report.',
                )}
              </Text>
              <Group gap="xs">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  leftSection={<Icon path={mdiRefresh} size={0.75} aria-hidden />}
                  onClick={onReloadLatest}
                >
                  {text('加载最新日报', 'Load latest report')}
                </Button>
              </Group>
            </Stack>
          </Alert>
        )}

        {saveError && !conflict && (
          <Alert
            color="red"
            role="alert"
            icon={<Icon path={mdiAlertCircleOutline} size={0.9} aria-hidden />}
          >
            <Group justify="space-between" gap="sm" wrap="wrap">
              <Text size="sm">{saveError}</Text>
              {authExpired ? (
                <Button component={Link} to="/account/login" size="xs" variant="default">
                  {text('重新登录', 'Sign in again')}
                </Button>
              ) : (
                !isRevision && autoSaveStatus === 'error' && (
                  <Button type="button" size="xs" variant="default" onClick={onRetryDraftSave}>
                    {text('重试保存草稿', 'Retry saving draft')}
                  </Button>
                )
              )}
            </Group>
          </Alert>
        )}

        <Stack gap="lg" miw={0} component="section" aria-label={text('今日结果', "Today's results")}>
          <div className={classes.sectionHeading}>
            <h3 className={classes.sectionTitle} style={{ margin: 0 }}>
              {text('今日结果', "Today's results")}
            </h3>
          </div>

          <FollowUpReferences
            items={followUps}
            live
            isEditingRevision={isRevision}
            collapsible
          />

          <div>
            <div className={classes.fieldHeader}>
              <Group gap={6}>
                <label htmlFor="daily-report-other-work" className={classes.subTitle}>
                  {text('其他工作', 'Other work')}
                </label>
                <Text span size="xs" c="dimmed">
                  {text('选填', 'Optional')}
                </Text>
              </Group>
              {renderCharCount(draft.otherWork)}
            </div>
            <Textarea
              id="daily-report-other-work"
              ref={otherWorkRef}
              variant="filled"
              autosize
              minRows={3}
              maxRows={12}
              readOnly={submitting}
              value={draft.otherWork}
              onChange={(event) => onChangeField('otherWork', event.currentTarget.value)}
              error={fieldErrors.otherWork}
              placeholder={text(
                '补充当日未记录在跟进中的重要工作、内部协作或推进事项…',
                'Record other work, internal coordination, or progress not captured in follow-ups…',
              )}
            />
          </div>

          <div>
            <div className={classes.fieldHeader}>
              <Group gap="xs" wrap="wrap">
                <label htmlFor="daily-report-review" className={classes.subTitle}>
                  {text('当日复盘', 'Daily review')}
                  <Text span c="red" ms={4} aria-hidden>
                    *
                  </Text>
                </label>
                {previousSubmittedDate && (
                  <Button
                    type="button"
                    variant="subtle"
                    size="compact-xs"
                    leftSection={<Icon path={mdiHistory} size={0.72} aria-hidden />}
                    onClick={() => setShowPreviousGoals((open) => !open)}
                  >
                    {showPreviousGoals
                      ? text('收起上一篇明日目标', 'Hide previous goals')
                      : text(
                          `参考上一篇明日目标（${previousSubmittedDate}）`,
                          `View previous goals (${previousSubmittedDate})`,
                        )}
                  </Button>
                )}
              </Group>
              {renderCharCount(draft.review)}
            </div>

            {previousSubmittedDate && showPreviousGoals && (
              <div className={classes.referenceBox} style={{ marginBottom: 8 }}>
                <Text size="xs" fw={600} c="dimmed">
                  {text(
                    `${previousSubmittedDate} 日报中的「明日目标」`,
                    `Tomorrow’s goals from ${previousSubmittedDate}`,
                  )}
                </Text>
                {previousQuery.isLoading ? (
                  <Text size="xs" c="dimmed">
                    {text('正在读取…', 'Loading…')}
                  </Text>
                ) : previousQuery.error ? (
                  <Text size="xs" c="red">
                    {text('暂时无法读取上一篇日报。', 'Unable to load the previous report.')}
                  </Text>
                ) : (
                  <p className={classes.prose} style={{ fontSize: '0.875rem' }}>
                    {previousQuery.data?.report?.tomorrow || text('无内容', 'Empty')}
                  </p>
                )}
              </div>
            )}

            <Textarea
              id="daily-report-review"
              ref={reviewRef}
              required
              variant="filled"
              autosize
              minRows={4}
              maxRows={14}
              readOnly={submitting}
              description={text(
                '对照昨日目标总结今日完成情况、偏差原因与收获。',
                'Review how today progressed against yesterday’s goals.',
              )}
              value={draft.review}
              onChange={(event) => onChangeField('review', event.currentTarget.value)}
              error={fieldErrors.review}
              placeholder={text(
                '写下今日相对昨日目标的完成情况、关键进展或需要改进的地方…',
                'Summarize what was accomplished against yesterday’s goals and any blockers or takeaways…',
              )}
            />
          </div>
        </Stack>

        <Stack gap="sm" miw={0} component="section" aria-label={text('明日目标', "Tomorrow's goals")}>
          <div className={classes.sectionHeading}>
            <h3 className={classes.sectionTitle} style={{ margin: 0 }}>
              {text('明日目标', "Tomorrow's goals")}
            </h3>
          </div>

          <div>
            <div className={classes.fieldHeader}>
              <label htmlFor="daily-report-tomorrow" className={classes.subTitle}>
                {text('明日计划与目标', 'Goals for tomorrow')}
                <Text span c="red" ms={4} aria-hidden>
                  *
                </Text>
              </label>
              {renderCharCount(draft.tomorrow)}
            </div>
            <Textarea
              id="daily-report-tomorrow"
              ref={tomorrowRef}
              required
              variant="filled"
              autosize
              minRows={4}
              maxRows={14}
              readOnly={submitting}
              description={text(
                '明确下一个工作日的核心推进事项与预期结果。',
                'Outline the key priorities and expected outcomes for tomorrow.',
              )}
              value={draft.tomorrow}
              onChange={(event) => onChangeField('tomorrow', event.currentTarget.value)}
              error={fieldErrors.tomorrow}
              placeholder={text(
                '写下明日重点推进的工作目标和计划…',
                'List your key goals and planned actions for tomorrow…',
              )}
            />
          </div>
        </Stack>

        <div className={classes.editorFooter}>
          {renderAutoSaveStatus()}
          {isRevision ? (
            <FormActions
              onCancel={onCancelEdit}
              cancelLabel={text('取消编辑', 'Cancel')}
              cancelDisabled={submitting}
              submitLabel={text('保存修改', 'Save changes')}
              saving={submitting}
              submitDisabled={Boolean(conflict)}
            />
          ) : (
            <Button
              type="submit"
              loading={submitting}
              disabled={Boolean(conflict)}
              leftSection={<Icon path={mdiCheck} size={0.82} aria-hidden />}
            >
              {text('确认提交', 'Confirm submission')}
            </Button>
          )}
        </div>
      </Stack>
    </form>
  )
}
