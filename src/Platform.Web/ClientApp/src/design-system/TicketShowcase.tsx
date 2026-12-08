import { Alert, Group, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { Empty } from '@Components/Empty'
import { TicketDateField } from '@Components/serviceTickets/TicketDateField'
import { MutationFeedback } from '@Components/serviceTickets/TicketFeedback'
import { TicketListHeader, TicketListRow } from '@Components/serviceTickets/TicketListRow'
import { TicketStatus, TicketSummary } from '@Components/serviceTickets/TicketPresentation'
import { FollowUpTimeline } from '@Components/serviceTickets/TicketTimeline'
import type { FollowUp, ProblemLevel, Ticket } from '@Components/serviceTickets/serviceTicketsApi'
import { AppSelect } from '@Components/ui/AppSelect'
import { RecordList } from '@Components/ui/RecordList'

const levels: ProblemLevel[] = [
  { priority: 'P1', groupLabel: 'P1', value: 'p1_data_loss', label: 'P1-数据丢失或损坏（配置/日志/文件/快照/元数据）' },
  { priority: 'P2', groupLabel: 'P2', value: 'p2_function_hardware', label: 'P2-产品功能效果不达预期或关键配件硬件故障' },
]
const base: Ticket = {
  id: '00000000-0000-4000-9000-000000000001', number: '42', displayNumber: 'ST-000042', title: '终端策略同步失败，影响多个办公地点',
  description: '升级后部分终端未接收策略。\n计划逐一核对终端与管理端配置。', version: '4',
  customerId: '00000000-0000-4000-9000-000000000002', customerName: '示例客户',
  customerFullName: '名称较长的示例企业服务与信息技术有限公司',
  contact: { id: '00000000-0000-4000-9000-000000000003', name: '示例联系人', salutation: '顾工', phones: ['000-00000001', '000-00000002'] },
  type: 'fault', startDate: '2026-12-01', createdAt: '2026-12-08T02:00:00Z', creatorName: '示例录入者',
  modifiedAt: '2026-12-09T07:00:00Z', modifiedByName: '示例协作者', completedAt: null, completionDetails: null,
  faultHandling: { problemLevel: levels[0].value, productLineId: '00000000-0000-4000-9000-000000000004', productLineName: '示例终端管理产品线' },
}
const completed: Ticket = { ...base, id: '00000000-0000-4000-9000-000000000005', number: '43', displayNumber: 'ST-000043',
  title: '现场设备接入异常', completedAt: '2026-12-09T07:00:00Z', completionDetails: '已复核配置并恢复设备接入。', version: '7',
  faultHandling: { ...base.faultHandling, problemLevel: levels[1].value } }
const followUp: FollowUp = { id: '00000000-0000-4000-9000-000000000006', content: '检查终端与管理端日志。\n现场恢复连接，后续继续观察。',
  authorName: '示例录入者', createdAt: '2026-12-09T07:00:00Z', followUpDate: '2026-12-09', timeSlots: ['morning', 'afternoon'],
  handlingMethod: 'on_site', travelHours: 2, modifiedByName: null, modifiedAt: null }

export function TicketShowcase({ state }: { state: string }) {
  const [date, setDate] = useState<string | null>('2026-12-09')
  const preventLink = (event: React.MouseEvent) => event.preventDefault()
  return <MemoryRouter><Stack gap="lg">
    {state === 'list' ? <>
      <Title order={3}>列表与筛选空态</Title>
      <div><TicketListHeader /><RecordList>
        <TicketListRow item={base} levels={levels} onOpen={preventLink} />
        <TicketListRow item={completed} levels={levels} onOpen={preventLink} />
      </RecordList></div>
      <Empty description="没有符合条件的工单" />
    </> : state === 'detail' ? <>
      <Group><Title order={3}>{base.title}</Title><TicketStatus completed={false} /></Group>
      <TicketSummary ticket={base} levels={levels} />
      <Title order={4}>跟进记录（1）</Title>
      <FollowUpTimeline data={{ items: [followUp], total: 1, page: 1, pageSize: 30, ticketVersion: '4' }}
        active locked={false} focused={null} error={undefined} setPage={() => {}} refresh={() => {}} onEdit={() => {}} onDelete={() => {}} />
      <Group><Title order={4}>完结说明</Title><TicketStatus completed /></Group>
      <Text>{completed.completionDetails}</Text>
      <Title order={4}>处理历史</Title>
      <RecordList><li>2026-12-09 完结：复核配置后恢复接入</li><li>2026-12-08 重新打开：复查接入范围</li><li>2026-12-07 完结：临时恢复</li></RecordList>
    </> : <>
      <Title order={3}>表单、日期与恢复</Title>
      <TextInput label="问题标题" withAsterisk defaultValue={base.title} />
      <AppSelect label="客户名称" defaultValue="example" data={[{ value: 'example', label: base.customerFullName }]} />
      <TicketDateField label="跟进日期" inDialog value={date} onChange={setDate} required minDate={base.startDate} maxDate="2026-12-11"
        submittedDates={['2026-12-08', '2026-12-10']} excludeSubmittedDates submittedLabel={(day) => `${day} 已有跟进`} />
      <Textarea label="跟进正文" defaultValue={followUp.content} description="保留输入，核对记录后再保存" />
      <Alert color="yellow" title="记录已被更新，本次修改未保存">请核对最新记录。你的输入仍保留。</Alert>
      <MutationFeedback mutation={{ pending: { id: '00000000-0000-4000-9000-000000000007', ticketId: base.id, type: 'follow_up.create' },
        busy: false, error: null, canRetry: true, submit: async () => false, recover: async () => false, clearError: () => {} }} />
    </>}
  </Stack></MemoryRouter>
}
