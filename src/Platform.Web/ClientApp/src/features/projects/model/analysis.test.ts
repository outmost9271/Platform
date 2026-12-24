import { describe, expect, it } from 'vitest'
import { analysisAnswer, analysisChanged, analysisDraft, analysisRings, analysisSections, analysisSummary, winOutlook, type AnalysisKey } from './analysis'

const achieved = { text: '有明确依据', achieved: true }

describe('C631S 项目分析', () => {
  it('独立统计 14 项的录入与达成，空白不计入，清空后重填不会恢复勾选', () => {
    const draft = analysisDraft({ coach: achieved, process: { text: '尚待核实', achieved: false }, needs: { text: '  ', achieved: true } })
    expect(Object.keys(draft)).toHaveLength(14)
    expect(analysisSummary(draft)).toEqual({ total: 14, entered: 2, achieved: 1, score: '0W0F', level: 'low', goals: ['coach'] })
    const cleared = analysisAnswer('\n ', draft.coach.achieved)
    expect(analysisAnswer('重填', cleared.achieved).achieved).toBe(false)
  })

  it('三组表和三环逐项对应，两个环心分别代表教练和决定力', () => {
    const sections = analysisSections.map(groups => groups.flatMap<AnalysisKey>(group => group.keys))
    expect(sections.map(keys => keys.length)).toEqual([7, 4, 3])
    expect(analysisRings.map(ring => ring.center)).toEqual(['coach', 'decision', null])
    analysisRings.forEach(({ center, segments }, index) => {
      const keys = center ? [center, ...segments] : [...segments]
      expect(keys.toSorted()).toEqual(sections[index].toSorted())
    })
  })

  it('全部八种得分均按决定力及趋赢力分档，重复达成和其他要素不参与分档', () => {
    const strengths: AnalysisKey[] = ['relationship', 'technology', 'business']
    for (const w of [0, 1]) {
      for (let f = 0; f <= 3; f++) {
        const goals: AnalysisKey[] = ['coach', 'risks', 'recognition', ...strengths.slice(0, f)]
        if (w) goals.push('decision')
        expect(winOutlook([...goals, ...goals])).toEqual({ score: `${w}W${f}F`, level: [
          ['low', 'low', 'medium', 'medium'], ['medium', 'medium', 'high', 'high'],
        ][w][f] })
      }
    }
  })

  it('只有决定力计 W，关系、技术、商务分别计 F；技术认可不等于技术趋赢力', () => {
    const draft = analysisDraft({ recognition: achieved, business: achieved, relationship: achieved, nextPlan: achieved })
    expect(analysisSummary(draft)).toMatchObject({ entered: 4, achieved: 4, score: '0W2F' })
    draft.decision = achieved
    expect(analysisSummary(draft).score).toBe('1W2F')
    draft.technology = achieved
    expect(analysisSummary(draft).score).toBe('1W3F')
  })

  it('草稿和保存只提交内容与达成，跨维度修改后还原不拦截离开', () => {
    const saved = { coach: { ...achieved, updatedAt: '2026-12-10T02:00:00Z', updatedByName: '销售' } }
    const draft = analysisDraft(saved)
    expect(draft.coach).toEqual(achieved)
    draft.coach.achieved = false
    expect(analysisChanged(draft, saved)).toBe(true)
    draft.risks.text = '  预算未批复  '
    expect(analysisDraft(draft).risks.text).toBe('预算未批复')
    draft.coach.achieved = true
    draft.risks.text = ' '
    expect(analysisChanged(draft, saved)).toBe(false)
  })
})
