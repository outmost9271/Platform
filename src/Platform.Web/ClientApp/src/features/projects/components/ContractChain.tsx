import { Badge, Button, Group, Radio, Stack, Table, Text, TextInput, Title } from '@mantine/core'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { channelOptionsUrl, type ChannelOption } from '@Features/partners/public/channelOptions'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { formatMoney } from '@Shared/utils/currency'
import type { BidDraft, BidReport } from '../model/bidDraft'
import { chainRoles, channelLimit, dealError, editDeal, removeChannel, type DealField } from '../model/contractChain'
import { projectChoices } from '../model/workflow'
import styles from './BidDesk.module.css'

export function useQuoteChannels(canRead: boolean, editable: boolean) {
  const enabled = canRead && editable
  const request = useSWR(enabled ? channelOptionsUrl : null, loadModule<ChannelOption[]>, {
    revalidateOnMount: true, keepPreviousData: false, dedupingInterval: 0, shouldRetryOnError: false,
  })
  const available = enabled && !request.error ? request.data : undefined
  const ids = useMemo(() => available && new Set(available.map(item => item.id)), [available])
  return {
    canRead: canRead && !isResourceUnavailable(request.error), available, ids,
    blocked: enabled && !available, loading: request.isLoading, failed: enabled && !!request.error,
    retry: () => { if (enabled) void request.mutate() },
  }
}
export type QuoteChannels = ReturnType<typeof useQuoteChannels>

interface ChainProps {
  draft: BidDraft
  change?: (draft: BidDraft) => void
  report: BidReport
  attempted: boolean
  customer: string
  channels: QuoteChannels
}

const money = (amount: number | null) => amount === null ? '—' : formatMoney(amount)

// Keep unfinished decimals and signed values while typing. On blur, display the actual result rounded from cents.
function DealInput({ label, field, value, error, onChange }: {
  label: string; field: DealField; value: string; error?: string; onChange: (raw: string) => void
}) {
  const [typing, setTyping] = useState<string>()
  return <TextInput aria-label={label} inputMode="decimal" value={typing ?? value} placeholder="—"
    classNames={{ input: styles.numeric, error: styles.pricingError }} rightSection={field === 'margin' ? '%' : undefined}
    error={error} data-bid-invalid={error ? '' : undefined} onBlur={() => setTyping(undefined)}
    onChange={event => { setTyping(event.currentTarget.value); onChange(event.currentTarget.value) }} />
}

