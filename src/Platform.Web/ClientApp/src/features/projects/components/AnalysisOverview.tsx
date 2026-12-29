import { Badge, Group, RingProgress, Stack, Text, Tooltip } from '@mantine/core'
import { mdiArrowRight, mdiCheck, mdiInformationOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { ProjectDetail, ProjectMetadata } from '../api/projectApi'
import { analysisRings, winOutlook, type AnalysisKey } from '../model/analysis'
import { formatOpportunityAmount, getStageName, useProjectLabels, useStageText } from '../model/projectLabels'
import { projectQuotes } from '../model/workflow'
import { ProjectSource } from './ProjectSource'
import css from './ProjectAnalysis.module.css'

export function AnalysisScore({ goals }: { goals: readonly AnalysisKey[] }) {
  const text = useBilingualText()
  const { score, level } = winOutlook(goals)
  const explanation = text('W 表示项目决定力，F 为关系、技术、商务的达成项数。1W 且至少 2F 为高赢率，0W 且不足 2F 为低赢率，其余为中赢率。仅作项目判断，不代表实际成交率。',
    'W is decision power. F counts relationships, technology and commercial terms. High: 1W and at least 2F. Low: 0W and fewer than 2F. Otherwise medium. This is an assessment, not an observed rate.')
  return <Group gap="xs" wrap="nowrap" aria-live="polite" aria-atomic="true">
    <Tooltip label={explanation} multiline w={320} events={{ hover: true, focus: true, touch: true }}>
      <span tabIndex={0} className={css.help} aria-label={text('赢率计算说明', 'Win assessment rules')} aria-description={explanation}>
        <Icon path={mdiInformationOutline} size={0.8} aria-hidden />
      </span>
    </Tooltip>
    <Badge size="lg" color={{ high: 'teal', medium: 'orange', low: 'red' }[level]}>
      {{ high: text('高赢率', 'High'), medium: text('中赢率', 'Medium'), low: text('低赢率', 'Low') }[level]}
    </Badge>
    <Text size="sm">{text('得分：', 'Score: ')}<b className={css.score}>{score}</b></Text>
  </Group>
}

function AnalysisRings({ goals }: { goals: AnalysisKey[] }) {
  const text = useBilingualText()
  const titles = [text('教练', 'Coach'), text('最高决策人', 'Key decision maker'), text('策略', 'Strategy')]
  const labels = {
    partners: text('合作伙伴', 'Partners'), process: text('流程', 'Process'), needs: text('需求', 'Needs'),
    decisionChain: text('决策链', 'Decision chain'), recognition: text('技术认可', 'Acceptance'), competitors: text('竞争对手', 'Rivals'),
    relationship: text('关系', 'Relations'), technology: text('技术', 'Technology'), business: text('商务', 'Terms'),
    risks: text('风险', 'Risks'), strategy: text('赢单策略', 'Win strategy'), nextPlan: text('下步计划', 'Next steps'),
  }
  const centers = [['C', 'Coach'], [text('最高', 'Decision'), text('决策人', 'maker')], ['S', 'Strategy']]
  const state = (done: boolean) => done ? text('已达成', 'Achieved') : text('未达成', 'Not achieved')
  return <div className={css.rings} role="group" aria-label={text('目标达成情况', 'Goal progress')}>
    {analysisRings.map(({ center, segments }, index) => {
      const met = center ? goals.includes(center) : segments.every(key => goals.includes(key))
      const parts = segments.map((key, i) => ({ key, done: goals.includes(key), angle: 2 * Math.PI * (i + 0.5) / segments.length }))
      return <Fragment key={index}>
        {index > 0 && <Icon path={mdiArrowRight} size={1.08} className={css.arrow} aria-hidden />}
        <div className={css.orbit} data-ring={center ?? 'strategy'} role="img" aria-label={[`${titles[index]}: ${state(met)}`,
          ...parts.map(({ key, done }) => `${labels[key]}: ${state(done)}`)].join(' · ')}>
          <RingProgress size={224} thickness={32} sectionGap={2} startAngle={271} rootColor="transparent" transitionDuration={160}
            sections={parts.map(({ done }) => ({ value: 100 / parts.length, color: done ? 'var(--ring-fill)' : 'var(--ring-track)' }))}
            label={<div className={css.center} data-met={met}>{centers[index].map(line => <span key={line}>{line}</span>)}</div>} />
          {parts.map(({ key, done, angle }) => {
            // Align each label with its sector's bisector; wide labels at the sides extend outwards.
            const x = Math.sin(angle), y = -Math.cos(angle)
            const side = Math.abs(x) > 0.8
            return <span key={key} className={css.ringLabel} data-met={done} style={{
              left: `${50 + (side ? Math.sign(x) * 41 : x * 50)}%`, top: `${50 + y * (side ? 43 : 50)}%`,
              transform: `translate(${side ? x > 0 ? 0 : -100 : -50}%, -50%)`,
            }}>
              {done && <Icon path={mdiCheck} size={0.6} aria-hidden />}{labels[key]}
            </span>
          })}
        </div>
      </Fragment>
    })}
  </div>
}

export function AnalysisOverview({ goals, project, meta }: { goals: AnalysisKey[]; project: ProjectDetail; meta: ProjectMetadata }) {
  const text = useBilingualText()
  const stageText = useStageText()
  const { statusLabel } = useProjectLabels()
  const { approved, latestSaved } = projectQuotes(project.content.quotes)
  const products = Array.from(new Set((approved ?? latestSaved)?.lines.map(line => line.product.trim()).filter(Boolean)))
  return <Stack gap="sm">
    <AnalysisRings goals={goals} />
    <div className={css.facts} role="group" aria-label={text('项目基本信息', 'Project information')}>
      <div>{text('客户：', 'Customer: ')}<strong>{project.customerName}</strong></div>
      <div>{meta.canReadChannels && project.channels ? <>{text('渠道：', 'Channels: ')}<strong>{project.channels.map(c => c.fullName).join(text('、', ', ')) || '—'}</strong></> :
        <>{text('负责销售：', 'Owner: ')}<strong>{project.ownerName}</strong></>}</div>
      <Badge color={project.projectStatus === 'highRisk' ? 'red' : 'orange'} size="lg">{statusLabel(project)}</Badge>
      <div>{text('预算或资金情况：', 'Budget / funding: ')}<strong>{project.content.budget || '—'}</strong></div>
      <div>{text('商机金额：', 'Opportunity: ')}<strong>{formatOpportunityAmount(project.opportunityAmount)}</strong></div>
      <Badge size="lg">{stageText(getStageName(meta.stages, project.stage, text('已完结', 'Closed')))}</Badge>
      <Group gap="xs" className={css.products}>
        {approved ? text('生效报价产品：', 'Products on approved quote: ') : text('最近报价产品：', 'Products on latest quote: ')}
        {products.length ? products.map(name => <Badge key={name} size="lg" tt="none">{name}</Badge>) : '—'}
      </Group>
      <ProjectSource project={project} />
    </div>
  </Stack>
}
