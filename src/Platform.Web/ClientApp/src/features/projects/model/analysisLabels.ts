import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { AnalysisKey } from './analysis'

function numbered(...items: string[]) {
  return items.map((item, index) => `${index + 1}. ${item}`).join('\n')
}

export function useAnalysisLabels() {
  const text = useBilingualText()
  const groups = {
    C: 'Coach',
    '6': text('理清要素', 'Key facts'),
    '3': text('趋赢力', 'Competitive edge'),
    '1': text('决定力', 'Decision-maker support'),
    S: 'Strategy',
  }
  const fields: Record<AnalysisKey, { title: string; guide: string; goal: string; placeholder?: string }> = {
    coach: {
      title: text('高质量教练', 'Trusted coach'),
      guide: numbered(
        text('谁是我们的客户关系教练（客户内部知情人）或价值匹配教练（外部顾问）？',
          'Who is our coach: a well-informed customer contact or an external adviser who matches our offer to customer needs?'),
        text('教练在决策链中是信息枢纽还是边缘角色？能接触最高决策者吗？',
          'Is the coach a key source in the decision chain or on the sidelines? Can they reach the final decision-makers?'),
        text('哪些信息已通过正式记录、文件或另一位知情人交叉核实？哪些还待确认？',
          'What have we cross-checked against official records, documents or a second source? What remains unverified?'),
        text('我们提供了哪些专业支持？教练为什么愿意持续协助？',
          'What expertise have we shared? Why does the coach keep helping us?'),
      ),
      goal: text('是否已找到可靠的客户内部联系人和能指导我们赢单的教练？',
        'Do we have a reliable contact inside the customer organization and a coach who can help us win?'),
    },
    process: {
      title: text('项目流程', 'Procurement process'),
      guide: numbered(
        text('项目处于需求发起、建设规划、招采还是运维使用阶段？下一步由谁在何时审批或签字？',
          'Is the project at initiation, planning, procurement or operations? Who signs off next, and when?'),
        text('采购方式（公开招标、竞争性谈判或询价）和定标规则（价格、技术、商务权重）定了吗？对我方有利吗？',
          'Are the method (open tender, competitive negotiation or quotations) and the weights for price, technical merit and terms set? Do they favor us?'),
        text('资金来自财政拨款、客户自筹、专项债还是第三方投资？目前是已列入预算、已上会、待批还是已到账？',
          'What is the funding source: government grants, customer funds, special-purpose bonds or outside investment? Is it budgeted, under review, pending approval or available?'),
        text('哪些信息有文件或会议纪要佐证？哪些只是听说？',
          'What do documents or meeting minutes confirm? What is hearsay?'),
      ),
      goal: numbered(
        text('是否清楚谁提出和确认需求、谁评估方案、谁审批？',
          'Do we know who raises and confirms needs, evaluates proposals and grants approval?'),
        text('是否明确需求论证完成和审批通过的时间？',
          'Do we know when the requirements review and approval will be complete?'),
        text('是否已核实资金到位情况？', 'Have we verified whether funds are available?'),
      ),
    },
    needs: {
      title: text('项目需求', 'Project needs'),
      guide: numbered(
        text('客户为什么立项？要解决谁的什么问题，期望何时见效？',
          'Why did the customer start this project? Whose problem will it solve, and when do they expect results?'),
        text('显性需求有哪些？功能、标准和规模分别是什么？',
          'What features, standards and scale has the customer specified?'),
        text('有哪些隐性需求？决策层更在意业绩、考核、责任转移还是平稳运行？',
          'What unstated goals drive decision-makers: visible results, performance targets, shifting responsibility or smooth operations?'),
      ),
      goal: text('是否清楚立项原因、要解决的人员或业务问题，以及客户期望的目标和效果？',
        'Do we understand the rationale, the people or business issues involved and the results the customer expects?'),
    },
    decisionChain: {
      title: text('决策链', 'Decision chain'),
      guide: numbered(
        text('完整决策链上有哪些人？按决策顺序列出姓名，不只写部门。',
          'Who is in the full decision chain? List people in order, not just departments.'),
        text('每个人看重财务、技术、关系还是业务？对我方的认可度如何（-1 反对至 3 同盟）？依据是什么？',
          'Does each person prioritize finances, technology, relationships or business needs? Rate their support from -1 (opposed) to 3 (ally) and explain why.'),
        text('我方在客户各层级都有对口人员，还是只靠销售单线联系？',
          'Do we have a counterpart for each level, or is sales our only point of contact?'),
      ),
      goal: numbered(
        text('是否清楚决策链上每个人做决定的理由？', 'Do we know what drives each person’s decision?'),
        text('我方是否在每个层级都安排了对口人员？', 'Have we assigned a counterpart at every level?'),
      ),
    },
    recognition: {
      title: text('技术认可', 'Technical acceptance'),
      guide: numbered(
        text('工程师、主任、分管领导和主要负责人如何评价我方方案？谁主动引荐高层、反馈进展、安排并协助测试，或在邮件、纪要中明确认可？',
          'How do engineers, department heads, supervising executives and top leaders view our solution? Who offered senior introductions, shared updates, organized and helped run tests or endorsed it in writing?'),
        text('概念验证（POC）排名第几？测试用例是否主要围绕我方方案？',
          'How did we rank in the proof of concept (POC)? Did most test cases focus on our solution?'),
        text('最高决策者是否看过复杂功能演示、在样板点深入交流过，或查阅过技术优势清单？',
          'Have final decision-makers seen a demo of complex features, held in-depth talks at a reference site or reviewed our list of technical strengths?'),
      ),
      goal: text('关键决策人是否普遍认为我方方案最能创造价值？他们具体认可哪些价值？',
        'Do key decision-makers generally see our solution as delivering the most value? Which benefits do they recognize?'),
    },
    competitors: {
      title: text('竞争对手', 'Competitors'),
      guide: numbered(
        text('哪些厂商参与竞争？各自争取多大份额？还有谁可能中途加入？',
          'Which vendors are competing, and what share does each want? Who else might enter late?'),
        text('各对手的优势是什么？客户高层、中层和一线人员分别怎么看他们？',
          'Where is each rival strong? How do customer executives, managers and frontline staff view them?'),
        text('谁可能低价竞标？对方与客户哪些人联系紧密？我们能否通过正式渠道向客户说明方案价值？',
          'Who might bid low? Which customer contacts are close to them? Can we explain our value to the customer through official channels?'),
      ),
      goal: numbered(
        text('是否清楚客户方哪些人支持或反对各家竞争对手？',
          'Do we know which customer stakeholders support or oppose each rival?'),
        text('是否已分析各对手的优势、劣势、机会和威胁（SWOT）？',
          'Have we assessed each rival’s strengths, weaknesses, opportunities and threats (SWOT)?'),
      ),
    },
    partners: {
      title: text('合作伙伴', 'Partners'),
      guide: numbered(
        text('已知哪些渠道参与？各自支持哪个品牌？',
          'Which channel partners are involved, and which brands do they back?'),
        text('各渠道想做投标主体、供货商或总集成商，还是只求保障利润？',
          'Does each partner want to bid, supply products, lead integration or simply secure a margin?'),
        text('各渠道与客户高层、中层和一线的哪些人有联系？关系多紧密？最高决策者认可的渠道是否与我方合作？',
          'Who does each partner know at executive, management and frontline levels? How close are they? Do partners trusted by the final decision-makers work with us?'),
      ),
      goal: text('是否已明确哪些伙伴有望帮助赢单，并确认他们得到客户支持？',
        'Have we identified partners who can help us win and confirmed the customer backs them?'),
    },
    relationship: {
      title: text('关系', 'Relationships'),
      guide: numbered(
        text('技术、采购和使用部门的关键人分别有多认可我方价值？哪些言行能佐证？',
          'How much value do technical leads, buyers and key users see in our offer? What have they said or done to show it?'),
        text('谁主动安排工作、公开表示认可、引荐高层，或参加我方组织的参观和研讨？',
          'Who has volunteered to coordinate work, endorsed us publicly, introduced us to executives or joined our site visits and workshops?'),
        text('我方在哪个层级的关系最薄弱？会带来哪些风险？',
          'At which level are our relationships weakest? What risks does that create?'),
      ),
      goal: text('技术、采购和使用部门的关键人是否主动协助策划和推进项目，如接听电话、接待拜访、协调交流或分享公开的竞品信息？',
        'Do technical leads, buyers and key users help plan and carry out the project by taking calls, hosting visits, arranging discussions or sharing public competitor information?'),
    },
    technology: {
      title: text('技术', 'Technology'),
      guide: numbered(
        text('测试用例、立项方案和采购文件分别采用了谁的技术标准？',
          'Whose technical standards do the test cases, project proposal and procurement documents each use?'),
        text('哪些必备项或加分项体现了我方技术优势？由谁提出、经什么程序采纳？',
          'Which mandatory or bonus criteria reflect our technical strengths? Who proposed them, and how were they adopted?'),
        text('尚未采纳的技术建议对应哪些实际需求？可在哪个节点向谁正式提交？',
          'Which customer needs do our outstanding proposals address? When and to whom can we formally submit them?'),
      ),
      goal: numbered(
        text('各项标准是否采纳了我方提出且符合客户需求的技术要求？',
          'Do the standards include our proposed requirements that meet customer needs?'),
        text('我方独有的技术优势是否体现在必备项或加分项中？',
          'Do mandatory or bonus criteria reflect our distinctive technical strengths?'),
      ),
    },
    business: {
      title: text('商务', 'Commercial terms'),
      guide: numbered(
        text('对照招标文件，我方在技术和商务上各有哪些优劣势？评分规则和价格权重对我方有利吗？',
          'Where are we strong or weak against the technical and commercial terms? Do the scoring rules and price weighting favor us?'),
        text('客户的技术代表、采购代表和评标专家给过哪些正式反馈？有哪些官方答疑渠道？',
          'What feedback is on record from the customer’s technical team, buyers and bid evaluators? Where can we submit formal questions?'),
        text('遇到质疑时，客户能否按规定协助核实和澄清事实？',
          'If challenged, can the customer help verify and clarify the facts under the applicable rules?'),
      ),
      goal: numbered(
        text('评分规则是否匹配我方优势？', 'Do the scoring rules reward our strengths?'),
        text('客户代表和评标专家的正式反馈是否明确认可我方方案？',
          'Does official feedback from customer representatives and evaluators clearly endorse our solution?'),
      ),
    },
    decision: {
      title: text('项目决定力', 'Final decision-maker support'),
      guide: numbered(
        text('最高决策者有哪几位？各自对我方的态度是反对、中立、支持、同盟还是排他？',
          'Who has the final say? Is each person opposed, neutral, supportive, an ally or committed exclusively to us?'),
        text('有无会议决议、邮件批复、资源投入或未选用竞品的正式记录，能证明他们支持我方？',
          'Do meeting resolutions, email approvals, resource commitments or documented decisions against alternatives show their support?'),
        text('有哪些正式渠道可以接触最高决策者？何时能安排双方高层会面？',
          'How can we reach the final decision-makers through official channels? When can executives from both sides meet?'),
      ),
      goal: text('最高决策者是否已按程序选定我方或主动协助规划项目？其认可的渠道是否与我方合作？',
        'Have the final decision-makers formally selected us or helped plan the project? Are their preferred partners working with us?'),
    },
    risks: {
      title: text('风险', 'Risks'),
      guide: numbered(
        text('逐项核对 C、6、3、1。每个未达成项或未知项会带来什么风险？按竞争、时间、资金、流程、技术归类。',
          'Review C, 6, 3 and 1. What risk does each unmet or unknown item pose? Group risks by competition, timing, funding, process or technology.'),
        text('当前最大风险是什么？涉及资金、流程或技术风险的，列为高风险项目。持续跟踪哪些信号才能确认风险解除？',
          'What is the biggest risk? Treat projects with funding, process or technical risks as high risk. What signs will you track to confirm resolution?'),
        text('若主要风险是时间或竞争，列为冲刺项目。赢单策略和下一步计划是什么？',
          'If timing or competition is the main risk, prioritize a sprint to close the deal. What is the win strategy, and what are the next steps?'),
      ),
      goal: text('是否已评估价格分占比高、客户不重视技术、对手低价竞标等商务风险？',
        'Have we assessed commercial risks such as heavy price weighting, low customer interest in technology and low bids from rivals?'),
      placeholder: text('结合六要素和趋赢力，列出可能阻碍目标达成的风险及其影响。',
        'Review the key facts and our competitive edge. List risks to the goal and their impact.'),
    },
    strategy: {
      title: text('赢单策略', 'Win strategy'),
      guide: numbered(
        text('客户会选择我们吗？愿意为我方方案支付更高的价格吗？怎样才能做到？',
          'Will the customer choose us? Will they pay a premium for our solution? How can we make that happen?'),
        text('用一句话概括策略：在技术、关系或商务上，如何扬长避短，突出对手欠缺的价值？',
          'In one sentence, how will we play to our strengths, offset our weaknesses and stand out where rivals fall short on technology, relationships or terms?'),
        text('除了中标，还要实现哪些效果、利润和影响力目标？什么价值能支撑溢价赢单？',
          'Beyond winning, what results, profit and influence do we want? What value justifies a premium?'),
        text('要争取一位还是多位关键人的认可？分别是谁？',
          'Do we need support from one key person or several? Who are they?'),
      ),
      goal: numbered(
        text('是否以适度投入维持技术认可和客户关系，满足投标资格，并依据 ATB 评审制定有竞争力的报价？',
          'Have we maintained technical acceptance and customer ties without overinvesting, qualified to bid and set a competitive price based on the ATB review?'),
        text('是否已从公开资料了解客户代表和第三方专家的构成，并备齐主观评分项的佐证，力争领先、至少不落后？',
          'Have we checked public information on customer and external evaluator roles and prepared evidence to lead or at least match rivals on judgment-based criteria?'),
      ),
      placeholder: text('针对项目风险，写明靠哪些优势、采取什么行动来赢得高价值订单。',
        'Describe the strengths and actions needed to address risks and win a high-value deal.'),
    },
    nextPlan: {
      title: text('下一步计划', 'Next steps'),
      guide: numbered(
        text('谁在何时做什么？写明预期成果，如拿到确认函或口头承诺，而不只写“拜访”。大项目请标明 ATI、ATB 评审节点。',
          'Who will do what by when? Specify a result, such as written confirmation or a verbal commitment, not just a visit. Mark ATI and ATB reviews for large projects.'),
        text('每项行动落实哪条策略、消除哪个风险？',
          'Which strategy does each action implement, and which risk does it resolve?'),
        text('哪些行动需要组长、区域或公司层面出面？分别在什么时候？',
          'Which actions need the team lead, regional office or company leadership, and when?'),
      ),
      goal: numbered(
        text('是否已与渠道伙伴通过正式答疑核实评标细则，备好现场说明和佐证材料？',
          'Have we confirmed the scoring details with partners through formal Q&A and prepared explanations and evidence for the evaluation?'),
        text('是否已提前与总部核算投标成本、明确报价底线，确保报价有竞争力？',
          'Have we reviewed bid costs and agreed on a price floor with headquarters in advance to keep our offer competitive?'),
        text('是否已确认客户的品牌偏好，与关键人沟通并完成双方高层互访，就合作达成共识？',
          'Have we confirmed the customer’s brand preferences, consulted key people and agreed on cooperation through mutual executive visits?'),
      ),
      placeholder: text('按 SMART 原则把策略拆成里程碑，写明责任人、完成时间和可衡量的成果。',
        'Turn the strategy into SMART milestones with owners, deadlines and measurable results.'),
    },
  }
  return { groups, fields }
}
