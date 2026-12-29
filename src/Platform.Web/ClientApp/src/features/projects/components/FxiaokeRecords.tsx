import { Badge, Stack, Table, Text, Title } from '@mantine/core'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { BusinessTable, RecordDialog, TableTrigger, useRecordSelection } from '@Shared/ui/BusinessTable'
import { formatDateTime, toBusinessDate } from '@Shared/utils/businessDate'
import { formatMoney } from '@Shared/utils/currency'
import type { FxiaokeProject } from '../api/fxiaokeProjects'

const amount = (value: number | null) => value === null ? '—' : formatMoney(value)

export function FxiaokeRecords({ items }: { items: FxiaokeProject[] }) {
  const text = useBilingualText()
  const { selected, select, close } = useRecordSelection(items)
  const owner = text('负责人', 'Owner')
  const progress = text('原阶段 / 原状态', 'Source stage / status')
  const types = text('原类型 / 项目类型', 'Source type / project type')
  const opportunity = text('商机金额', 'Opportunity amount')
  const contacts = text('联系人 / 渠道', 'Contacts / channel')
  const review = text('核对结果', 'Review')
  const normal = text('正常', 'No issues')
  const pending = <Badge color="orange" tt="none">{text('待核对', 'Needs review')}</Badge>
  const names = (item: FxiaokeProject) => item.contacts.join(text('、', ', ')) || '—'

  return <>
    <div className={table.wide}>
      <BusinessTable variant="clickable" layout="fixed" tabularNums horizontalSpacing="sm" aria-label={text('纷享项目列表', 'Fxiaoke projects')}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col">{text('项目 / 客户', 'Project / customer')}</Table.Th>
          <Table.Th scope="col" w="9%">{owner}</Table.Th>
          <Table.Th scope="col" w="13%">{progress}</Table.Th>
          <Table.Th scope="col" w="15%">{types}</Table.Th>
          <Table.Th scope="col" w="13%" ta="end">{opportunity}</Table.Th>
          <Table.Th scope="col" w="15%">{contacts}</Table.Th>
          <Table.Th scope="col" w="15%">{review}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{items.map((item) => <Table.Tr key={item.id}>
          <Table.Td className={`${table.primary} ${table.full}`}>
            <TableTrigger onClick={() => select(item.id)}>{item.name || item.sourceId}</TableTrigger>
            <Text size="xs" c="dimmed" lineClamp={2}>{item.customerName || '—'}</Text>
          </Table.Td>
          <Table.Td data-label={owner}>{item.ownerName || '—'}</Table.Td>
          <Table.Td data-label={progress}><div>
            {item.stage || '—'}
            <Text size="xs" c="dimmed">{item.projectStatus || '—'}</Text>
          </div></Table.Td>
          <Table.Td data-label={types}><div>
            {item.sourceType || '—'}
            <Text size="xs" c="dimmed">{item.projectType}</Text>
          </div></Table.Td>
          <Table.Td data-label={opportunity} ta="end" fw={600}>{amount(item.opportunityAmount)}</Table.Td>
          <Table.Td data-label={contacts}><div>
            <Text size="sm" lineClamp={2}>{names(item)}</Text>
            <Text size="xs" c="dimmed" lineClamp={2}>{item.channelName || '—'}</Text>
          </div></Table.Td>
          <Table.Td data-label={review}>{item.issue ? <div>
            {pending}
            <Text size="xs" mt={4} lineClamp={2}>{item.issue}</Text>
          </div> : <Text size="sm" c="dimmed">{normal}</Text>}</Table.Td>
        </Table.Tr>)}</Table.Tbody>
      </BusinessTable>
    </div>
    {selected && <RecordDialog size="xl" onClose={close} title={<>
      {selected.name || selected.sourceId} <Badge component="span" color="gray" tt="none">{text('纷享 · 只读', 'Fxiaoke · Read only')}</Badge>
    </>} fields={[
      { label: review, value: selected.issue ? pending : normal },
      ...(selected.issue ? [{ label: text('待核对原因', 'Reason for review'), value: selected.issue }] : []),
      { label: text('原阶段', 'Source stage'), value: selected.stage || '—' },
      { label: text('原状态', 'Source status'), value: selected.projectStatus || '—' },
      { label: text('原类型', 'Source type'), value: selected.sourceType || '—' },
      { label: text('项目类型', 'Project type'), value: selected.projectType },
      { label: opportunity, value: amount(selected.opportunityAmount) },
      { label: text('预签时间', 'Expected signing date'), value: selected.expectedSigningDate ? toBusinessDate(selected.expectedSigningDate) : '—' },
      { label: owner, value: selected.ownerName || '—' },
      { label: text('客户', 'Customer'), value: selected.customerName || '—' },
      { label: text('联系人', 'Contacts'), value: names(selected) },
      { label: text('渠道', 'Channel'), value: selected.channelName || '—' },
      { label: text('纷享项目编号', 'Fxiaoke project ID'), value: selected.sourceId },
      { label: text('来源记录', 'Source record'), value: selected.active ? text('活跃', 'Active') : text('非活跃', 'Inactive') },
      { label: text('来源修改时间', 'Modified at source'), value: formatDateTime(selected.sourceModifiedAt) },
      { label: text('最近更新', 'Last updated'), value: formatDateTime(selected.updatedAt) },
    ]}>
      {selected.fields.map(({ label, value }, index) => <Stack key={`${label}-${index}`} gap={4} style={{ overflowWrap: 'anywhere' }}>
        <Title order={3} size="sm">{label}</Title>
        <Text style={{ whiteSpace: 'pre-wrap' }} lh={1.8}>{value || '—'}</Text>
      </Stack>)}
    </RecordDialog>}
  </>
}
