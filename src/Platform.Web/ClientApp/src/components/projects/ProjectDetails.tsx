import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Divider,
  Group,
  NumberInput,
  Radio,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { useState } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { BasicEditor } from './ProjectForms'
import classes from './Projects.module.css'
import {
  basicOf,
  money,
  resultLabels,
  statusLabels,
  time,
  type Metadata,
  type Project,
  type Quote,
  type QuoteLine,
  type StageData,
} from './projectApi'

export type ProjectAction = (path: string, data: Record<string, unknown>, method?: 'post' | 'put') => Promise<boolean>
const statusColor = (s: string) => (s === 'approved' ? 'teal' : s === 'rejected' ? 'red' : 'orange')

export function ApprovalTimeline({ quote }: { quote: Quote }) {
  return (
    <Stack gap="md">
      {quote.steps.map((step, i) => (
        <div key={i} className={classes.approvalStep}>
          <Group justify="space-between">
            <Text fw={600}>
              第 {i + 1} 级 · {step.label} · {step.userName}
            </Text>
            <Badge color={statusColor(step.status)} variant="light">
              {statusLabels[step.status]}
            </Badge>
          </Group>
          {step.opinion && (
            <Text size="sm" mt="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {step.opinion}
            </Text>
          )}
          {step.decidedAt && (
            <Text size="xs" c="dimmed" mt={4}>
              {time(step.decidedAt)}
            </Text>
          )}
        </div>
      ))}
    </Stack>
  )
}

