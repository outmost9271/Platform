import { Button, Group, Progress, SegmentedControl, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import {
  mdiAlertCircleOutline, mdiCashMinus, mdiChartLine, mdiFileCheckOutline, mdiInformationOutline,
  mdiPercentOutline, mdiReceiptTextOutline, mdiTarget,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { DistributionRing, MetricLabel } from '@Shared/ui/MetricDisplay'
import { projectResultColors } from '../public/customerRecords'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import { useProjectLabels } from '../model/projectLabels'
import { boardDrill, financials, rateText, type BoardOptions, type Dimension, type ProfitBasis, type ProjectBoardData, type ProjectGroup } from '../model/projectBoard'
import type { ProjectFilters } from '../model/projectFilters'
import { ProjectBreakdown } from './ProjectBreakdown'
import css from './ProjectBoard.module.css'

interface Props {
  data: ProjectBoardData
  steps: string[]
  results: Record<string, string>
  filters: ProjectFilters
  options: BoardOptions
  setOptions: (options: BoardOptions) => void
  showList: (filters: ProjectFilters) => void
}

function Metric({ icon, label, value, children, negative }: {
  icon: string; label: string; value: ReactNode; children: ReactNode; negative?: boolean
}) {
  return <div>
    <dt><MetricLabel icon={icon}>{label}</MetricLabel></dt>
    <dd className={css.value} data-negative={negative}>{value}</dd>
    <dd className={css.note}>{children}</dd>
  </div>
}

export function ProjectBoard({ data, steps, results, filters, options, setOptions, showList }: Props) {
  const text = useBilingualText()
  const { statuses, types } = useProjectLabels()
  const { unit, basis, dimension } = options
  const [explaining, setExplaining] = useState(false)
  const m = data.summary
  const { paired, eligible: count, amount, cost, profit, margin } = financials(m, basis)
  const contracts = basis === 'contracts'
  const money = (value: number | null) => value === null ? '—' : unit === 'yuan' ? formatMoney(value)
    : <span title={formatMoney(value)}>{wanNumber(value, 'fixed2')}</span>
  const projects = (n: number) => text(`${n} 个项目`, `${n} projects`)
  const labels: Partial<Record<Dimension, Record<string, string>>> = { results, statuses, types }
  function label(dimension: Dimension, group: ProjectGroup) {
    return dimension === 'stages' ? steps[Number(group.key)] : labels[dimension]?.[group.key] ?? group.label
  }
  function drill(dimension: Dimension, group: ProjectGroup) {
    const next = group.metrics.count && boardDrill(filters, dimension, group.key)
    return next ? () => showList(next) : undefined
  }
  const countAndAmount = text('项目数 / 商机金额', 'Projects / Opportunity value')
  const title = text('项目看板', 'Project dashboard')
  return <Stack component="section" aria-label={title} className={css.board} gap="lg">
    <Stack gap="xs">
      <Group gap="sm">
        <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
        <Text size="sm" c="dimmed">{text(`${m.count} 个项目 · ${m.customerCount} 家客户 · ${data.owners.length} 位销售`,
          `${m.count} projects · ${m.customerCount} customers · ${data.owners.length} owners`)}</Text>
        <Group ms="auto" gap="sm">
          <Button size="compact-sm" variant="subtle" aria-haspopup="dialog" onClick={() => setExplaining(true)}
            leftSection={<Icon path={mdiInformationOutline} size={0.72} aria-hidden />}>{text('统计口径', 'Definitions')}</Button>
          <SegmentedControl<ProfitBasis> size="xs" aria-label={text('毛利口径', 'Profit basis')} value={basis} onChange={next => setOptions({ ...options, basis: next })}
            data={[{ value: 'contracts', label: text('合同毛利', 'Contract profit') }, { value: 'quotes', label: text('报价毛利', 'Quote profit') }]} />
          <SegmentedControl<'wan' | 'yuan'> size="xs" aria-label={text('金额单位', 'Currency unit')} value={unit} onChange={next => setOptions({ ...options, unit: next })}
            data={[{ value: 'wan', label: text('万元', '10k CNY') }, { value: 'yuan', label: text('元', 'CNY') }]} />
        </Group>
      </Group>
      <dl className={css.summary} data-unit={unit}>
        <Metric icon={mdiTarget} label={text('商机金额', 'Opportunity value')} value={money(m.opportunityAmount)}>
          {text('进行中 ', 'Open ')}{money(m.openAmount)}
        </Metric>
        <Metric icon={mdiReceiptTextOutline} label={text('生效报价金额', 'Approved quotes')} value={money(m.approvedAmount)}>
          {text(`已生效 ${m.approvedCount} 项 · 有报价 ${m.quotedCount} 项`, `${m.approvedCount} approved · ${m.quotedCount} quoted`)}
        </Metric>
        <Metric icon={mdiFileCheckOutline} label={text('合同金额', 'Contract value')} value={money(m.contractAmount)}>
          {text(`赢单且报价生效 ${m.contractCount} 项`, `${m.contractCount} wins with an approved quote`)}
        </Metric>
        <Metric icon={mdiCashMinus} label={contracts ? text('合同成本', 'Contract cost') : text('报价成本', 'Quote cost')} value={money(cost)}>
          {text(`取自 ${paired} 张生效报价`, `From ${paired} approved quotes`)}
        </Metric>
        <Metric icon={mdiChartLine} label={text('毛利金额', 'Gross profit')} negative={profit !== null && profit < 0} value={money(profit)}>
          {contracts ? text('按赢单合同计算', 'Won contracts') : text('按生效报价计算', 'Approved quotes')}
        </Metric>
        <Metric icon={mdiPercentOutline} label={text('毛利率', 'Gross margin')} negative={margin !== null && margin < 0} value={rateText(margin)}>
          {text('计入金额 ', 'Basis ')}{money(amount)}
        </Metric>
      </dl>
      {(paired < count || m.contractCount < m.won) && <Group gap={6} role="status" wrap="nowrap" className={css.notice}>
        <Icon path={mdiAlertCircleOutline} size={0.75} aria-hidden />
        <Text size="sm">
          {m.contractCount < m.won && text(`${m.won - m.contractCount} 个赢单项目无生效报价，未计入合同金额。`,
            `${m.won - m.contractCount} wins without approved quotes excluded from contract value. `)}
          {paired < count && text(`${count - paired} 张生效报价未计入毛利和毛利率。`,
            `${count - paired} approved quotes excluded from profit and margin.`)}
        </Text>
      </Group>}
    </Stack>
    <div className={css.charts}>
      <section>
        <Group justify="space-between" mb="xs" gap="xs">
          <Group gap="xs"><Title order={3} size="md">{text('项目结果', 'Outcomes')}</Title>
            <Text size="sm">{text('赢单率 ', 'Win rate ')}<strong>{rateText(m.winRate)}</strong></Text></Group>
          <Text size="xs" c="dimmed">{countAndAmount}</Text>
        </Group>
        <div className={css.outcomes}>
          <DistributionRing label={text('项目总数', 'Projects')} value={String(m.count)}
            sections={data.results.map(({ key, metrics }) => ({
              color: projectResultColors[key], value: m.count ? metrics.count * 100 / m.count : 0,
            }))} />
          <div>{data.results.map(row => {
            const open = drill('results', row)
            return <UnstyledButton type="button" key={row.key} className={css.outcome} disabled={!open} onClick={open}>
              <span className={css.legend}><i style={{ background: projectResultColors[row.key] }} />{label('results', row)}</span>
              <strong>{row.metrics.count}</strong><span>{money(row.metrics.opportunityAmount)}</span>
            </UnstyledButton>
          })}</div>
        </div>
      </section>
      <section>
        <Group justify="space-between" mb="xs"><Title order={3} size="md">{text('阶段分布', 'Stage distribution')}</Title>
          <Text size="xs" c="dimmed">{countAndAmount}</Text></Group>
        {data.stages.map(row => {
          const open = drill('stages', row)
          return <UnstyledButton type="button" key={row.key} className={css.stage} disabled={!open} onClick={open}>
            <span>{label('stages', row)}</span>
            <Progress aria-hidden size={6} color="var(--app-measure)" value={m.count ? row.metrics.count * 100 / m.count : 0} bg="var(--app-hairline)" />
            <strong>{row.metrics.count}</strong><span>{money(row.metrics.opportunityAmount)}</span>
          </UnstyledButton>
        })}
      </section>
      <section>
        <Group justify="space-between" mb="xs"><Title order={3} size="md">{text('重点关注', 'Needs attention')}</Title>
          <Text size="xs" c="dimmed">{data.today}</Text></Group>
        <dl className={css.watch}>
          <div><dt>{text('高风险商机', 'High risk')}</dt><dd>{projects(m.highRisk)}</dd><dd>{money(m.highRiskAmount)}</dd></div>
          <div><dt>{text('预签已逾期', 'Overdue signing')}</dt><dd>{projects(m.overdue)}</dd><dd>{money(m.overdueAmount)}</dd></div>
          <div><dt>{text('进行中未跟进', 'Open, never followed up')}</dt><dd>{projects(m.unfollowed)}</dd></div>
          <div><dt>{text('报价审批中', 'Pending approval')}</dt><dd>{projects(m.pending)}</dd></div>
          <div><dt>{text('负毛利合同', 'Loss-making contracts')}</dt><dd data-negative={m.negativeProfitCount > 0}>{projects(m.negativeProfitCount)}</dd></div>
        </dl>
      </section>
    </div>
    <ProjectBreakdown data={data} basis={basis} dimension={dimension} setDimension={next => setOptions({ ...options, dimension: next })}
      label={label} drill={drill} money={money} />
    <DraggableModal opened={explaining} size="lg" title={text('统计口径', 'Definitions')} onClose={() => setExplaining(false)}>
      <Stack gap="sm">
        <Text size="sm">{text('统计所有符合当前筛选的项目，不受列表分页影响。商机金额取项目登记值，客户按编号去重。预签月份按项目预签日期分组。',
          'All matching projects are counted, regardless of pagination. Opportunity amounts come from project records. Customers are distinct. Months refer to expected signing.')}</Text>
        <Text size="sm">{text('生效报价只取每个项目唯一、逐级通过且未撤回的含税报价。合同金额仅累计赢单项目的生效报价，不代表实际回款。两项有重叠，不能相加。',
          'An approved quote must be unique, fully approved and not withdrawn. Contract value includes only won projects with such quotes. These tax-inclusive figures overlap and do not represent collections.')}</Text>
        <Text size="sm">{text('合同毛利只统计赢单项目的生效报价，报价毛利统计全部生效报价。单张报价的毛利＝含税报价金额－本单含税成本。毛利率＝毛利合计÷计入的含税报价合计。没有可计算的项目显示「—」。',
          'Contract profit covers approved quotes on won projects only. Quote profit covers all approved quotes. Each quote contributes its tax-inclusive total less its own tax-inclusive cost. Margin is total profit divided by the sum of included quote totals. A dash means no projects qualify.')}</Text>
        <Text size="sm">{text('赢单率＝赢单数÷（赢单数＋输单数）。重点关注中的高风险、逾期和未跟进仅统计进行中项目，金额为商机金额。逾期指预签时间早于北京时间今天，未跟进指没有项目跟进记录。各项可能重叠。',
          'Win rate excludes open and invalid projects. Risk, overdue signing and missing follow-ups refer to open projects and opportunity values. Overdue means before today in Beijing. Attention groups may overlap.')}</Text>
      </Stack>
    </DraggableModal>
  </Stack>
}
