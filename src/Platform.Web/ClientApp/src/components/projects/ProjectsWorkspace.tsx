import { Alert, Badge, Button, Group, Loader, Stack, Table, Tabs, Text, TextInput, Title } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { loadModule } from '@Utils/ModuleApi'
import { ProjectDetails } from './ProjectDetails'
import { BasicEditor, ErrorNotice } from './ProjectForms'
import classes from './Projects.module.css'
import {
  base,
  blankBasic,
  message,
  money,
  resultLabels,
  time,
  write,
  type ApprovalConfiguration,
  type ApprovalRow,
  type BasicInput,
  type Lead,
  type Metadata,
  type Page,
  type Project,
  type ProjectSummary,
} from './projectApi'

function Settings({
  meta,
  run,
  busy,
}: {
  meta: Metadata
  busy: boolean
  run: <T>(path: string, data: unknown, method?: 'post' | 'put') => Promise<T | undefined>
}) {
  const { data, error, mutate } = useSWR<ApprovalConfiguration>(base + '/approval-settings', loadModule)
  const [draft, setDraft] = useState<ApprovalConfiguration | null>(null)
  const value = draft ?? data
  if (!value) return <ErrorNotice error={error} onRetry={() => void mutate()} />
  return (
    <Stack>
      <Title order={3}>报价审批设置</Title>
      <Alert>
        至少两级，按顺序处理；提交时固定审批链。修改设置不影响进行中的审批。审批人须具备项目访问及报价审批权限，且与提交人不同。
      </Alert>
      {value.steps.map((step, i) => (
        <Group key={i} align="end" wrap="wrap">
          <Text fw={700}>第 {i + 1} 级</Text>
          <TextInput
            label="层级名称"
            value={step.label}
            maxLength={100}
            onChange={(e) =>
              setDraft({ ...value, steps: value.steps.map((s, j) => (i === j ? { ...s, label: e.target.value } : s)) })
            }
          />
          <AppSelect
            label="审批人"
            searchable
            value={step.userId || null}
            data={meta.users.map((u) => ({ value: u.id, label: u.name }))}
            onChange={(id) =>
              setDraft({ ...value, steps: value.steps.map((s, j) => (i === j ? { ...s, userId: id ?? '' } : s)) })
            }
          />
          <Button
            variant="default"
            disabled={i === 0}
            onClick={() => {
              const steps = [...value.steps]
              ;[steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]
              setDraft({ ...value, steps })
            }}
          >
            上移
          </Button>
          <Button
            variant="subtle"
            color="red"
            onClick={() => setDraft({ ...value, steps: value.steps.filter((_, j) => i !== j) })}
          >
            删除
          </Button>
        </Group>
      ))}
      <Group justify="space-between">
        <Button
          variant="light"
          disabled={value.steps.length >= 10}
          onClick={() => setDraft({ ...value, steps: [...value.steps, { label: '', userId: '' }] })}
        >
          ＋ 添加审批层级
        </Button>
        <Button
          loading={busy}
          disabled={value.steps.length < 2}
          onClick={() =>
            void run<ApprovalConfiguration>('/approval-settings', value, 'put').then((saved) => {
              if (saved) {
                setDraft(null)
                void mutate(saved, false)
              }
            })
          }
        >
          保存审批配置
        </Button>
      </Group>
    </Stack>
  )
}

