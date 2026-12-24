using Platform.Web.Features.SalesProjects.Models;

internal static partial class Workbench
{
    private sealed record Opportunity(string Title, string Need, string Scope, string Acceptance, string ProjectType = "initialContact");

    private static readonly Opportunity[] Portfolio = [
        new("接入网分区改造", "办公与生产设备处于同一广播域。", "按业务拆分接入网络，配置跨区白名单。", "访客终端无法直接访问生产设备。"),
        new("会议中心音视频更新", "远端参会人员听不清后排发言。", "重布拾音点，增加回声消除。", "满座时远端能听清各排发言。"),
        new("无线漫游优化", "移动终端跨楼层频繁重新登录。", "统一漫游策略并补齐楼梯间覆盖。", "跨楼层通话不中断。", "under100k"),
        new("业务数据分级备份", "关键文件与普通资料共用保留策略。", "分级设置副本和保留周期。", "按指定时间点恢复核心目录。"),
        new("弱电间环境监测", "漏水和高温告警依赖人工巡查。", "安装温湿度和水浸探头，接入值班平台。", "异常在一分钟内通知值班员。", "under100k"),
        new("门禁联动升级", "人员调岗后门禁授权更新不及时。", "对接人事变动与门禁权限。", "离岗卡片当日失效。"),
        new("统一身份接入", "多个内部系统维护独立账号。", "统一登录入口，分批迁移账号。", "停用账号不能重新登录任一接入系统。"),
        new("分支双链路保障", "主线路维护期间远端无法办公。", "增加备用出口并定期巡检。", "断开主线路后业务自动恢复。"),
        new("核心数据库扩容", "月结时磁盘队列持续积压。", "增加高速存储并调整数据分布。", "结账任务在规定窗口内完成。"),
        new("文件协作平台", "不同部门持有多份同名文件。", "统一版本管理，按岗位分配共享权限。", "误覆盖文件可恢复上一版本。"),
        new("机房供电整改", "单路配电检修影响关键设备。", "双路供电并加装分路电表。", "逐路断电时关键业务无中断。"),
        new("终端资产盘点", "设备领用记录与在线终端不一致。", "按使用人和位置建立资产清单。", "新增设备次日出现在盘点报表。", "under100k"),
        new("远程运维接入", "外协访问授权缺少到期控制。", "按工单审批，自动回收临时权限。", "到期会话自动结束并保留记录。"),
        new("业务连续性演练", "应急预案缺少跨部门验证。", "隔离环境恢复核心服务并演练切换。", "演练记录包含各环节耗时和回退结论。"),
        new("机柜布线整治", "配线架标签与实际端口不一致。", "分柜整理跳线和端口对照图。", "现场抽检端口均可查到对应设备。", "under100k"),
        new("视频存储扩建", "新增摄像头后录像保留天数不足。", "增加归档节点并按区域分层保存。", "指定区域保留完整九十天录像。"),
        new("运维服务台整合", "故障经多个入口重复上报。", "统一受理和升级路径并配置时限。", "电话和在线报障均可查询办理进度。"),
        new("应用交付优化", "高峰期应用登录等待时间长。", "增加负载分担并调整会话策略。", "单节点维护期间仍可正常登录。"),
        new("机房设备维保续签", "多批设备保修日期不一致。", "按设备清单统一续保并前置备件。", "每台设备均可查询响应等级和截止日期。", "renewal"),
        new("邮件归档平台", "合同附件散落在个人邮箱。", "集中归档并建立授权检索流程。", "经授权可按合同编号调阅附件。"),
        new("服务器资源整合", "旧主机利用率低且维保成本高。", "按资源负载迁移业务并退役老设备。", "迁移后保留原访问地址和定时任务。"),
        new("出口带宽治理", "批量同步挤占视频会议带宽。", "按时段分配带宽并保障实时业务。", "繁忙时段会议无明显卡顿。"),
        new("园区网络可视化", "故障定位需要逐台查阅日志。", "汇总设备拓扑和端口状态。", "从告警可直接定位机柜与端口。"),
        new("桌面云接入扩建", "外地办公点缺少统一的终端环境。", "扩充桌面资源池及远程接入许可。", "高峰同时登录时仍可正常打开业务软件。")
    ];

