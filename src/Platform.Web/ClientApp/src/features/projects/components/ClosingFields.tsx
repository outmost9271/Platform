import { Group, Radio, Stack, Text, Title } from '@mantine/core'
import { useProjectResults, useStageFieldLabel } from '../model/projectLabels'
import css from './Journey.module.css'

export function ClosingFields({ result, completedDate, outcomes, onChange }: {
  result: string; completedDate: string | null; outcomes: string[]; onChange?: (result: string) => void
}) {
  const results = useProjectResults()
  const fieldLabel = useStageFieldLabel()
  if (!onChange) {
    const rows = [[fieldLabel('项目结果'), results[result]]]
    if (completedDate) rows.push([fieldLabel('完结日期'), completedDate])
    return <Stack gap={0}>{rows.map(([label, value]) => <section className={css.readField} key={label}>
      <Title order={3}>{label}</Title><Text className={css.prose}>{value || '—'}</Text>
    </section>)}</Stack>
  }
  return <Radio.Group className={css.editFields} label={fieldLabel('项目结果')} value={result} required onChange={onChange}>
    <Group gap="xl" mt={4}>{outcomes.map(key => <Radio key={key} value={key} label={results[key]} />)}</Group>
  </Radio.Group>
}
