import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { AnalysisKey } from './analysis'

export function useAnalysisLabels() {
  const text = useBilingualText()
  const groups = { C: 'C Coach', 6: text('6 理清要素', '6 Key facts'), 3: '3', 1: '1' }
  const fields: Record<AnalysisKey, { title: string; guide: string }> = {
    coach: {
      title: text('高质量教练', 'Trusted coach'),
      guide: text('谁能提供可靠的项目情报？他与我方是什么关系，能帮我们核实哪些判断？',
        'Who can provide reliable information? How do they know us and which assumptions can they verify?'),
    },
    process: {
      title: text('项目流程', 'Procurement process'),
      guide: text('从需求发起、建设规划到招采和运维，客户有哪些关键节点？招标方式、定标原则和资金来源是什么？',
        'What are the milestones from planning to procurement and operations? How will the customer fund, tender and award the contract?'),
    },
    needs: {
      title: text('项目需求', 'Project needs'),
      guide: text('客户为什么立项，要实现什么目标？核心需求如何拆分，资金如何分配？',
        'Why is the customer investing? What outcomes do they expect, and how are requirements and funds allocated?'),
    },
    decisionChain: {
      title: text('决策链', 'Decision chain'),
      guide: text('谁参与决策？各自关注什么、影响谁？我方目前能直接接触哪些关键人？',
        'Who influences the decision, what matters to each person and who can we reach directly?'),
    },
    recognition: {
      title: text('技术认可', 'Technical acceptance'),
      guide: text('关键人如何评价我方技术和方案？有哪些测试或交流反馈？还有哪些疑虑？',
        'How do key people view our technology? What feedback have we received from discussions or tests, and what concerns remain?'),
    },
    competitors: {
      title: text('竞争对手', 'Competitors'),
      guide: text('主要对手有哪些优势和弱点？客户对各家的态度是反对、中立、支持、同盟还是排他？',
        'Where is each competitor strong or weak? Is the customer opposed, neutral, supportive, allied or exclusive?'),
    },
    partners: {
      title: text('合作伙伴', 'Partners'),
      guide: text('有哪些可合作的伙伴或渠道？各自能提供什么资源？单独或组合参与时，赢单机会如何？',
        'Which partners or channels can help? What resources do they bring, and how do our chances compare with each alone or in combination?'),
    },
    relationship: {
      title: text('客户关系', 'Customer relationships'),
      guide: text('技术、采购和使用部门的关键人是否认可我方价值？与对手相比，谁更支持我们，谁还需要争取？',
        'Do technical, procurement and user representatives value our offer? Who backs us over competitors, and whose support do we still need?'),
    },
    technology: {
      title: text('技术方案', 'Technical solution'),
      guide: text('测试用例、立项方案和采购文件采纳了哪些我方技术标准？这些标准带来了什么竞争优势？',
        'Which of our standards were adopted in tests, proposals and procurement documents? How do they distinguish us?'),
    },
    business: {
      title: text('商务策略', 'Commercial strategy'),
      guide: text('招标文件中的技术和商务条款对我方是否有利？甲方技术、采购代表及评标专家如何评价我方？',
        'Which technical and commercial terms favor us? How do the customer’s technical and purchasing teams and bid evaluators view our offer?'),
    },
    decision: {
      title: text('赢单目标', 'Win objective'),
      guide: text('赢单需要获得哪些决策者的支持？谁有最终决定权，他们对我方的态度和判断依据是什么？',
        'Whose support do we need to win? Who has the final say, and how do we know their position?'),
    },
    risks: {
      title: text('项目风险', 'Project risks'),
      guide: text('结合六项要素和趋赢力，哪些风险会影响赢单？逐项说明可能性、影响及处理优先级。',
        'Considering the key facts and our competitive edge, what could cost us the deal? Describe likelihood, impact and priority.'),
    },
    strategy: {
      title: text('策略', 'Strategy'),
      guide: text('在关系、技术和商务上如何发挥优势、规避短板、应对对手弱点？预期达到什么效果、利润或影响力？',
        'How can we use our strengths and address gaps in relationships, technology and terms? What outcome, profit or impact do we expect?'),
    },
    nextPlan: {
      title: text('下一步计划', 'Next steps'),
      guide: text('将策略拆成具体行动和里程碑。谁在什么时间做什么？每个节点需要交付什么成果？',
        'Break the strategy into actions and milestones. Who will do what, by when, and what result is expected at each milestone?'),
    },
  }
  return { groups, fields }
}
