import {
  ActionIcon,
  Badge,
  Group,
  Paper,
  ScrollArea,
  SegmentedControl,
  Skeleton,
  Table,
  Text,
  useMantineTheme,
} from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiArrowLeftBold, mdiArrowRightBold, mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import * as signalR from '@microsoft/signalr'
import cx from 'clsx'
import dayjs from 'dayjs'
import { FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AdminPage } from '@Components/admin/AdminPage'
import { handleAxiosError } from '@Utils/ApiHelper'
import { useLanguage } from '@Utils/I18n'
import { TaskStatusColorMap } from '@Utils/Shared'
import api, { LogMessageModel, TaskStatus } from '@Api'
import tableClasses from '@Styles/Table.module.css'

const ITEM_COUNT_PER_PAGE = 50

enum LogLevel {
  Info = 'Information',
  Warn = 'Warning',
  Error = 'Error',
  All = 'All',
}

const Logs: FC = () => {
  const [level, setLevel] = useState(LogLevel.Info)
  const [activePage, setPage] = useState(1)
  const theme = useMantineTheme()

  // realtime logs buffered on top of the fetched page, kept in state so it is
  // not read from a mutable ref during render
  const [newLogs, setNewLogs] = useState<LogMessageModel[]>([])

  const { t } = useTranslation()
  const { locale } = useLanguage()
  const viewport = useRef<HTMLDivElement>(null)

  const { data: logs, isLoading } = api.admin.useAdminLogs(
    { level, count: ITEM_COUNT_PER_PAGE, skip: (activePage - 1) * ITEM_COUNT_PER_PAGE },
    {
      refreshInterval: 0,
      keepPreviousData: false,
      shouldRetryOnError: false,
      onError: async (err) =>
        showNotification({
          color: 'red',
          title: t('admin.notification.logs.fetch_failed'),
          message: await handleAxiosError(err),
          icon: <Icon path={mdiClose} size={1} />,
        }),
    }
  )

  const changePage = (page: number) => {
    if (page === 1) setNewLogs([])
    setPage(page)
    viewport.current?.scrollTo({ top: 0, behavior: 'instant' })
  }

  useEffect(() => {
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
      connection.stop().catch((err) => {
        console.error(err)
      })
    }
  }, [])

  const fetched = new Set(logs?.map((item) => JSON.stringify(item)))
  const liveRows = activePage === 1 ? newLogs.filter((item) => !fetched.has(JSON.stringify(item))) : []
  const rows = [...liveRows, ...(logs ?? [])]
    .filter((item) => level === 'All' || item.level === level)
    .map((item, i) => (
      <Table.Tr
        key={`${item.time}@${i}`}
        className={cx({
          [tableClasses.fade]: i === 0 && liveRows.length > 0 && item === liveRows[0],
        })}
      >
        <Table.Td className={tableClasses.time}>
          <Badge size="sm" color="indigo" fullWidth>
            {dayjs(item.time).locale(locale).format('SL HH:mm:ss')}
          </Badge>
        </Table.Td>
        <Table.Td>
          <Text ff="monospace" size="sm" fw={500} className={tableClasses.overflow}>
            {item.ip || ''}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text ff="monospace" size="sm" fw="bold" className={tableClasses.overflow}>
            {item.name || ''}
          </Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm" className={tableClasses.overflow}>
            {item.msg || ''}
          </Text>
        </Table.Td>
        <Table.Td ff="monospace">
          {item.status && (
            <Badge size="sm" color={TaskStatusColorMap.get(item.status as TaskStatus) ?? 'gray'}>
              {item.status}
            </Badge>
          )}
        </Table.Td>
      </Table.Tr>
    ))

  return (
    <AdminPage
      head={
        <>
          <SegmentedControl
            color={theme.primaryColor}
            value={level}
            bg="transparent"
            onChange={(value) => {
              setLevel(value as LogLevel)
              // reset to the first page whenever the filter changes
              changePage(1)
            }}
            data={Object.entries(LogLevel).map((role) => ({
              value: role[1],
              label: role[0],
            }))}
          />
          <Group justify="right">
            <ActionIcon
              aria-label={t('common.pagination.previous')}
              size="lg"
              disabled={activePage <= 1}
              onClick={() => changePage(activePage - 1)}
            >
              <Icon path={mdiArrowLeftBold} size={1} />
            </ActionIcon>
            <Text fw="bold" size="sm">
              {activePage}
            </Text>
            <ActionIcon
              aria-label={t('common.pagination.next')}
              size="lg"
              disabled={!logs || logs.length < ITEM_COUNT_PER_PAGE}
              onClick={() => changePage(activePage + 1)}
            >
              <Icon path={mdiArrowRightBold} size={1} />
            </ActionIcon>
          </Group>
        </>
      }
    >
      <Paper shadow="md" p="md" w="100%">
        <ScrollArea viewportRef={viewport} offsetScrollbars scrollbarSize={4} h="calc(100vh - 190px)">
          <Table className={cx(tableClasses.table, tableClasses.fixed)}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w="7rem">{t('common.label.time')}</Table.Th>
                <Table.Th w="9rem">{t('common.label.ip')}</Table.Th>
                <Table.Th w="7rem">{t('common.label.user')}</Table.Th>
                <Table.Th w="100%">{t('admin.label.logs.message')}</Table.Th>
                <Table.Th w="6rem">{t('admin.label.logs.status')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows}
              {isLoading && !logs && rows.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Skeleton animate={false} h={72} aria-busy="true" />
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      </Paper>
    </AdminPage>
  )
}

export default Logs