export function QuoteTable({ quote }: { quote: Quote }) {
  return (
    <Table.ScrollContainer minWidth={540}>
      <Table striped>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>产品 / 服务</Table.Th>
            <Table.Th>规格</Table.Th>
            <Table.Th>数量</Table.Th>
            <Table.Th>含税单价（元）</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {quote.lines.map((line, i) => (
            <Table.Tr key={i}>
              <Table.Td>{line.name}</Table.Td>
              <Table.Td>{line.specification || '—'}</Table.Td>
              <Table.Td>
                {line.quantity} {line.unit}
              </Table.Td>
              <Table.Td>{money(line.unitPrice)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
        <Table.Tfoot>
          <Table.Tr>
            <Table.Td colSpan={3}>含税总额（以服务端核算为准）</Table.Td>
            <Table.Td fw={700}>{money(quote.total)}</Table.Td>
          </Table.Tr>
        </Table.Tfoot>
      </Table>
    </Table.ScrollContainer>
  )
}

function QuoteEditor({
  quote,
  busy,
  onSave,
  onCancel,
}: {
  quote: Quote
  busy: boolean
  onSave: (lines: QuoteLine[], note: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [lines, setLines] = useState<QuoteLine[]>(
    quote.lines.length ? quote.lines : [{ name: '', specification: '', quantity: 1, unit: '项', unitPrice: 0 }]
  )
  const [note, setNote] = useState(quote.note)
  const update = (index: number, value: Partial<QuoteLine>) =>
    setLines(lines.map((line, i) => (i === index ? { ...line, ...value } : line)))
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(lines, note)
      }}
    >
      <Stack>
        <Alert>提交审批后报价固定；投标策略和材料准备仍可并行进行。</Alert>
        {lines.map((line, i) => (
          <Stack key={i} gap="xs" className={classes.quoteLine}>
            <Group justify="space-between">
              <Text size="sm" fw={600}>
                明细 {i + 1}
              </Text>
              <Button
                variant="subtle"
                color="red"
                size="xs"
                disabled={busy || lines.length === 1}
                onClick={() => setLines(lines.filter((_, n) => n !== i))}
              >
                删除明细
              </Button>
            </Group>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput
                label="产品 / 服务"
                required
                maxLength={200}
                value={line.name}
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <TextInput
                label="规格说明"
                maxLength={1000}
                value={line.specification}
                onChange={(e) => update(i, { specification: e.target.value })}
              />
            </SimpleGrid>
            <SimpleGrid cols={3}>
              <NumberInput
                label="数量"
                required
                min={0.001}
                max={1000000}
                decimalScale={3}
                value={line.quantity}
                onChange={(v) => update(i, { quantity: Number(v) })}
              />
              <TextInput
                label="单位"
                required
                maxLength={20}
                value={line.unit}
                onChange={(e) => update(i, { unit: e.target.value })}
              />
              <NumberInput
                label="含税单价（元）"
                required
                min={0}
                max={100000000}
                decimalScale={2}
                value={line.unitPrice}
                onChange={(v) => update(i, { unitPrice: Number(v) })}
              />
            </SimpleGrid>
          </Stack>
        ))}
        <Button
          variant="light"
          disabled={lines.length >= 100 || busy}
          onClick={() => setLines([...lines, { name: '', specification: '', quantity: 1, unit: '项', unitPrice: 0 }])}
        >
          ＋ 添加明细
        </Button>
        <Textarea
          label="报价说明"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={4000}
          minRows={3}
          autosize
        />
        <Group justify="flex-end">
          <Button
            variant="default"
            onClick={() => {
              if (window.confirm('放弃尚未保存的报价修改？')) onCancel()
            }}
          >
            取消
          </Button>
          <Button type="submit" loading={busy}>
            保存报价
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

export function QuotePanel({
  project,
  meta,
  busy,
  act,
  writable,
}: {
  project: Project
  meta: Metadata
  busy: boolean
  act: ProjectAction
  writable: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [opinion, setOpinion] = useState('')
  const [history, setHistory] = useState(false)
  const quote = project.content.quotes.at(-1)
  const revise = () => {
    if (
      quote?.status === 'approved' &&
      !window.confirm('创建新草稿后，原审批通过记录仅保留为历史；新报价重新通过审批前，项目暂停完结。继续？')
    )
      return
    void act('/quote/revise', {}).then((ok) => {
      if (ok) setEditing(true)
    })
  }
  const currentStep = quote?.steps.findIndex((s) => s.status === 'pending') ?? -1
  const reviewing = meta.canApprove && quote?.status === 'pending' && quote.steps[currentStep]?.userId === meta.userId
  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <Title order={3}>报价审批</Title>
        {quote && (
          <Badge variant="light" color={statusColor(quote.status)}>
            {statusLabels[quote.status]}
          </Badge>
        )}
      </Group>
      {!quote ? (
        <>
          <Text c="dimmed">尚未编制报价。进入制定投标策略后可开始编制。</Text>
          {writable && project.stage === 5 && (
            <Button onClick={revise} loading={busy}>
              编制报价
            </Button>
          )}
        </>
      ) : (
        <>
          <Group justify="space-between">
            <Text fw={600}>
              当前报价 {project.code}-R{quote.revision}
            </Text>
            <Text fw={700} c="teal">
              {money(quote.total)}
            </Text>
          </Group>
          <QuoteTable quote={quote} />
          {quote.note && (
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {quote.note}
            </Text>
          )}
          {quote.submittedAt && (
            <Text size="sm" c="dimmed">
              提交时间：{time(quote.submittedAt)} · 客户快照：{quote.customerName}
            </Text>
          )}
          <ApprovalTimeline quote={quote} />
          {quote.status === 'pending' && (
            <Alert color="orange">报价审批中，报价内容固定。阶段其他事项仍可继续完成。</Alert>
          )}
          {writable && project.stage === 5 && (
            <Group>
              {quote.status === 'draft' && (
                <>
                  <Button variant="default" onClick={() => setEditing(true)}>
                    编辑报价
                  </Button>
                  <Button
                    loading={busy}
                    onClick={() => {
                      if (window.confirm('提交当前已保存报价并启动多级审批？')) void act('/quote/submit', {})
                    }}
                  >
                    提交审批
                  </Button>
                </>
              )}
              {(quote.status === 'approved' || quote.status === 'rejected') && (
                <Button variant="outline" loading={busy} onClick={revise}>
                  {quote.status === 'rejected' ? '修改报价并重新送审' : '修改报价'}
                </Button>
              )}
            </Group>
          )}
          {reviewing && (
            <Stack className={classes.surface}>
              <Text fw={700}>
                待我审批 · 第 {currentStep + 1} / {quote.steps.length} 级
              </Text>
              <Textarea
                label="审批意见"
                description="驳回时必须填写修改要求"
                maxLength={2000}
                value={opinion}
                onChange={(e) => setOpinion(e.target.value)}
                minRows={3}
              />
              <Group justify="flex-end">
                <Button
                  color="red"
                  variant="outline"
                  disabled={!opinion.trim()}
                  loading={busy}
                  onClick={() => {
                    if (window.confirm('驳回将结束本轮审批，确认？'))
                      void act('/quote/decision', {
                        revision: quote.revision,
                        step: currentStep,
                        approve: false,
                        opinion,
                      }).then((ok) => {
                        if (ok) setOpinion('')
                      })
                  }}
                >
                  驳回
                </Button>
                <Button
                  loading={busy}
                  onClick={() => {
                    if (window.confirm('确认通过本级报价审批？'))
                      void act('/quote/decision', {
                        revision: quote.revision,
                        step: currentStep,
                        approve: true,
                        opinion,
                      }).then((ok) => {
                        if (ok) setOpinion('')
                      })
                  }}
                >
                  {currentStep === quote.steps.length - 1 ? '通过最终审批' : '通过并交下一级'}
                </Button>
              </Group>
            </Stack>
          )}
        </>
      )}
      {project.content.quotes.length > 1 && (
        <Button variant="subtle" onClick={() => setHistory(!history)}>
          {history ? '收起' : '查看'}历史报价与审批
        </Button>
      )}
      {history &&
        project.content.quotes
          .slice(0, -1)
          .toReversed()
          .map((q) => (
            <Stack key={q.revision} className={classes.surface}>
              <Text fw={700}>
                历史报价 R{q.revision} · {statusLabels[q.status]}（不作为当前放行依据）
              </Text>
              <QuoteTable quote={q} />
              <Text>{q.note}</Text>
              <ApprovalTimeline quote={q} />
            </Stack>
          ))}
      <DraggableModal
        opened={editing && !!quote}
        onClose={() => {
          if (window.confirm('关闭报价编辑？未保存内容将丢弃。')) setEditing(false)
        }}
        title="编制报价"
        size="xl"
      >
        {quote && (
          <QuoteEditor
            key={quote.revision}
            quote={quote}
            busy={busy}
            onCancel={() => setEditing(false)}
            onSave={async (lines, note) => {
              const ok = await act('/quote', { lines, note }, 'put')
              if (ok) setEditing(false)
              return ok
            }}
          />
        )}
      </DraggableModal>
    </Stack>
  )
}

function StageEditor({
  project,
  meta,
  busy,
  act,
  writable,
  onComplete,
}: {
  project: Project
  meta: Metadata
  busy: boolean
  act: ProjectAction
  writable: boolean
  onComplete: () => void
}) {
  const def = meta.stages[project.stage - 1]
  const saved = project.content.stages[String(project.stage)] ?? { fields: {}, completedTasks: [] }
  const [draft, setDraft] = useState<StageData>(saved)
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)
  const fieldReady = def.fields.every((f) => !!draft.fields[f]?.trim())
  const allDone = def.tasks.every((t) => draft.completedTasks.includes(t)) && fieldReady
  return (
    <Stack gap="lg">
      <div className={classes.detailGrid}>
        <Stack className={classes.surface}>
          <Group justify="space-between">
            <Title order={3}>{def.name}</Title>
            <Badge variant="light">
              {draft.completedTasks.length} / {def.tasks.length} 项已完成
            </Badge>
          </Group>
          {project.stage === 1 && (
            <>
              <Text c="dimmed">需求信息来自建档表单，可在“基本信息”中补充。</Text>
              <Text fw={600}>客户需求</Text>
              <Text style={{ whiteSpace: 'pre-wrap' }}>{project.content.requirement}</Text>
              <Text fw={600}>预算或资金情况</Text>
              <Text style={{ whiteSpace: 'pre-wrap' }}>{project.content.budget}</Text>
              <Text>预计推进时间：{project.expectedDate}</Text>
              <Divider />
            </>
          )}
          {def.fields.map((field) => (
            <Textarea
              key={field}
              label={field}
              required
              autosize
              minRows={3}
              maxLength={4000}
              readOnly={!writable}
              value={draft.fields[field] ?? ''}
              onChange={(e) => setDraft({ ...draft, fields: { ...draft.fields, [field]: e.target.value } })}
            />
          ))}
          <Text fw={600}>阶段事项</Text>
          {def.tasks.map((task) => (
            <Checkbox
              key={task}
              label={task}
              disabled={!writable || busy}
              checked={draft.completedTasks.includes(task)}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  completedTasks: e.target.checked
                    ? [...draft.completedTasks, task]
                    : draft.completedTasks.filter((t) => t !== task),
                })
              }
            />
          ))}
          {writable && (
            <Group justify="flex-end">
              <Text size="sm" c="dimmed">
                {dirty ? '有未保存修改' : '已保存'}
              </Text>
              <Button
                variant="outline"
                loading={busy}
                onClick={() => void act('/stage', { stage: project.stage, ...draft }, 'put')}
              >
                保存阶段信息
              </Button>
            </Group>
          )}
        </Stack>
        <Stack className={classes.surface}>
          {project.stage === 5 ? (
            <QuotePanel project={project} meta={meta} busy={busy} act={act} writable={writable} />
          ) : (
            <>
              <Title order={3}>阶段推进</Title>
              <Text c="dimmed">完成本阶段信息和全部事项，保存后进入下一阶段。查看历史不改变当前阶段。</Text>
              <Text>下一阶段：{meta.stages[project.stage]?.name}</Text>
              {writable && (
                <Button
                  loading={busy}
                  disabled={dirty || !allDone || !project.stageReady}
                  onClick={() => void act('/advance', {})}
                >
                  进入{meta.stages[project.stage]?.name}
                </Button>
              )}
              {dirty && <Alert color="orange">请先保存当前修改，再推进阶段。</Alert>}
            </>
          )}
        </Stack>
      </div>
      {project.stage === 5 && (
        <Alert color={project.canComplete && !dirty ? 'teal' : 'orange'} title="进入项目完结的条件">
          <Text size="sm">{project.stageReady && !dirty ? '✓' : '○'} 投标策略与材料事项全部完成并保存</Text>
          <Text size="sm">
            {project.content.quotes.at(-1)?.status === 'approved' ? '✓' : '○'} 当前报价全部层级审批通过
          </Text>
        </Alert>
      )}
      {project.stage === 5 && writable && (
        <Group className={classes.actions} justify="space-between">
          <Text size="sm">
            {dirty
              ? '请先保存阶段修改'
              : project.canComplete
                ? '已保存数据满足完结条件'
                : '完成阶段事项和报价审批后可登记结果'}
          </Text>
          <Button disabled={dirty || !project.canComplete || busy} onClick={onComplete}>
            登记完结结果
          </Button>
        </Group>
      )}
    </Stack>
  )
}

function CompletionForm({
  project,
  busy,
  act,
  onClose,
}: {
  project: Project
  busy: boolean
  act: ProjectAction
  onClose: () => void
}) {
  const [result, setResult] = useState('')
  const [date, setDate] = useState<string | null>(() => new Date().toLocaleDateString('en-CA'))
  const [note, setNote] = useState('')
  return (
    <Stack>
      <Alert>保存后同时更新阶段与结果；报价通过不代表自动赢单。项目完结后只读。</Alert>
      <Radio.Group label="完结结果" required value={result} onChange={setResult}>
        <Group mt="sm">
          {['won', 'lost', 'invalid'].map((r) => (
            <Radio key={r} value={r} label={resultLabels[r]} />
          ))}
        </Group>
      </Radio.Group>
      <WorkDatePickerInput label="完结日期" required value={date} onChange={setDate} inDialog />
      <Textarea
        label={result === 'lost' ? '输单原因' : result === 'invalid' ? '无效原因' : '结果说明'}
        required
        maxLength={500}
        minRows={4}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        description={`${note.length} / 500`}
      />
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          返回项目
        </Button>
        <Button
          loading={busy}
          disabled={!result || !date || !note.trim() || !project.canComplete}
          onClick={() => {
            if (window.confirm('确认保存最终结果？完结后项目只读。'))
              void act('/complete', { result, date, note }).then((ok) => {
                if (ok) onClose()
              })
          }}
        >
          保存并完结
        </Button>
      </Group>
    </Stack>
  )
}

export function ProjectDetails({
  project,
  meta,
  busy,
  act,
  onBack,
  initialTab,
}: {
  project: Project
  meta: Metadata
  busy: boolean
  act: ProjectAction
  onBack: () => void
  initialTab?: string
}) {
  const [tab, setTab] = useState<string | null>(initialTab ?? 'stage')
  const [basicEditing, setBasicEditing] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [viewStage, setViewStage] = useState<number | null>(null)
  const writable = project.stage < 6 && (meta.isAdmin || project.ownerId === meta.userId)
  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <Button variant="subtle" onClick={onBack}>
          ← 返回项目列表
        </Button>
        <Badge variant="light" color={project.result === 'won' ? 'teal' : 'gray'}>
          {resultLabels[project.result]}
        </Badge>
      </Group>
      <Group justify="space-between">
        <div>
          <Title order={2}>{project.name}</Title>
          <Text c="dimmed" mt="xs">
            {project.code} · {project.customerName} · 负责销售：{project.ownerName}
          </Text>
        </div>
        {writable && (
          <Button
            variant="default"
            onClick={() => {
              setTab('basic')
              setBasicEditing(true)
            }}
          >
            编辑基本信息
          </Button>
        )}
      </Group>
      <Text size="sm" c="dimmed">
        项目来源：{project.leadId ? `线索转换 · ${project.leadCode}` : '销售新建'}　｜　预计推进：{project.expectedDate}
      </Text>
      <div className={classes.stages}>
        {[...meta.stages.map((s) => s.name), '项目完结'].map((name, i) => (
          <button
            type="button"
            key={name}
            className={classes.stage}
            data-active={project.stage === i + 1}
            data-done={project.stage > i + 1}
            disabled={i + 1 >= project.stage}
            onClick={() => setViewStage(i + 1)}
          >
            <span>{project.stage > i + 1 ? '✓' : i + 1}</span>
            {name}
          </button>
        ))}
      </div>
      <Tabs value={tab} onChange={setTab} keepMountedMode="display-none">
        <Tabs.List>
          <Tabs.Tab value="stage">{project.stage === 6 ? '完结信息' : '阶段推进'}</Tabs.Tab>
          <Tabs.Tab value="basic">基本信息</Tabs.Tab>
          <Tabs.Tab value="quote">报价审批</Tabs.Tab>
          <Tabs.Tab value="history">操作记录</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="stage" pt="lg">
          {project.stage === 6 ? (
            <Stack className={classes.surface}>
              <Title order={3}>项目已完结 · {resultLabels[project.result]}</Title>
              <Text>完结日期：{project.completedDate}</Text>
              <Text style={{ whiteSpace: 'pre-wrap' }}>{project.content.completionNote}</Text>
              <Text>最终报价：{money(project.content.quotes.at(-1)?.total ?? 0)}</Text>
            </Stack>
          ) : (
            <StageEditor
              key={`${project.id}-${project.stage}`}
              project={project}
              meta={meta}
              busy={busy}
              act={act}
              writable={writable}
              onComplete={() => setCompleting(true)}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="basic" pt="lg">
          {basicEditing && writable ? (
            <BasicEditor
              initial={basicOf(project)}
              meta={meta}
              title="基本信息"
              busy={busy}
              historical={project.stage > 1}
              customerLocked={project.content.quotes.some((q) => q.submittedAt !== null)}
              onCancel={() => setBasicEditing(false)}
              onSave={async (input) => {
                const ok = await act('/basic', { input }, 'put')
                if (ok) setBasicEditing(false)
                return ok
              }}
            />
          ) : (
            <Stack className={classes.surface}>
              <Text>客户：{project.customerName}</Text>
              <Text>负责销售：{project.ownerName}</Text>
              <Text>需求：{project.content.requirement}</Text>
              <Text>预算或资金情况：{project.content.budget}</Text>
              <Text>预计推进时间：{project.expectedDate}</Text>
              <Text>创建时间：{time(project.createdAt)}</Text>
            </Stack>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="quote" pt="lg">
          <QuotePanel project={project} meta={meta} busy={busy} act={act} writable={writable} />
        </Tabs.Panel>
        <Tabs.Panel value="history" pt="lg">
          <RecordList>
            {project.content.events.toReversed().map((event, i) => (
              <RecordListItem key={i}>
                <Group justify="space-between">
                  <Text fw={500}>{event.userName}</Text>
                  <Text c="dimmed" size="sm">
                    {time(event.time)}
                  </Text>
                </Group>
                <Text mt="xs" style={{ whiteSpace: 'pre-wrap' }}>
                  {event.description}
                </Text>
              </RecordListItem>
            ))}
          </RecordList>
        </Tabs.Panel>
      </Tabs>
      <DraggableModal opened={completing} onClose={() => setCompleting(false)} title="项目完结登记" size="lg">
        <CompletionForm project={project} busy={busy} act={act} onClose={() => setCompleting(false)} />
      </DraggableModal>
      <DraggableModal
        opened={viewStage !== null}
        onClose={() => setViewStage(null)}
        title={`${meta.stages[(viewStage ?? 1) - 1]?.name} · 历史阶段`}
        size="lg"
      >
        {viewStage && (
          <Stack>
            {viewStage === 1 && (
              <>
                <Text>{project.content.requirement}</Text>
                <Text>{project.content.budget}</Text>
              </>
            )}
            {Object.entries(project.content.stages[String(viewStage)]?.fields ?? {}).map(([label, text]) => (
              <div key={label}>
                <Text fw={600}>{label}</Text>
                <Text style={{ whiteSpace: 'pre-wrap' }}>{text}</Text>
              </div>
            ))}
            {project.content.stages[String(viewStage)]?.completedTasks.map((task) => (
              <Text key={task}>✓ {task}</Text>
            ))}
          </Stack>
        )}
      </DraggableModal>
    </Stack>
  )
}
