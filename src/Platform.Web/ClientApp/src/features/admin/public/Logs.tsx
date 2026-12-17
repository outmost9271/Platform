import {
  ActionIcon,
  Badge,
  Group,
  Loader,
  ScrollArea,
  SegmentedControl,
  Stack,
  Table,
  Text,
  rem,
  useMantineTheme,
} from '@mantine/core'
import { mdiArrowLeftBold, mdiArrowRightBold } from '@mdi/js'
import { Icon } from '@mdi/react'
import * as signalR from '@microsoft/signalr'
import dayjs from 'dayjs'
import { FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { BusinessTable, RecordDialog, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { withAdminPage } from '../components/AdminPage'
import { WithAdminTab } from '../components/WithAdminTab'
import { adminAccessDenied, useAdminReadOptions } from '../hooks/useAdminReadOptions'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { readPhase } from '@Shared/utils/readPhase'
import { useLanguage } from '@Shared/i18n/I18n'
import { TaskStatusColorMap } from '../model/taskStatus'
import api, { LogMessageModel } from '@Api'
import tableClasses from '@Shared/styles/Table.module.css'
import adminTable from '../AdminListTable.module.css'

const ITEM_COUNT_PER_PAGE = 50
// Align the first line of the preview with the default md badge.
const LOG_LINE_HEIGHT = 20

enum LogLevel {
  Info = 'Information',
  Warn = 'Warning',
  Error = 'Error',
  All = 'All',
}

const Logs: FC = () => {
  const [level, setLevel] = useState(LogLevel.Info)
  const [activePage, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string>()
  const theme = useMantineTheme()

  // realtime logs buffered on top of the fetched page, kept in state so it is
  // not read from a mutable ref during render
  const [newLogs, setNewLogs] = useState<LogMessageModel[]>([])

  const { t } = useTranslation()
  const { locale } = useLanguage()
  const viewport = useRef<HTMLDivElement>(null)

  const options = useAdminReadOptions(() => {
    setSelectedId(undefined)
    setNewLogs([])
  })
  // The endpoint has no total. Look ahead by one without advancing the cursor or displaying that row.
  const { data, error, isValidating, mutate } = api.admin.useAdminLogs(
    { level, count: ITEM_COUNT_PER_PAGE + 1, skip: (activePage - 1) * ITEM_COUNT_PER_PAGE },
    options
  )
  const denied = adminAccessDenied(error)
  const logs = denied ? undefined : data?.slice(0, ITEM_COUNT_PER_PAGE)
  const hasNext = !denied && !!data && data.length > ITEM_COUNT_PER_PAGE

  const changePage = (page: number) => {
    if (page === 1) setNewLogs([])
    setPage(page)
    viewport.current?.scrollTo({ top: 0, behavior: 'instant' })
  }

  useEffect(() => {
    if (denied) return
    const connection = new signalR.HubConnectionBuilder()
      .withUrl('/hub/admin')
      .withHubProtocol(new signalR.JsonHubProtocol())
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.None)
      .build()

    connection.serverTimeoutInMilliseconds = 60 * 1000 * 60 * 24

    connection.on('ReceivedLog', (message: LogMessageModel) => {
      setNewLogs((prev) => [message, ...prev].slice(0, ITEM_COUNT_PER_PAGE))
    })

    void connection.start().catch(console.error)

    return () => {
      connection.off('ReceivedLog')
      connection.stop().catch((err) => {
        console.error(err)
      })
    }
  }, [denied])

  const levels = new Map([
    [LogLevel.Info, { label: t('admin.label.logs.info'), color: 'gray' }],
    [LogLevel.Warn, { label: t('admin.label.logs.warning'), color: 'orange' }],
    [LogLevel.Error, { label: t('admin.label.logs.error'), color: 'red' }],
    ['Fatal', { label: t('admin.label.logs.fatal'), color: 'red' }],
  ])
  const renderLevel = (value: LogMessageModel['level']) => {
    const info = levels.get(value ?? '')
    const color = info?.color ?? 'gray'
    return (
      <Badge
        variant="light"
        color={color}
        c={`light-dark(var(--mantine-color-${color}-9), var(--mantine-color-${color}-3))`}
        display="grid"
        tt="none"
      >
        {info?.label ?? (value || '—')}
      </Badge>
    )
  }

  const renderStatus = (status: LogMessageModel['status']) => status ? (
    <Badge display="grid" color={TaskStatusColorMap.get(status) ?? 'gray'}>{status}</Badge>
  ) : '—'

  // The endpoint has no ids. Reuse the row key so live inserts cannot shift the open detail to another log.
  const occurrences = new Map<string, number>()
  const rowKey = (item: LogMessageModel) => {
    const key = JSON.stringify(item)
    const count = occurrences.get(key) ?? 0
    occurrences.set(key, count + 1)
    return `${key}@${count}`
  }
  const fetched = new Set(logs?.map((item) => JSON.stringify(item)))
  const liveRows = !denied && activePage === 1 ? newLogs.filter((item) => !fetched.has(JSON.stringify(item))) : []
  const entries = [...liveRows, ...(logs ?? [])]
    .filter((item) => level === LogLevel.All || item.level === level)
    .map((item) => ({ id: rowKey(item), item }))
  const selected = entries.find(({ id }) => id === selectedId)?.item
  if (selectedId && !selected) setSelectedId(undefined)
  const rows = entries.map(({ id, item }, i) => {
    const time = item.time == null ? '—' : dayjs(item.time).locale(locale).format('SL HH:mm:ss')
    return (
      <Table.Tr
        key={id}
        style={{ verticalAlign: 'top', lineHeight: rem(LOG_LINE_HEIGHT) }}
        className={i === 0 && item === liveRows[0] ? tableClasses.fade : undefined}
      >
        <Table.Td c="dimmed">
          <TableTrigger aria-label={`${t('admin.label.logs.expand')} · ${time} · ${item.msg?.slice(0, 64) || '—'}`}
            onClick={() => setSelectedId(id)} style={{ display: 'block', lineHeight: 'inherit' }}>
            <Text span display="block" ff="monospace" size="xs" lh="inherit" truncate>{time}</Text>
          </TableTrigger>
        </Table.Td>
        <Table.Td>{renderLevel(item.level)}</Table.Td>
        <Table.Td>
          <Text ff="monospace" size="sm" fw={500} lh="inherit" truncate>
            {item.ip || ''}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text ff="monospace" size="sm" fw="bold" lh="inherit" truncate>
            {item.name || ''}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm" lh="inherit" lineClamp={2} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {item.msg || '—'}
          </Text>
        </Table.Td>
        <Table.Td ff="monospace">{renderStatus(item.status)}</Table.Td>
      </Table.Tr>
    )
  })

  const phase = readPhase({ hasData: !!logs, empty: rows.length === 0, error, validating: isValidating })

  return (
    <WithAdminTab>
      <Stack className={adminTable.viewport} gap="md" mih={320}>
        <WorkspaceToolbar
          actions={
            <Group gap="xs" wrap="nowrap">
              <ActionIcon
                aria-label={t('common.pagination.previous')}
                size="var(--app-toolbar-field-size)"
                disabled={activePage <= 1}
                onClick={() => changePage(activePage - 1)}
              >
                <Icon path={mdiArrowLeftBold} size={0.85} />
              </ActionIcon>
              <Text fw="bold" size="sm">{activePage}</Text>
              <ActionIcon
                aria-label={t('common.pagination.next')}
                size="var(--app-toolbar-field-size)"
                disabled={!hasNext}
                onClick={() => changePage(activePage + 1)}
              >
                <Icon path={mdiArrowRightBold} size={0.85} />
              </ActionIcon>
            </Group>
          }
        >
          <SegmentedControl
            aria-label={t('admin.label.logs.level')}
            color={theme.primaryColor}
            autoContrast
            value={level}
            h="var(--app-toolbar-field-size)"
            onChange={(value) => {
              setLevel(value as LogLevel)
              // reset to the first page whenever the filter changes
              changePage(1)
            }}
            data={Object.values(LogLevel).map((value) => ({
              value,
              label: levels.get(value)?.label ?? t('admin.label.logs.all'),
            }))}
          />
        </WorkspaceToolbar>
        <ScrollArea
          flex={1}
          mih={0}
          viewportRef={viewport}
          classNames={{ content: adminTable.tableContent, viewport: adminTable.tableViewport }}
          offsetScrollbars="present"
          scrollbarSize={5}
        >
          <BusinessTable variant="clickable" layout="fixed" miw={860} stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col" w="10rem">{t('common.label.time')}</Table.Th>
                <Table.Th scope="col" w="7rem">{t('admin.label.logs.level')}</Table.Th>
                <Table.Th scope="col" w="9rem">{t('common.label.ip')}</Table.Th>
                <Table.Th scope="col" w="8rem">{t('common.label.user')}</Table.Th>
                <Table.Th scope="col">{t('admin.label.logs.message')}</Table.Th>
                <Table.Th scope="col" w="9rem">{t('admin.label.logs.status')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {error && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <RetryNotice loading={isValidating} onRetry={() => void mutate()} retryLabel={t('common.button.retry')}>
                      {t('admin.notification.logs.fetch_failed')}
                    </RetryNotice>
                  </Table.Td>
                </Table.Tr>
              )}
              {rows}
              {rows.length === 0 && phase === 'pending' && (
                <Table.Tr>
                  <Table.Td colSpan={6} ta="center">
                    <PendingRegion minHeight={72}><Loader size="sm" /></PendingRegion>
                  </Table.Td>
                </Table.Tr>
              )}
              {logs && rows.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={6}><Empty appearance="compact" /></Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </BusinessTable>
        </ScrollArea>
      </Stack>
      {selected && (
        <RecordDialog
          title={t('admin.tab.logs')}
          onClose={() => setSelectedId(undefined)}
          fields={[
            {
              label: t('common.label.time'),
              value: selected.time == null ? '—' : dayjs(selected.time).locale(locale).format('L HH:mm:ss'),
            },
            { label: t('admin.label.logs.level'), value: renderLevel(selected.level) },
            { label: t('common.label.ip'), value: selected.ip || '—' },
            { label: t('common.label.user'), value: selected.name || '—' },
            { label: t('admin.label.logs.status'), value: renderStatus(selected.status) },
          ]}
        >
          <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{selected.msg || '—'}</Text>
        </RecordDialog>
      )}
    </WithAdminTab>
  )
}

export default withAdminPage(Logs)