export function ContractChain({ draft, change, report, attempted, customer, channels }: ChainProps) {
  const text = useBilingualText()
  const winnerGroup = useId()
  const lastChannel = useRef<HTMLTableCellElement>(null)
  const canChoose = !!change && channels.canRead
  const { partners, winningTier } = draft
  const levels = [{ purchase: report.costTotal, sale: report.total, profit: report.profit }, ...report.chain]
  const roles = Object.entries(chainRoles).map(([value, en]) => ({ value, label: text(value, en) }))
  const tierLabel = (i: number) => {
    if (!i) return text('我司出货', 'Our company')
    if (i === partners.length) return text('与客户签约', 'Customer contract')
    return text(`${['一', '二', '三', '四'][i]}级渠道`, `Tier ${i + 1} reseller`)
  }
  const channel = text('渠道', 'Reseller')
  const winner = text('中标方', 'Winner')
  const roleLabel = text('角色分工', 'Roles')
  const fields: [DealField, string][] = [
    ['amount', text('成交金额', 'Sale')], ['profit', text('毛利金额', 'Gross profit')], ['margin', text('毛利率', 'Gross margin')],
  ]
  function add() {
    if (!change || !canChoose || partners.length >= channelLimit) return
    change({ ...draft, partners: [...partners, { channelId: '', name: '', amount: '', roles: [] }] })
    requestAnimationFrame(() => lastChannel.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus())
  }

  return <Stack gap="sm">
    <Group justify="space-between">
      <Title order={2} fz="var(--app-section-title-size)">{text('合同链与利润分配', 'Contract chain and profit')}</Title>
      {canChoose && <Button type="button" variant="light" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
        disabled={partners.length >= channelLimit || channels.blocked || !channels.available?.length} onClick={add}>{text('新增渠道', 'Add reseller')}</Button>}
    </Group>
    {channels.failed && <RetryNotice retryLabel={text('重新加载渠道', 'Reload resellers')} loading={channels.loading} onRetry={channels.retry}>
      {channels.canRead ? text('渠道档案加载失败。', 'Could not load resellers.')
        : text('渠道访问权限已变化，请刷新项目。', 'Channel access changed. Refresh the project.')}
    </RetryNotice>}
    {canChoose && channels.available?.length === 0 && <Text size="sm" c="dimmed" role="status">
      {text('暂无可选渠道，请先在渠道管理中建档。', 'Create a reseller in the channel directory first.')}
    </Text>}
    {change && <Text size="sm" c="dimmed">{text(
      '成交金额、毛利金额和毛利率可任选一项填写。调整我司行会按整单总价重新分摊；下游以上一行成交金额为成本，最多添加 4 家渠道。',
      'Edit any one of the three figures. Changing our sale reallocates the quote total. Each reseller uses the previous sale as cost. Up to 4 resellers.')}</Text>}
    <div className={table.wide}>
      <BusinessTable layout="fixed" tabularNums aria-label={text('利润分配', 'Profit allocation')} horizontalSpacing="xs" className={styles.chain}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="10%">{text('签约层级', 'Contract tier')}</Table.Th>
          <Table.Th scope="col" w="21%">{channel}</Table.Th>
          <Table.Th scope="col">{roleLabel}</Table.Th>
          <Table.Th scope="col" ta="center" w="4.8rem">{winner}</Table.Th>
          {fields.map(([field, label]) => <Table.Th key={field} scope="col" ta="end" w={field === 'margin' ? '11%' : '14%'}>{label}</Table.Th>)}
          {canChoose && partners.length > 0 && <Table.Th scope="col" ta="center" w="4rem">{text('操作', 'Actions')}</Table.Th>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{levels.map((level, i) => {
          const partner = partners[i - 1]
          const selected = partner ? partner.roles : draft.companyRoles
          const tier = tierLabel(i)
          const errors = attempted && partner ? report.chain[i - 1].errors : {}
          const choices = partner && canChoose ? projectChoices(
            channels.available?.filter(item => !partners.some((row, index) => index !== i - 1 && row.channelId === item.id)),
            partner.channelId ? [{ id: partner.channelId, fullName: partner.name ?? '' }] : [], text('已失效', 'Unavailable'),
          ) : null
          const selectedName = choices?.data.find(item => item.value === partner.channelId)?.label ?? partner?.name
          const channelError = partner && choices?.invalid ? report.chain[i - 1].errors.channelId : errors.channelId
          const issue = partner ? partner.issue : draft.companyIssue
          const update = (patch: Partial<typeof partner>) => change?.({ ...draft, partners: partners.with(i - 1, { ...partner, ...patch }) })
          // A target can be entered before all materials are classified and ready for allocation.
          const target = !partner && !issue && draft.pricing.mode === 'total' ? draft.pricing.total : ''
          const values = {
            amount: level.sale?.toFixed(2) ?? target, profit: level.profit?.amount.toFixed(2) ?? '', margin: level.profit?.margin.slice(0, -1) ?? '',
          }
          return <Table.Tr key={i}>
            <Table.Td className={table.primary} fw={600}>{tier}</Table.Td>
            <Table.Td data-label={channel} ref={i === partners.length ? lastChannel : undefined}>
              {!partner ? text('我司', 'Our company') : !channels.canRead ? text('无查看权限', 'Restricted') : !choices ? partner.name :
                <AppSelect aria-label={`${tier} · ${channel}`} title={selectedName ?? undefined} searchable required allowDeselect={false}
                  data={choices.data} value={partner.channelId || null} disabled={channels.blocked} loading={channels.loading}
                  comboboxProps={{ width: '22rem', position: 'bottom-start' }} openOnFocus={false}
                  placeholder={text('搜索并选择渠道', 'Search resellers')} nothingFoundMessage={text('无匹配的可选渠道', 'No available matches')}
                  error={channelError} data-bid-invalid={channelError ? '' : undefined}
                  onChange={id => {
                    if (!id || !channels.ids?.has(id)) return
                    const [option] = choices.select([id])
                    if (option) update({ channelId: option.id, name: option.fullName })
                  }} />}
            </Table.Td>
            <Table.Td data-label={roleLabel} className={table.full}>{change ?
              <AppMultiSelect aria-label={`${tier} · ${roleLabel}`} data={roles} value={selected} required={!!partner}
                placeholder={selected.length ? undefined : text('请选择', 'Select roles')} error={errors.roles}
                data-bid-invalid={errors.roles ? '' : undefined} onChange={next => partner ? update({ roles: next }) : change({ ...draft, companyRoles: next })} />
              : selected.map(role => text(role, chainRoles[role])).join(text('、', ', ')) || '—'}</Table.Td>
            <Table.Td data-label={winner} ta="center">{change ?
              <Radio name={winnerGroup} value={String(i)} checked={winningTier === i} aria-label={`${tier} · ${winner}`}
                w="fit-content" mx="auto" onChange={() => change({ ...draft, winningTier: i })} />
              : winningTier === i ? <Badge variant="light">{text('中标', 'Won')}</Badge> : '—'}</Table.Td>
            {fields.map(([field, label]) => {
              const invalid = issue?.field === field
              const error = invalid ? dealError(issue, text) : !issue && field === 'amount' ? errors.amount : undefined
              return <Table.Td key={field} data-label={label} ta="end" data-loss={field !== 'amount' && level.profit && level.profit.amount < 0}>
                {change ? <DealInput field={field} label={`${tier} · ${label}`} error={error} value={invalid ? issue.raw : values[field]}
                  onChange={raw => change(editDeal(draft, i, field, raw, level))} />
                  : field === 'amount' ? money(level.sale) : field === 'profit' ? money(level.profit?.amount ?? null) : level.profit?.margin ?? '—'}
              </Table.Td>
            })}
            {canChoose && change && partners.length > 0 && <Table.Td ta="center">{partner && <ConfirmRowAction action="delete"
              label={text(`删除第 ${i} 家渠道`, `Remove reseller ${i}`)} onConfirm={() => change(removeChannel(draft, i))}
              message={text(`确认删除「${selectedName || tier}」？后续层级的毛利将重新计算。${winningTier === i ? '中标方将改为我司。' : ''}`,
                `Remove ${selectedName || tier}? Downstream profit will be recalculated.${winningTier === i ? ' Our company will become the winner.' : ''}`)} />}</Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
    <Group justify="space-between" gap="sm">
      <Text size="sm" c="dimmed">{text('最终客户：', 'End customer: ')}{customer}</Text>
      <Text size="sm">{text('客户成交价（含税）', 'End price incl. tax')}　<strong>{money(levels[partners.length].sale)}</strong></Text>
    </Group>
  </Stack>
}