    private enum AnalysisProgress { NotStarted, Research, Evaluation, Negotiation, Confirmed }

    // 分析独立于项目流程。只写已录入的要素，不按阶段、报价或结果反推达成情况。
    private static Dictionary<string, SalesAnalysisItemInput> AnalysisItems(Client client, string title, string need,
        string criterion, AnalysisProgress progress)
    {
        var coach = client.Contact.Name;
        var buyer = client.Buyer.Name;
        var items = new Dictionary<string, SalesAnalysisItemInput> {
            ["coach"] = new($"{coach}熟悉现场情况，愿意协调业务部门反馈。", progress != AnalysisProgress.Research),
            ["needs"] = new($"{title}：{need}", progress != AnalysisProgress.Research),
            ["risks"] = new("多部门共用维护窗口，需为业务高峰预留回退时间。", progress == AnalysisProgress.Confirmed),
            ["nextPlan"] = new($"与{buyer}核对交付清单、验收节点和付款条件。", progress == AnalysisProgress.Confirmed)
        };
        if (progress == AnalysisProgress.Research) return items;

        var negotiated = progress is AnalysisProgress.Negotiation or AnalysisProgress.Confirmed;
        var confirmed = progress == AnalysisProgress.Confirmed;
        items["process"] = new("使用部门提报，信息部门评审，采购汇总后提交财务会签。", true);
        items["decisionChain"] = new($"{coach}牵头技术评审，{buyer}提交比选意见，分管负责人签批。", negotiated);
        items["recognition"] = new($"现场将按以下标准核对效果：{criterion}", negotiated);
        items["relationship"] = new($"{coach}已安排技术组和一线使用人员共同参加评审。", true);
        items["technology"] = new("分批切换并保留原有接入方式，维护窗口比整体替换更短。", negotiated);
        if (!negotiated) {
            items["strategy"] = new($"先现场验证{title}的关键指标，再与使用部门确定交付边界。", false);
            items["nextPlan"] = new($"请{coach}组织技术评审，逐项核对验收要求：{criterion}", false);
            return items;
        }

        items["competitors"] = new("原服务商熟悉现场，需对比异地响应和备件调度能力。", confirmed);
        items["partners"] = new($"{client.Channels[0].FullName}负责现场协调，双方共同复核实施范围。", true);
        items["business"] = new(confirmed ? "分期验收与付款条款已确认。" : "采购仍在比较分期付款和一次结算的成本。", confirmed);
        items["decision"] = new("分管负责人确认以业务连续性和现场保障能力作为主要评选依据。", true);
        items["strategy"] = new($"围绕{client.Alias}的维护窗口安排现场核验，附同类项目的交付记录。", true);
        return items;
    }

    private static readonly (string Text, string Next)[] ProjectNotes = [
        ("已收到部门需求，确认了现有环境和受影响的业务范围。", "请对方提供现场清单，安排首次沟通。"),
        ("现场逐项核对后发现两处配置和原始记录不一致，已更新台账。", "和技术组确认兼容范围。"),
        ("使用部门希望减少停机时间，建议先在一个区域完成首批实施。", "补充分批实施的资源投入。"),
        ("已把现有设备可复用部分单列，客户同意按增量核算费用。", "核实原厂供货周期和维保期限。"),
        ("与运维核实了夜间进场条件，周末可安排两名值班人员配合。", "发送变更清单及应急联系人。"),
        ("部门评审提出保留原有访问方式，方案已补充过渡安排。", "约技术负责人复核修改内容。"),
        ("商务沟通明确了付款节点，采购要求把服务费单列。", "更新费用明细并请内部复核。"),
        ("对方回传了实施范围确认单，暂不包含外地分支。", "整理交付资料目录。"),
        ("客户要求在每个环节保留操作记录，已补充验收表。", "核对签字人与材料提交时间。"),
        ("信息部已确认技术条款，采购正在汇总各方意见。", "确认下一轮商务会议时间。"),
        ("已按最新清单回复采购问询，明确服务期和响应时限。", "跟进审批结论并同步项目组。")
    ];
}