export function ProjectsWorkspace() {
  const [params, setParams] = useSearchParams()
  const section = params.get('section') ?? 'projects'
  const id = params.get('id')
  const [search, setSearch] = useState('')
  const [query] = useDebouncedValue(search, 300)
  const [stage, setStage] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  const [page, setPage] = useState(1)
  const [handled, setHandled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [creating, setCreating] = useState<'project' | 'lead' | Lead | null>(null)
  const {
    data: meta,
    error: metaError,
    mutate: refreshMeta,
  } = useSWR<Metadata>(base + '/metadata', loadModule, { shouldRetryOnError: false })
  const listUrl = `${base}?page=${page}&search=${encodeURIComponent(query)}&stage=${stage ?? ''}&result=${result ?? ''}&mine=${mine}`
  const {
    data: projects,
    error: listError,
    mutate: refreshList,
  } = useSWR<Page<ProjectSummary>>(meta && section === 'projects' && !id ? listUrl : null, loadModule)
  const {
    data: project,
    error: detailError,
    mutate: refreshProject,
  } = useSWR<Project>(meta && id ? `${base}/${id}` : null, loadModule, { revalidateOnFocus: false })
  const {
    data: leads,
    error: leadsError,
    mutate: refreshLeads,
  } = useSWR<Page<Lead>>(
    meta && section === 'leads' ? `${base}/leads?page=${page}&search=${encodeURIComponent(query)}` : null,
    loadModule
  )
  const {
    data: approvals,
    error: approvalsError,
    mutate: refreshApprovals,
  } = useSWR<Page<ApprovalRow>>(
    meta?.canApprove && section === 'approvals' ? `${base}/approvals?handled=${handled}&page=${page}` : null,
    loadModule,
    { refreshInterval: 30000 }
  )

  async function run<T>(path: string, data: unknown, method: 'post' | 'put' = 'post'): Promise<T | undefined> {
    if (!meta || busy) return undefined
    setBusy(true)
    setFailure('')
    try {
      const value = await write<T>(path, data, meta.requestToken, method)
      notifications.show({ message: '操作已保存', color: 'teal' })
      return value
    } catch (error) {
      const text = message(error)
      setFailure(text)
      notifications.show({ message: text, color: 'red', autoClose: false })
      return undefined
    } finally {
      setBusy(false)
    }
  }
  const navigate = (next: Record<string, string>) => {
    if (id && !window.confirm('离开当前项目？请确认需要保留的修改已经保存。')) return
    setParams(next)
    setPage(1)
    setFailure('')
    setSearch('')
  }
  const open = (projectId: string, tab?: string) =>
    navigate({ section: 'projects', id: projectId, ...(tab ? { tab } : {}) })
  const refresh = () => {
    void refreshList()
    void refreshLeads()
    void refreshApprovals()
    void refreshProject()
  }
  if (metaError) return <ErrorNotice error={message(metaError)} onRetry={() => void refreshMeta()} />
  if (!meta) return <Loader aria-label="加载项目管理" />
  const saveNew = async (input: BasicInput) => {
    const path =
      creating === 'lead' ? '/leads' : typeof creating === 'object' && creating ? `/leads/${creating.id}/convert` : ''
    const value = await run<{ id: string }>(path, input)
    if (!value) return false
    const wasLead = creating === 'lead'
    setCreating(null)
    refresh()
    if (!wasLead) open(value.id)
    return true
  }
  return (
    <Stack gap="xl" className={classes.workspace}>
      <Group justify="space-between">
        <div>
          <Text className={classes.eyebrow}>销售工作台</Text>
          <Title order={1} size="h2">
            项目管理
          </Title>
        </div>
        <Tabs value={section} onChange={(v) => navigate({ section: v ?? 'projects' })}>
          <Tabs.List>
            <Tabs.Tab value="projects">项目列表</Tabs.Tab>
            <Tabs.Tab value="leads">线索池</Tabs.Tab>
            {meta.canApprove && <Tabs.Tab value="approvals">报价审批</Tabs.Tab>}
            {meta.isAdmin && <Tabs.Tab value="settings">审批设置</Tabs.Tab>}
          </Tabs.List>
        </Tabs>
      </Group>
      <ErrorNotice error={failure} />
      {id ? (
        <>
          <ErrorNotice error={detailError} onRetry={() => void refreshProject()} />
          {!project && !detailError && <Loader />}
          {project && (
            <>
              <Group justify="flex-end">
                <Button
                  size="xs"
                  variant="subtle"
                  onClick={() => {
                    if (window.confirm('重新加载会丢弃当前未保存输入，继续？')) {
                      window.location.reload()
                    }
                  }}
                >
                  重新加载项目
                </Button>
              </Group>
              <ProjectDetails
                key={project.id}
                project={project}
                meta={meta}
                busy={busy}
                initialTab={params.get('tab') ?? undefined}
                onBack={() => navigate({ section: 'projects' })}
                act={async (path, data, method) => {
                  const updated = await run<Project>(
                    `/${project.id}${path}`,
                    { ...data, version: project.version },
                    method
                  )
                  if (!updated) return false
                  await refreshProject(updated, false)
                  return true
                }}
              />
            </>
          )}
        </>
      ) : section === 'settings' ? (
        meta.isAdmin ? (
          <Settings meta={meta} run={run} busy={busy} />
        ) : (
          <Alert color="red">仅管理员可维护审批配置</Alert>
        )
      ) : section === 'approvals' ? (
        <Stack>
          <Group justify="space-between">
            <Title order={3}>报价审批工作台</Title>
            <Button variant="default" onClick={refresh}>
              刷新
            </Button>
          </Group>
          {!meta.canApprove ? (
            <Alert>请联系管理员分配报价审批权限</Alert>
          ) : (
            <>
              <Group>
                <Button
                  variant={!handled ? 'light' : 'subtle'}
                  onClick={() => {
                    setHandled(false)
                    setPage(1)
                  }}
                >
                  待我审批
                </Button>
                <Button
                  variant={handled ? 'light' : 'subtle'}
                  onClick={() => {
                    setHandled(true)
                    setPage(1)
                  }}
                >
                  我已处理
                </Button>
              </Group>
              <ErrorNotice error={approvalsError} onRetry={refresh} />
              <Table.ScrollContainer minWidth={760}>
                <Table striped highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>项目 / 报价</Table.Th>
                      <Table.Th>报价总额</Table.Th>
                      <Table.Th>提交时间</Table.Th>
                      <Table.Th>操作</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {approvals?.items.map((row) => (
                      <Table.Tr key={`${row.id}-${row.quote.revision}`}>
                        <Table.Td>
                          <Text fw={600}>{row.name}</Text>
                          <Text size="xs" c="dimmed">
                            {row.code}-R{row.quote.revision}
                          </Text>
                        </Table.Td>
                        <Table.Td>{money(row.quote.total)}</Table.Td>
                        <Table.Td>{row.quote.submittedAt ? time(row.quote.submittedAt) : '—'}</Table.Td>
                        <Table.Td>
                          <Button size="xs" variant="light" onClick={() => open(row.id, 'quote')}>
                            {handled ? '查看项目及历史审批' : '审批'}
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              {!approvals && !approvalsError && <Loader />}
              {approvals?.total === 0 && (
                <Text ta="center" c="dimmed" py="xl">
                  暂无审批记录
                </Text>
              )}
              {approvals && (
                <ListFooter total={approvals.total} page={page} pageSize={20} onPageChange={setPage}>
                  共 {approvals.total} 条审批记录
                </ListFooter>
              )}
            </>
          )}
        </Stack>
      ) : (
        <Stack gap="lg">
          <Group justify="space-between">
            <div>
              <Title order={3}>{section === 'leads' ? '线索池' : '全部项目'}</Title>
              <Text size="sm" c="dimmed" mt={4}>
                {section === 'leads' ? '识别客户需求，将有效线索转为项目' : '从需求识别到项目完结，持续推进每一个机会'}
              </Text>
            </div>
            <Button onClick={() => setCreating(section === 'leads' ? 'lead' : 'project')}>
              ＋ {section === 'leads' ? '登记线索' : '新建项目'}
            </Button>
          </Group>
          <Group align="end">
            <TextInput
              className={classes.search}
              placeholder="搜索名称、客户或编号"
              aria-label="搜索项目或线索"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
            {section === 'projects' && (
              <>
                <AppSelect
                  appearance="toolbar"
                  aria-label="项目阶段"
                  placeholder="全部阶段"
                  clearable
                  value={stage}
                  data={[
                    ...meta.stages.map((s) => ({ value: String(s.number), label: s.name })),
                    { value: '6', label: '项目完结' },
                  ]}
                  onChange={(v) => {
                    setStage(v)
                    setPage(1)
                  }}
                />
                <AppSelect
                  appearance="toolbar"
                  aria-label="项目结果"
                  placeholder="全部结果"
                  clearable
                  value={result}
                  data={Object.entries(resultLabels).map(([value, label]) => ({ value, label }))}
                  onChange={(v) => {
                    setResult(v)
                    setPage(1)
                  }}
                />
                <Button
                  variant={mine ? 'light' : 'default'}
                  onClick={() => {
                    setMine(!mine)
                    setPage(1)
                  }}
                >
                  {mine ? '我负责的' : '全部负责人'}
                </Button>
              </>
            )}
            <Button variant="default" onClick={refresh}>
              刷新
            </Button>
          </Group>
          <ErrorNotice error={section === 'leads' ? leadsError : listError} onRetry={refresh} />
          {section === 'leads' ? (
            <>
              <Table.ScrollContainer minWidth={720}>
                <Table striped highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>客户 / 线索</Table.Th>
                      <Table.Th>负责销售</Table.Th>
                      <Table.Th>状态</Table.Th>
                      <Table.Th>操作</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {leads?.items.map((lead) => (
                      <Table.Tr key={lead.id}>
                        <Table.Td>
                          <Text fw={600}>{lead.name}</Text>
                          <Text size="sm" c="dimmed">
                            {lead.customerName} · {lead.code}
                          </Text>
                        </Table.Td>
                        <Table.Td>{lead.ownerName}</Table.Td>
                        <Table.Td>
                          <Badge variant="light" color={lead.projectId ? 'teal' : 'orange'}>
                            {lead.projectId ? '已转换' : '待转换'}
                          </Badge>
                        </Table.Td>
                        <Table.Td>
                          <Button
                            variant="subtle"
                            onClick={() => (lead.projectId ? open(lead.projectId) : setCreating(lead))}
                          >
                            {lead.projectId ? '查看项目' : '查看并转换'}
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              {!leads && !leadsError && <Loader />}
              {leads?.total === 0 && (
                <Text ta="center" c="dimmed" py="xl">
                  暂无线索，登记客户需求后即可转换项目
                </Text>
              )}
              {leads && (
                <ListFooter total={leads.total} page={page} pageSize={20} onPageChange={setPage}>
                  共 {leads.total} 条线索
                </ListFooter>
              )}
            </>
          ) : (
            <>
              <Table.ScrollContainer minWidth={900}>
                <Table striped highlightOnHover verticalSpacing="md">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>项目 / 客户</Table.Th>
                      <Table.Th>当前阶段</Table.Th>
                      <Table.Th>项目结果</Table.Th>
                      <Table.Th>预计推进</Table.Th>
                      <Table.Th>负责销售</Table.Th>
                      <Table.Th>来源</Table.Th>
                      <Table.Th>操作</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {projects?.items.map((p) => (
                      <Table.Tr key={p.id}>
                        <Table.Td>
                          <Button variant="subtle" px={0} onClick={() => open(p.id)}>
                            {p.name}
                          </Button>
                          <Text size="xs" c="dimmed">
                            {p.customerName} · {p.code}
                          </Text>
                        </Table.Td>
                        <Table.Td>{p.stage === 6 ? '项目完结' : meta.stages[p.stage - 1]?.name}</Table.Td>
                        <Table.Td>
                          <Badge
                            variant="light"
                            color={p.result === 'won' ? 'teal' : p.result === 'lost' ? 'red' : 'gray'}
                          >
                            {resultLabels[p.result]}
                          </Badge>
                        </Table.Td>
                        <Table.Td>{p.expectedDate}</Table.Td>
                        <Table.Td>{p.ownerName}</Table.Td>
                        <Table.Td>{p.source}</Table.Td>
                        <Table.Td>
                          <Button size="xs" variant="subtle" onClick={() => open(p.id)}>
                            查看
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              {!projects && !listError && <Loader />}
              {projects?.total === 0 && (
                <Text ta="center" c="dimmed" py="xl">
                  暂无匹配项目，可新建项目或从线索池转换
                </Text>
              )}
              {projects && (
                <ListFooter total={projects.total} page={page} pageSize={20} onPageChange={setPage}>
                  共 {projects.total} 个项目
                </ListFooter>
              )}
            </>
          )}
        </Stack>
      )}
      <DraggableModal
        opened={creating !== null}
        onClose={() => {
          if (window.confirm('关闭表单？未保存内容将丢弃。')) setCreating(null)
        }}
        title={
          typeof creating === 'object' && creating ? '线索转换为项目' : creating === 'lead' ? '登记线索' : '新建项目'
        }
        size="xl"
      >
        {creating && (
          <>
            <ErrorNotice error={failure} />
            <BasicEditor
              key={typeof creating === 'object' ? creating.id : creating}
              title={
                typeof creating === 'object'
                  ? `来源线索 ${creating.code}`
                  : creating === 'lead'
                    ? '登记客户需求'
                    : '销售新建项目'
              }
              subtitle={
                creating === 'lead'
                  ? '保存到线索池，后续确认后转换为项目'
                  : '保存后进入需求识别，仍需完成阶段事项才能继续推进'
              }
              initial={typeof creating === 'object' ? creating : blankBasic(meta.userId)}
              meta={meta}
              busy={busy}
              onCancel={() => setCreating(null)}
              onSave={saveNew}
            />
          </>
        )}
      </DraggableModal>
    </Stack>
  )
}
