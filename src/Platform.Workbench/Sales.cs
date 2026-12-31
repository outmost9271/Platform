using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    // 原厂采购单价、我司销售单价分别给定。两种总价模式的销售单价留零，由计价规则分摊。
    private sealed record SalesMaterial(string Name, string Specification, decimal Quantity, string Unit, decimal CostPrice, decimal UnitPrice,
        int GroupKey = 1, string? Product = null, string TaxRate = "6%", string Remark = "", string Category = "service");
    private sealed record SalesOffer(string Status, string Note, List<SalesMaterial> Materials,
        string Review = "", string Decision = "", ProjectQuotePricing? Pricing = null, List<ProjectQuotePartner>? Partners = null);

    private static SalesProject[] AddSales(AppDbContext db, UserInfo[] people, Client[] clients,
        SalesApprovalConfiguration config, DateOnly today, Random random)
    {
        var standard = new ProjectApprovalRoute(Guid.NewGuid(), "销售报价会签",
            [new("销售主管复核", people[2].Id), new("商务终审", people[0].Id)]);
        var supervisor = new ProjectApprovalRoute(Guid.NewGuid(), "主管直报",
            [new("市场总监复核", people[1].Id), new("商务终审", people[0].Id)]);
        var direct = new ProjectApprovalRoute(Guid.NewGuid(), "直属项目会签",
            [new("销售主管复核", people[2].Id), new("市场总监终审", people[1].Id)]);
        var settings = SalesProjectRules.ApprovalSettings([standard, supervisor, direct], standard.Id,
            [new(people[2].Id, supervisor.Id), new(people[0].Id, direct.Id)]);
        config.Write(settings);
        config.Version++;

        var week = today.DayNumber - WeekOf(today).Start.DayNumber;
        var projects = new List<SalesProject>();
        var orders = new SyncRun {
            Rules = SyncRun.SalesOrders, Tenant = "workbench", Status = "succeeded", Trigger = "manual",
            StartedAt = Now, FinishedAt = Now, Message = "工作台虚构销售订单，未连接外部系统。"
        };
        db.Add(orders);
        var linkedProjectCount = 0;
        var qiaotong = db.Channels.Local.Single(c => c.FullName == "湖南桥桐系统集成有限公司");
        var senxu = db.Channels.Local.Single(c => c.FullName == "杭州森序数据技术有限公司");
        var gesong = db.Channels.Local.Single(c => c.FullName == "南京格嵩图文科技有限公司");
        static ProjectQuotePartner Partner(Channel channel, decimal amount, string[] roles) =>
            new(channel.Id, channel.FullName, amount, roles);
        var channelContacts = db.ChannelContacts.Local.Where(c => c.IsEmployed == true)
            .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id).ToLookup(c => c.ChannelId);
        DateOnly Ago(int days) => InYear(today.AddDays(-days));

        // 前四列依次为客户、负责人、当前业务阶段、排期基准日距今天数。已完结项目在完结日保存最后阶段资料。
        Add(0, 0, 1, 0, "访客无线网隔离", 68_000, "访客与员工仍共用无线网，前台希望扫码放行并自动到期。", "办公改造费暂列七万元。",
            criterion: "访客账号到期即断开，不能访问内部业务系统。", analysis: AnalysisProgress.Research,
            visit: (0, "前台确认日均接待四十人，高峰在上午。", "和网管核对现有控制器的授权余量。"),
            projectStatus: "sprint", projectType: "under100k", expectedSigningDate: today.AddDays(30),
            isImportant: true, isLowRisk: true);
        Add(1, 3, 1, week, "文件存储服务续签", 148_000, "共享盘剩余容量不足一成，续签时需为设计文档留出两年增量。", "服务预算十五万元，扩容另行核价。",
            criterion: "部门共享目录按月统计用量，容量不足时提前告警。", projectType: "renewal");
        Add(2, 6, 1, 8, "分支桌面远程支持", 96_000, "三处办事点没有常驻网管，需统一接听报障并派员上门。", "拟按每月八千元采购。",
            criterion: "各办事点通过同一入口报障并查询进度。", analysis: AnalysisProgress.NotStarted, contactsUnknown: true);

        Add(3, 4, 2, 5, "跨楼宇万兆互联", 226_000, "办公楼之间传输大文件时会挤占语音带宽。", "网络改造批复二十四万元。",
            "两路光纤分担流量，语音单独保障。", "物业同意使用两条不同的弱电井。", "跨楼双路上联，单路检修不中断通话。",
            visit: (3, "取回竣工图，北楼还有两对空闲纤芯。", "安排两端光功率复测。"), visitAuthor: people[0],
            projectStatus: "highRisk", analysis: AnalysisProgress.Research, isImportant: true);
        Add(4, 0, 2, 7, "异地备份接入", 186_000, "备份和业务主机同处一个机房，需在异地保留副本。", "容灾专项二十万元。",
            "首份全量离线迁移，之后夜间传增量。", "客户希望避开每日结算时段。", "次日开工前完成副本校验。",
            visit: (week, "网管提供了夜间带宽曲线，凌晨两点后有空余。", "按最近一周增量核算传输窗口。"),
            analysis: AnalysisProgress.Negotiation);
        Add(5, 5, 2, 2, "终端文件外发管控", 213_000, "需要限制敏感文档外发，同时允许授权人员临时共享。", "年度安全预算二十二万元。",
            "按文档密级触发审批并保留外发记录。", "业务部门接受先在财务组试行。", "审批通过后可限时下载，到期失效。",
            visit: (0, "财务组圈定了首批二十台终端。", "整理例外放行场景交法务确认。"));
        Add(6, 3, 2, 11, "多系统日志集中审计", 162_000, "不同系统的日志格式不一，定位异常登录耗时过长。", "拟从安全加固费列支十七万元。",
            "统一采集并关联账号和访问来源。", "运维组希望沿用现有告警渠道。", "按账号检索半年内的登录记录。");

        Add(21, 1, 3, 9, "运维操作集中审计", 142_000, "外协运维账号共用，需要记录操作人和会话。", "合规建设资金十五万元。",
            "统一运维入口并按工单授权。", "安全组认可按月抽查录像。", "外协操作全程留痕，可按账号回放。",
            visit: (8, "安全组补充了外协人员名单。", "约信息部核对审计范围。"));
        Add(8, 6, 3, 6, "移动办公安全接入", 132_000, "外勤人员需要从个人设备访问内部审批系统。", "移动办公专项十四万元。",
            "按身份开放单个应用，不直接接入内网。", "客户要求保留短信验证。", "离职账号当日停用全部接入权限。",
            visit: (week, "人事系统可提供停用通知接口。", "请集成方给出联调排期。"));
        Add(11, 4, 3, 10, "数据库恢复保障", 158_000, "希望缩短订单库故障后的恢复时间。", "备份软件及服务批复十六万元。",
            "日志连续归档，按季度进行恢复演练。", "财务要求纳入月末结账场景。", "指定时间点恢复不超过一小时。",
            visit: (8, "双方确定使用脱敏副本做验收。", "提交恢复耗时记录表。"));

        Add(9, 0, 4, 14, "核心交换设备维保", 116_000, "核心设备已过保，现场没有可用备件。", "维保预算十二万元已落实。",
            criterion: "本地备件前置，重大故障四小时内完成备件替换。",
            projectStatus: "committed", projectType: "renewal", expectedSigningDate: today.AddDays(14),
            analysis: AnalysisProgress.Confirmed,
            offers: [new("approved", "含年度维保和两处备件前置。", [new("核心设备原厂维保", "四小时备件保障", 4, "台年", 20520, 28500)],
                "备件调拨范围已确认。", "同意续签，按年结算。"),
                new("draft", "增加周末巡检，待确认服务窗口。", [new("核心设备原厂维保", "四小时备件保障及周末巡检", 4, "台年", 21456, 29800)])]);
        Add(10, 2, 4, 7, "虚拟化存储双活", 486_000, "两间机房的虚拟化集群依赖单套存储。", "基础设施专项五十万元。",
            "跨机房同步写入，第三节点负责仲裁。", "已同意提供独立仲裁位置。", "任一机房停电后业务可在另一侧接管。",
            visit: (week, "采购部要求把仲裁节点单列。", "核对授权范围后补发配置清单。"));
        Add(12, 5, 4, 4, "互联网出口防火墙更新", 268_000, "出口设备性能不足，开启流量检查后延时明显。", "安全设备采购限价二十八万元。",
            "双机热备，按应用识别并分配带宽。", "希望保留已有地址转换规则。", "开启检测后吞吐量不低于 2 Gbps。",
            visit: (0, "原厂完成了旧策略兼容性核对。", "把切换回退步骤补入技术响应。"),
            analysis: AnalysisProgress.Negotiation,
            offers: [new("withdrawn", "含双机切换，策略由客户迁移。", [new("出口防火墙", "含三年安全订阅", 2, "台", 92160, 128000, TaxRate: "13%", Category: "gateway")],
                "已核实设备规格。", "同意按客户自行迁移的范围报出。"),
                new("approved", "含双机切换和原有策略迁移。", [
                    new("出口防火墙", "双机热备", 2, "台", 93600, 0, 1, "出口安全", "13%", "含冗余电源", Category: "gateway"),
                    new("安全订阅", "威胁情报与特征库", 2, "套", 18000, 0, 2, "云端安全", "13%", "三年期", Category: "cloud"),
                    new("策略迁移", "切换、验证和回退保障", 1, "项", 14400, 0, 3, "交付服务")],
                    "订阅范围已确认。", "报价与交付安排均符合要求。", Pricing: new("categoryTotal", 208000, 40000, 16000, 0, new(0.72m, 0.6m, 0.9m)),
                    Partners: [Partner(qiaotong, 270000, ["商务推进"]), Partner(senxu, 279000, ["实施交付"])])]);

        Add(13, 0, 4, 1, "办公区高密无线扩容", 125_000.09m, "培训区同时接入人数增加，现有无线频繁掉线。", "综合布线与设备共十三万元。",
            "分区布点并调整射频功率。", "允许利用现有桥架走线。", "培训区可供三百人同时接入。",
            projectStatus: "sprint", projectType: "other", isLowRisk: true,
            offers: [new("draft", "含安装调优，复用现有控制器。", [
                new("高密无线接入点", "双频", 36, "台", 1785.60m, 2290.28m, 1, "无线网络设备", "13%", "吸顶安装", Category: "gateway"),
                new("供电交换机", "24 口万兆上联", 3, "台", 4860, 6233.63m, 1, "无线网络设备", "13%", Category: "gateway"),
                new("云端接入许可", "按接入点授权一年", 36, "份", 144, 190, 2, "无线云管理", Category: "cloud"),
                new("无线调优", "含现场勘测和复测", 1, "项", 0, 6750, 3, "交付服务")],
                Pricing: new("discount", 0, 0, 0, 0, new(0.725m, 0.001m, 1)),
                Partners: [Partner(qiaotong, 114000, ["过单垫资"]), Partner(gesong, 123000, ["实施交付", "售后维保"])]),
                new("draft", "保留现有供电交换机，按区域交付。", [new("培训区无线覆盖", "含接入点、授权及调优", 3, "区", 26496, 0, Category: "gateway")],
                    Pricing: new("total", 0, 0, 0, 108100, new(0.8m, 1, 1)))]);
        Add(14, 3, 4, 3, "分支广域网改造", 198_000, "六处分支的单线故障会导致业务停摆。", "链路改造批复二十万元。",
            "网关按链路质量自动选路。", "各分支可错峰切换。", "主线路断开后十秒内切至备用线路。",
            visit: (0, "分支负责人确认可在闭店后切换。", "等报价批复后锁定首批两处站点。"),
            offers: [new("pending", "运营商线路由客户自备，含三年设备保修。", [
                new("双链路网关", "千兆加密转发", 6, "台", 19080, 0, 1, "广域网设备", "13%", Category: "gateway"),
                new("分支割接服务", "策略迁移及回退保障", 6, "站", 4176, 0, 2, "分支实施")], "六处站点的上门费用已核实。",
                Pricing: new("total", 0, 0, 0, 184100, new(0.725m, 1, 0.9m)), Partners: [Partner(senxu, 196000, ["实施交付"])])]);
        Add(15, 2, 4, 2, "业务库全闪存储升级", 568_000, "月末批处理时数据库读写排队严重。", "设备更新预算五十八万元。",
            "全闪阵列承接热点数据，旧盘保留归档。", "接受分两批迁移业务库。", "高峰读写平均时延低于两毫秒。",
            offers: [new("pending", "含双路径授权及两次夜间迁移。", [
                new("全闪存储阵列", "双控制器，可用容量 60 TB", 1, "套", 371520, 516000, TaxRate: "13%", Category: "gateway"),
                new("数据迁移服务", "含一致性校验", 2, "批", 15696, 21800, 2, "交付服务")], "容量已按去重前口径确认，迁移工时合理。")]);
        Add(16, 0, 4, 1, "机房驻场保障续签", 256_000, "机房值班人员不足，需延续日常巡查和现场响应服务。", "年度运维预算二十六万元。",
            criterion: "工作日驻场，紧急告警十五分钟内响应。", projectType: "renewal", analysis: AnalysisProgress.Negotiation,
            offers: [new("withdrawn", "仅含工作日驻场。", [new("驻场运维", "工作日现场支持", 12, "月", 13392, 18600)],
                "驻场人员和工作时间已确认。"),
                new("pending", "按季验收，含节假日应急备勤。", [
                    new("驻场运维", "工作日现场支持", 12, "月", 13392, 18600),
                    new("应急备勤", "夜间及节假日", 12, "月", 1728, 2400)])]);
        Add(17, 6, 4, 5, "信息安全风险排查", 98_000, "年度内审前需梳理互联网资产和账号风险。", "风险治理经费十万元。",
            criterion: "高风险项逐条提供复核结论。", projectType: "under100k", analysis: AnalysisProgress.Negotiation,
            offers: [new("rejected", "现场核查并提交风险清单。", [new("资产风险评估", "覆盖总部及分支", 2, "次", 33696, 46800)],
                "请单列整改复核服务，明确复核次数及费用。"),
                new("draft", "含一次现场整改复核。", [new("资产风险评估", "覆盖总部及分支", 1, "项", 56160, 0),
                    new("整改复核", "逐项复查高风险问题", 1, "次", 11232, 0)], Pricing: new("categoryTotal", 0, 0, 91000, 0, new(1, 1, 0.8m)))]);
        Add(18, 5, 5, 8, "备份存储防篡改加固", 312_000.28m, "备份管理员可直接删除历史副本，需增加不可变存储。", "数据保护专项三十二万元。",
            "启用保留锁，管理权限相互分离。", "客户接受单独设置审计账号。", "保留期内管理员也不能删除副本。",
            visit: (0, "客户确认已收到含授权的清单。", "跟进评审结果，预留到货窗口。"), projectType: "other",
            offers: [
                new("rejected", "沿用原备份软件。", [new("备份存储节点", "双电源，含三年维保", 2, "台", 102240, 142000, TaxRate: "13%", Category: "gateway")],
                    "节点配置与现有平台兼容。", "保留锁需要独立授权，请补入报价。"),
                new("approved", "补齐双节点保留锁永久许可。", [
                    new("备份存储节点", "双电源，含三年维保", 2, "台", 102240, 142000, TaxRate: "13%", Category: "gateway"),
                    new("不可变存储许可", "按节点永久授权", 2, "份", 9072, 12600, TaxRate: "13%", Category: "gateway")], "授权清单已由厂家确认。", "费用在预算内，同意报出。")]);

        Add(19, 4, SalesProjectRules.ClosingStage, 22, "园区核心网络更新", 368_000, "核心交换机已停产，需替换并保留现网地址规划。", "设备采购预算三十八万元。",
            "先旁路搭建新核心，再分区迁移。", "各部门同意周末分批割接。", "迁移期间保留原设备回退路径。",
            offers: [new("approved", "含现场割接和三年原厂维保。", [
                new("核心交换机", "双主控，万兆业务板", 2, "台", 117360, 163000, 1, "核心网络设备", "13%", Category: "gateway"),
                new("网络迁移", "分区割接及值守", 1, "项", 24840, 34500, 2, "交付服务")], "原厂折扣已锁定。", "交付排期已确认，同意。",
                Pricing: new("discount", 0, 0, 0, 0, new(0.68m, 1, 0.85m))),
                new("draft", "仅供货，割接由客户负责。", [new("核心交换机", "双主控，万兆业务板", 2, "台", 117360, 163000, TaxRate: "13%", Category: "gateway")])],
            outcome: "won", analysis: AnalysisProgress.Confirmed);
        Add(20, 3, SalesProjectRules.ClosingStage, 31, "办公终端运维外包续签", 172_000, "服务即将到期，多处办公点仍需统一服务台。", "年度服务费限额十八万元。",
            criterion: "常用备件次工作日送达。", projectType: "renewal",
            offers: [new("approved", "备件按实际领用另计。", [new("终端运维服务", "含远程服务台及现场支持", 420, "台年", 286.56m, 398)],
                "人员成本已含跨区交通。", "备件边界明确，可以提交。")],
            outcome: "lost", analysis: AnalysisProgress.Negotiation);
        Add(7, 1, SalesProjectRules.ClosingStage, 43, "园区网络年度巡检", 88_000, "接入设备分散，缺少端口和链路健康记录。", "年度维护费已留九万元。",
            criterion: "关键设备覆盖率达到百分之百。", projectType: "under100k", closeFromDiscovery: true,
            outcome: "invalid");
        Add(0, 0, SalesProjectRules.ClosingStage, 0, "生产网接入改造", 152_000, "车间接入设备端口不足，新工位无法联网。", "产线改造费已列十六万元。",
            "分区更换接入交换机，保留现有上联。", "车间主管同意利用换班时间切换。", "新增工位全部上线，原有采集终端保持连接。",
            offers: [new("approved", "含上架、配置迁移和现场保障。", [new("工业接入交换机", "千兆电口，双路供电", 10, "台", 10569.64m, 14680.05m, TaxRate: "13%", Category: "gateway")],
                "已核对端口数量和备件。", "服务范围清晰，同意报出。")], analysis: AnalysisProgress.Confirmed, expectedSigningDate: today, isImportant: true);
        // Two distinct opportunities per account and month. The latest batch includes every owner this week.
        for (var month = 1; month <= today.Month; month++)
        {
            var first = new DateOnly(today.Year, month, 1);
            var days = month == today.Month ? today.Day : DateTime.DaysInMonth(today.Year, month);
            for (var slot = 0; slot < clients.Length * 2; slot++)
            {
                var client = slot % clients.Length;
                var owner = (slot + month * 3) % people.Length;
                var topic = Portfolio[(2 * (month - 1) + slot / clients.Length + client * 5) % Portfolio.Length];
                var opened = first.AddDays(random.Next(days));
                // 留一个元旦建档的长期商机，使跨年首周也有可选项目；不占用本周每人一个的名额。
                var yearOpening = month == 1 && slot == people.Length;
                if (yearOpening) opened = first;
                if (month == today.Month && slot < people.Length) opened = today.AddDays(-random.Next(Math.Min(week + 1, days)));
                var age = today.DayNumber - opened.DayNumber;
                var closed = !yearOpening && age >= 38 && slot % 4 != 3;
                var path = SalesProjectRules.StagePath(SalesProjectRules.IsSimplifiedType(topic.ProjectType));
                var stage = closed ? path[^1] : age < 7 ? path[0] : path[(slot + month) % path.Count];
                var amount = random.Next(48, topic.ProjectType == "under100k" ? 100 : 481) * 1000m;
                var savedAgo = closed ? age - random.Next(14, Math.Min(52, age - 17)) : random.Next(Math.Min(age, 18) + 1);
                var quote = closed || stage > SalesProjectRules.QuoteStage ? "approved" : ((month + slot / 5) % 3) switch {
                    0 => "pending", 1 => "rejected", _ => "draft"
                };
                SalesOffer[]? offers = stage >= SalesProjectRules.QuoteStage ? [new(quote, "按确认范围包干，含交付和一年支持。",
                    [new(topic.Title, topic.Scope, 1, "项", amount * 0.648m, amount * 0.9m),
                        new("实施与培训", "部署、复核及运维交接", 1, "项", amount * 0.0576m, amount * 0.08m, 2, "交付服务")],
                    quote == "draft" ? "" : "交付范围和差旅费用已确认。", quote switch {
                        "rejected" => "请分列延保和驻场费用。", "approved" => "含税价格在授权范围内，同意。", _ => ""
                    })] : null;
                var outcome = !closed ? null : ((month + slot) % 6) switch {
                    0 => "invalid", 1 or 2 => "lost", _ => "won"
                };
                Add(client, owner, stage, savedAgo, topic.Title, amount, topic.Need, $"专项经费约 {amount / 10000m:0.#} 万元。",
                    topic.Scope, "使用部门同意分批切换，先验证业务影响。", topic.Acceptance,
                    offers: offers, outcome: outcome, opened: opened, projectType: topic.ProjectType,
                    analysis: ((month + slot) % 4) switch {
                        0 => AnalysisProgress.Research, 1 => AnalysisProgress.Evaluation,
                        2 => AnalysisProgress.Negotiation, _ => AnalysisProgress.Confirmed
                    });
            }
        }
        return [.. projects];

        void Add(int client, int owner, int stage, int daysAgo, string title, decimal amount, string need, string budget,
            string solution = "", string feedback = "", string criterion = "",
            (int Ago, string Text, string Next)? visit = null, SalesOffer[]? offers = null, string? outcome = null,
            DateOnly? opened = null, string? projectStatus = null, string projectType = "initialContact", DateOnly? expectedSigningDate = null,
            AnalysisProgress analysis = AnalysisProgress.Evaluation, UserInfo? visitAuthor = null,
            bool isImportant = false, bool isLowRisk = false, bool closeFromDiscovery = false, bool contactsUnknown = false)
        {
            var path = SalesProjectRules.StagePath(SalesProjectRules.IsSimplifiedType(projectType)).Select(n => SalesProjectRules.Stages[n - 1]).ToList();
            if (closeFromDiscovery) {
                if (stage != SalesProjectRules.ClosingStage || offers != null || outcome is not ("lost" or "invalid"))
                    throw new InvalidOperationException($"{title} 的需求识别提前完结样例无效。");
                path.RemoveRange(1, path.Count - 2);
            }
            var stageIndex = path.FindIndex(s => s.Number == stage);
            if (stageIndex < 0) throw new InvalidOperationException($"{title} 的项目类型 {projectType} 不包含阶段 {stage}。");
            if (offers != null && stage < SalesProjectRules.QuoteStage) throw new InvalidOperationException($"{title} 尚未进入引导采购。");
            if (!SalesProjectRules.ValidOpportunityAmount(amount)) throw new InvalidOperationException($"{title} 的商机金额无效。");
            var estimate = decimal.Round(amount * (0.15m + projects.Count % 6 * 0.03m), 2, MidpointRounding.AwayFromZero);
            if (!SalesProjectRules.ValidEstimatedGrossProfit(estimate, amount)) throw new InvalidOperationException($"{title} 的预估毛利无效。");
            var remaining = path.Count - stageIndex - 1;
            var account = clients[client % clients.Length];
            var customer = account.Customer;
            // 明确选择未知的样例只跟进渠道；其余项目每六个覆盖全部组合。
            var (contact, secondContact) = projectType == "renewal"
                ? (account.Buyer, account.Contact) : (account.Contact, account.Buyer);
            var contactCount = contactsUnknown ? 0 : 1 + linkedProjectCount % 2;
            var channelCount = contactsUnknown ? 1 : linkedProjectCount % 3;
            if (!contactsUnknown) linkedProjectCount++;
            var contacts = new[] { contact, secondContact }.Take(contactCount).ToArray();
            var channels = account.Channels.Take(channelCount).ToArray();
            var seller = people[owner];
            var saved = Ago(daysAgo);
            var created = opened ?? InYear(saved.AddDays(-Math.Max(1, stageIndex) * random.Next(4, 9)));
            var expected = saved.AddDays(remaining * 9 + random.Next(10, 15));
            var closingDay = outcome == null ? saved : expected.AddDays(3);
            if (closingDay > today) closingDay = today;
            var project = new SalesProject {
                Name = account.Alias + title, OwnerId = seller.Id, CustomerId = customer.Id,
                ContactsUnknown = contactsUnknown,
                ContactIds = [.. contacts.Select(c => c.Id)], ContactNames = [.. contacts.Select(c => c.Name)],
                ChannelIds = [.. channels.Select(c => c.Id)], ChannelNames = [.. channels.Select(c => c.FullName)],
                OpportunityAmount = amount, EstimatedGrossProfit = estimate,
                CreatedAt = At(created, 9, random.Next(30, 60)),
                ProjectStatus = projectStatus ?? (((client + owner) % 3) switch { 0 => "committed", 1 => "sprint", _ => "highRisk" }),
                IsImportant = isImportant, IsLowRisk = isLowRisk,
                ProjectType = projectType, ExpectedSigningDate = expectedSigningDate ?? expected.AddDays(3)
            };
            if (project.ContactIds.Distinct().Count() != contactCount || project.ChannelIds.Distinct().Count() != channelCount)
                throw new InvalidOperationException($"{project.Name} 的联系人或渠道缺失或重复。");
            var content = new ProjectContent { Requirement = need, Budget = budget };
            void Log(DateTimeOffset time, string type, string text, UserInfo? actor = null, SalesProject? stageChange = null)
            {
                actor ??= seller;
                content.Record(new(time, actor.Id, Display(actor), type, text), stageChange);
            }
            void Follow(DateOnly day, string text, string next, int customerCount, int contactsPerChannel,
                DateTimeOffset? at = null, UserInfo? author = null)
            {
                author ??= seller;
                var time = at ?? At(day, 16, random.Next(60));
                // 按项目关联顺序选择，渠道内按建档顺序选择，不消耗共享随机序列。
                var selectedContacts = contacts.Where(c => c.IsEmployed == true && c.CreatedAt <= time).Take(customerCount)
                    .Select(c => new ProjectContactSnapshot(c.Id, c.Name)).ToArray();
                ProjectChannelSnapshot[] selectedChannels = contactsPerChannel == 0 ? [] : channels.Select(channel => {
                    var team = channelContacts[channel.Id].Where(c => c.CreatedAt <= time).Take(contactsPerChannel)
                        .Select(c => new ProjectContactSnapshot(c.Id, c.Name)).ToArray();
                    if (team.Length != contactsPerChannel)
                        throw new InvalidOperationException($"{project.Name} 跟进时，{channel.FullName} 的在职联系人不足。");
                    return new ProjectChannelSnapshot(channel.Id, channel.FullName, team);
                }).ToArray();
                if (selectedContacts.Length != customerCount || selectedContacts.Length + selectedChannels.Length == 0)
                    throw new InvalidOperationException($"{project.Name} 的跟进对象缺失。");
                content.FollowUps.Insert(0, new(Guid.CreateVersion7(), day, text, next, author.Id, Display(author), time,
                    selectedContacts, selectedChannels));
                Log(time, "followUp", $"新增项目跟进（{day:yyyy-MM-dd}）", author);
            }
            Log(project.CreatedAt, "create", "销售新建项目", stageChange: project);
            var (flow, plan, method, papers, strategy) = (client % 3) switch {
                0 => ("信息部提案，财务会签后报总经理。", "技术评审通过后提交采购申请。", "三方询价", "分项报价和服务承诺函", "区分必选和可选费用，说明实施边界。"),
                1 => ("使用部门初审，采购委员会集体决策。", "纳入本批集中采购。", "邀请招标", "资质文件和技术偏离表", "按评分项逐条响应，附同类项目验收记录。"),
                _ => ("运维负责人确认范围，采购部核价。", "按年度框架办理专项立项。", "框架内比选", "工作量清单和验收标准", "沿用框架单价，重点说明服务时限。")
            };
            var record = new SalesProjectAnalysis { ProjectId = project.Id };
            void SaveAnalysis(AnalysisProgress progress, DateTimeOffset time, bool archive)
            {
                var items = AnalysisItems(account, title, need, criterion, progress);
                var previous = record.Version == 0 ? null : record.Read();
                var data = SalesProjectRules.Analysis(items, previous, time, Display(seller));
                if (record.Write(data, project, time, archive) is { } snapshot)
                    db.SalesProjectAnalysisArchives.Add(snapshot);
                Log(time, "analysis", archive ? "存档项目分析" : "更新项目分析");
            }
            // 采购审批和推进最迟落在下一阶段当天，不能晚于投标策略的保存时间。
            DateOnly StageDay(int i) => i == stageIndex ? saved : created.AddDays(i * (saved.DayNumber - created.DayNumber) / stageIndex);
            for (var i = 0; i <= stageIndex; i++) {
                var def = path[i];
                var day = def.Number == SalesProjectRules.ClosingStage ? closingDay : StageDay(i);
                string[] values = def.Number switch {
                    1 => [need, $"需赶上本期采购，计划在 {project.ExpectedSigningDate:yyyy-MM-dd} 前签约。",
                        solution.Length > 0 ? solution : $"先核对{title}的服务范围，再分项报价。", criterion,
                        "若使用部门和采购未能及时确认范围，签约时间可能推迟。"],
                    2 => [solution, feedback, criterion],
                    3 => [flow, budget, plan],
                    SalesProjectRules.QuoteStage => [method, criterion, $"{expected:yyyy-MM-dd} 前递交响应文件。", papers],
                    5 => [strategy, $"已备齐{papers}，附验收条款：{criterion}"],
                    // 未确认的赢单草稿保留选择，但不占用订单。
                    SalesProjectRules.ClosingStage => [outcome ?? "won"],
                    _ => throw new InvalidOperationException($"未配置阶段 {def.Number} 的项目资料。")
                };
                var tasks = def.Tasks.ToList();
                if (def.Number == 1 && closeFromDiscovery) tasks.Clear();
                else if (tasks.Count > 0 && i == stageIndex && offers == null && client % 2 == 0) tasks.RemoveAt(tasks.Count - 1);
                content.Stages[def.Number] = new() { Fields = def.Fields.Zip(values).ToDictionary(x => x.First, x => x.Second), CompletedTasks = tasks };
                // 年初多个阶段可能落在同一天，给采购报价和审批预留 14、15 点两个时段。
                var hour = def.Number switch { 5 => 17, SalesProjectRules.ClosingStage => 18, _ => 9 + def.Number };
                Log(At(day, hour, random.Next(30)), "stage", def.Number == SalesProjectRules.ClosingStage
                    ? "保存项目结果草稿" : $"保存{def.Name}信息与事项（{tasks.Count}/{def.Tasks.Length}）");
                // Capture discovery before advancing, including when both events are clamped to the same instant.
                if (i == 0 && analysis is AnalysisProgress.Negotiation or AnalysisProgress.Confirmed)
                    SaveAnalysis(AnalysisProgress.Evaluation, At(created, 10, 35), archive: true);
                // 两条流程都在无报价时进入引导采购，离开该阶段前才需要生效报价。
                if (def.Number == SalesProjectRules.QuoteStage) {
                    var bids = offers ?? [new SalesOffer("draft", "按当前需求初估，待确认供货范围。",
                        [new(title, solution, 1, "项", amount * 0.72m, amount * 0.98m)], Pricing: new("discount", 0, 0, 0, 0, new(1, 1, 0.8m)))];
                    var end = i == stageIndex ? today : StageDay(i + 1);
                    for (var slot = 0; slot < bids.Length; slot++) AddOffer(bids[slot], day, end, slot);
                }
                if (i == stageIndex) break;
                if (closeFromDiscovery) {
                    content.EarlyClosingFrom = project.Stage;
                    project.Stage = SalesProjectRules.ClosingStage;
                    Log(At(day, hour, 45), "advance", $"提前完结：{def.Name} → 项目完结（仅输单或无效）", stageChange: project);
                    continue;
                }
                if (!SalesProjectRules.StageReady(def.Number, content)) throw new InvalidOperationException(project.Name);
                if (def.Number == 2 && !contactsUnknown) Follow(day, $"{contact.Name}反馈：{feedback}", $"与技术组核对验收口径：{criterion}",
                    customerCount: 1, contactsPerChannel: 0, at: At(day, hour, 30));
                var advance = def.Number == SalesProjectRules.QuoteStage ? At(StageDay(i + 1), 16) : At(day, hour, 45);
                project.Stage = path[i + 1].Number;
                Log(advance, "advance", $"{def.Name} → {path[i + 1].Name}", stageChange: project);
            }
            if (visit is { } v) Follow(Ago(v.Ago), v.Text, v.Next,
                customerCount: channelCount == 0 ? contactCount : 0, contactsPerChannel: 1, author: visitAuthor);
            var last = outcome != null ? expected.AddDays(2) : Ago(random.Next(0, 12));
            if (last > today) last = today;
            if (last < created) last = created;
            var duration = last.DayNumber - created.DayNumber;
            var count = Math.Min(duration + 1, random.Next(6, 12));
            for (var n = 0; n < count; n++)
            {
                var day = created.AddDays(n * duration / Math.Max(1, count - 1));
                if (content.FollowUps.Any(f => f.Date == day)) continue;
                var item = ProjectNotes[n];
                var subject = contactsUnknown ? channels[0].FullName : contact.Name;
                Follow(day, $"{subject} · {title}：{item.Text}", item.Next,
                    customerCount: contactCount, contactsPerChannel: 2);
            }
            content.FollowUps = [.. content.FollowUps.OrderByDescending(f => f.Date).ThenByDescending(f => f.CreatedAt)];

            ProjectQuote SaveDraft(SalesOffer offer, DateTimeOffset createdAt, DateTimeOffset savedAt)
            {
                var quote = content.CreateQuote();
                quote.Note = offer.Note;
                quote.Pricing = offer.Pricing ?? ProjectQuotePricing.Default;
                quote.Partners = offer.Partners ?? [];
                quote.CompanyRoles = quote.Partners.Count == 0 ? [] : ["售前支持"];
                quote.WinningTier = quote.Partners.Count;
                if (SalesProjectRules.ContractChainError(quote) is { } error) throw new InvalidOperationException($"{project.Name}：{error}");
                var materials = offer.Materials.Select(m => new ProjectQuoteLine(m.GroupKey, m.Product ?? title, m.Category,
                    m.Name, m.Specification, m.Quantity, m.Unit, m.CostPrice, m.UnitPrice, 0, m.TaxRate, m.Remark)).ToList();
                (quote.Lines, quote.Total, quote.CostTotal) = SalesProjectRules.CalculateQuote(quote.Pricing, materials);
                Log(createdAt, "quote", $"新建报价 {quote.Code} 草稿");
                Log(savedAt, "quote", $"保存报价 {quote.Code}，含税总额 {quote.Total:0.00} 元");
                return quote;
            }

            void AddOffer(SalesOffer offer, DateOnly start, DateOnly end, int slot)
            {
                if (offer.Status != "draft" && content.Quotes.Any(SalesProjectRules.BlocksSubmission))
                    throw new InvalidOperationException($"{project.Name} 已有审批中或已通过的报价。");
                // 日期不足时用 14、15 点两个时段，确保审批或撤回早于下一张报价的提交。
                DateTimeOffset Stamp(int offset, int minute)
                {
                    var day = start.AddDays(3 * slot + offset);
                    return At(day > end ? end : day, 14 + slot, minute);
                }
                var quote = SaveDraft(offer, Stamp(0, 0), Stamp(0, 10));
                if (offer.Status == "draft") return;
                quote.Status = offer.Status;
                var route = settings.RouteFor(seller.Id);
                if (route == null || route.Steps.Any(step => step.UserId == seller.Id))
                    throw new InvalidOperationException($"{project.Name} 的审批路线无效或包含提交人。");
                quote.ApprovalRouteId = route.Id;
                quote.ApprovalRouteName = route.Name;
                quote.SubmittedAt = Stamp(0, 20);
                quote.SubmittedBy = seller.Id;
                quote.SubmittedByName = Display(seller);
                quote.ProjectName = project.Name;
                quote.CustomerName = customer.FullName;
                Log(quote.SubmittedAt.Value, "submit", $"报价 {quote.Code} 提交审批");

                // 两级路线中有意见的节点已处理，撤回保留已通过节点。
                var (review, decision) = (offer.Status, offer.Review, offer.Decision) switch {
                    ("pending", "", "") => ("pending", "waiting"),
                    ("pending", not "", "") => ("approved", "pending"),
                    ("rejected", not "", "") => ("rejected", "skipped"),
                    ("rejected", not "", not "") => ("approved", "rejected"),
                    ("withdrawn", not "", "") => ("approved", "skipped"),
                    ("withdrawn" or "approved", not "", not "") => ("approved", "approved"),
                    _ => throw new InvalidOperationException($"{project.Name} 报价 {quote.Code} 审批意见与状态不符。")
                };
                Step(0, review, offer.Review);
                Step(1, decision, offer.Decision);
                if (offer.Status == "withdrawn") {
                    quote.WithdrawnBy = seller.Id;
                    quote.WithdrawnByName = Display(seller);
                    quote.WithdrawnAt = Stamp(2, 58);
                    Log(quote.WithdrawnAt.Value, "withdraw", $"撤回报价 {quote.Code}");
                }
                void Step(int index, string status, string opinion)
                {
                    var node = route.Steps[index];
                    var reviewer = people.Single(u => u.Id == node.UserId);
                    var step = new ProjectApprovalStep { Label = node.Label, UserId = reviewer.Id, UserName = Display(reviewer), Status = status, Opinion = opinion };
                    quote.Steps.Add(step);
                    if (status is "pending" or "waiting" or "skipped") return;
                    step.DecidedAt = Stamp(index + 1, 35 + 20 * index);
                    Log(step.DecidedAt.Value, "approval", $"报价 {quote.Code} 第{index + 1}级{(status == "approved" ? "通过" : "驳回")}；{opinion}", reviewer);
                }
            }
            if (analysis != AnalysisProgress.NotStarted)
            {
                SaveAnalysis(analysis, At(saved, 17, 45), archive: analysis != AnalysisProgress.Research);
                db.SalesProjectAnalyses.Add(record);
            }
            if (project.Stage == SalesProjectRules.ClosingStage && outcome is null or "won") {
                var total = SalesProjectRules.ApprovedQuote(content)?.Total ?? throw new InvalidOperationException(project.Name);
                var first = decimal.Round(total / 2, 2, MidpointRounding.AwayFromZero);
                decimal[] parts = outcome == null || title == "园区核心网络更新" ? [first, total - first] : [total];
                var ids = new List<Guid>();
                foreach (var part in parts) {
                    var number = $"SO-{projects.Count + 1:D3}-{ids.Count + 1}";
                    var order = new SalesOrder {
                        Tenant = orders.Tenant!, RunId = orders.Id, Active = true, SourceId = number, Number = number,
                        OwnerId = (owner + 1).ToString(), OwnerName = Display(seller), SyncedAt = Now, Status = "正常",
                        ProjectName = project.Name, CustomerName = customer.FullName, OrderDate = closingDay, Amount = part, Currency = "CNY"
                    };
                    db.Add(order);
                    ids.Add(order.Id);
                }
                content.Stages[SalesProjectRules.ClosingStage].SalesOrderIds = [.. ids];
            }
            if (outcome != null) {
                if (!SalesProjectRules.CanComplete(project.Stage, content)) throw new InvalidOperationException(project.Name);
                var closing = content.Stages[SalesProjectRules.ClosingStage];
                foreach (var id in closing.SalesOrderIds ?? [])
                    db.Add(new SalesProjectOrder { OrderId = id, ProjectId = project.Id, LinkedAt = At(closingDay, 19), LinkedBy = seller.Id });
                closing.SalesOrderIds = null;
                project.Stage = SalesProjectRules.ClosedStage;
                project.Result = outcome;
                project.CompletedDate = closingDay;
                content.CompletedBy = seller.Id;
                var label = outcome switch { "won" => "赢单", "lost" => "输单", _ => "无效" };
                Log(At(closingDay, 19), "complete", $"项目完结：{label}", stageChange: project);
            }
            content.Events = [.. content.Events.OrderBy(e => e.Time)];
            // 分析只追加操作记录，独立计版，不改变项目最近更新时间。
            project.UpdatedAt = content.Events.Last(e => e.Type != "analysis").Time;
            project.Version = content.Events.Count(e => e.Type != "analysis");
            project.Write(content);
            db.Add(project);
            projects.Add(project);
        }
    }
}
