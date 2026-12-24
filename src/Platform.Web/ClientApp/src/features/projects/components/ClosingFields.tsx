import { Group, Radio, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { getBusinessToday, toBusinessDate } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import { useProjectResults } from '../model/projectLabels'
import { changeOutcome, validSignedAmount, type StageDraft } from '../model/workflow'
import css from './Journey.module.css'

export function ClosingFields({ draft, createdAt, approvedAmount, edit }: {
  draft: StageDraft; createdAt: number; approvedAmount?: number; edit?: (patch: Partial<StageDraft>) => void
}) {
  const text = useBilingualText()
  const results = useProjectResults()
  const today = getBusinessToday()
  const { fields } = draft
  const result = fields.项目结果
  const won = result === 'won'
  const dateLabel = won ? text('实际签约日期', 'Signing date') : text('完结日期', 'Closing date')
  const amountLabel = text('实际签约金额（元）', 'Signed amount (CNY)')
  const reasonLabel = won ? text('赢单原因', 'Reason for win') : result === 'lost' ? text('输单原因', 'Reason for loss')
    : result === 'invalid' ? text('失效原因', 'Reason for invalidation') : text('结果原因', 'Reason')
  const summaryLabel = text('项目总结', 'Project summary')
  const guidance = won ? text('哪些做法促成了签约？后续交付和回款还有哪些注意事项？', 'What secured the deal? Note any delivery or payment considerations.')
    : result === 'lost' ? text('在哪个环节失去优势？下次遇到同类项目，准备怎么改进？', 'Where did we lose the advantage? What would we change next time?')
      : result === 'invalid' ? text('项目何时、因何停止？有哪些经验，后续是否需要重新跟进？', 'When and why did work stop? Note lessons and whether to follow up.')
        : text('回顾关键过程、经验和后续安排', 'Review milestones, lessons and next steps')
  if (!edit) {
    const rows = [[text('项目结果', 'Outcome'), results[result]], [dateLabel, fields.完结日期]]
    if (won) rows.push([amountLabel, fields.实际签约金额 && formatMoney(Number(fields.实际签约金额))])
    rows.push([reasonLabel, fields.结果原因], [summaryLabel, fields.项目总结])
    return <Stack gap={0}>{rows.map(([label, value]) => <section className={css.readField} key={label}>
      <Title order={3}>{label}</Title><Text className={css.prose}>{value || '—'}</Text>
    </section>)}</Stack>
  }
  function field(name: string, value: string) { edit?.({ fields: { ...fields, [name]: value } }) }
  return <Stack gap="md" className={css.editFields}>
    <Radio.Group label={text('项目结果', 'Outcome')} value={result} required
      onChange={next => edit(changeOutcome(draft, next, today, approvedAmount))}>
      <Group gap="xl" mt={4}>{['won', 'lost', 'invalid'].map(key => <Radio key={key} value={key} label={results[key]} />)}</Group>
    </Radio.Group>
    <Group grow align="start">
      <WorkDatePickerInput label={dateLabel} minDate={toBusinessDate(createdAt)} maxDate={today} required
        value={fields.完结日期 || null} onChange={value => field('完结日期', value ?? '')} />
      {won && <TextInput required label={amountLabel} inputMode="decimal" value={fields.实际签约金额}
        onChange={event => field('实际签约金额', event.currentTarget.value)} placeholder={text('请输入含税金额', 'Tax-inclusive amount')}
        error={fields.实际签约金额 && !validSignedAmount(fields.实际签约金额)
          ? text('请输入不超过一万亿元的正数，最多两位小数', 'Enter a positive amount up to 1 trillion with at most two decimals') : undefined} />}
    </Group>
    <Textarea label={reasonLabel} required autosize minRows={2} maxRows={5} maxLength={500} value={fields.结果原因}
      placeholder={text('简述决定结果的主要因素', 'Describe the key factors behind this outcome')}
      onChange={event => field('结果原因', event.currentTarget.value)} />
    <Textarea label={summaryLabel} required autosize minRows={4} maxRows={10} maxLength={4000} value={fields.项目总结}
      placeholder={guidance} onChange={event => field('项目总结', event.currentTarget.value)} />
  </Stack>
}
