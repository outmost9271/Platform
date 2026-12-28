using System.ComponentModel.DataAnnotations;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;

internal static partial class Workbench
{
    private sealed record Client(Customer Customer, CustomerContact[] Contacts, Channel[] Channels)
    {
        public string Alias => Customer.ShortName!;
        public CustomerContact Contact => Contacts[0];
        public CustomerContact Buyer => Contacts[1];
    }

    private static void AddContact<T>(AppDbContext db, T contact, CustomerContactInput input) where T : ContactRecord
    {
        Validator.ValidateObject(input, new ValidationContext(input), validateAllProperties: true);
        input.Apply(contact);
        db.Add(contact);
    }

    // Stratified dates keep both the history and the most recent page populated.
    private static IEnumerable<DateOnly> Touchpoints(DateOnly until, int count, Random random)
    {
        count = Math.Min(count, until.DayOfYear);
        for (var i = 0; i < count; i++)
        {
            var start = i * until.DayOfYear / count;
            var end = (i + 1) * until.DayOfYear / count;
            yield return i == count - 1 ? until : YearStart.AddDays(random.Next(start, end));
        }
    }

    private static Client[] AddCustomers(AppDbContext db, UserInfo[] people, Channel[] channels, DateOnly today, Random random)
    {
        var result = new List<Client>();
        var channelContacts = db.ChannelContacts.Local.ToLookup(c => c.ChannelId);
        (string Text, string Next)[] conversations = [
            ("核对了现网台账，现场还有一批设备没有录入维保清单。", "请服务台按机柜补齐序列号和保修截止日期。"),
            ("使用部门反馈午间是业务高峰，希望把集中操作移到晚班交接后。", "和现场值班员确认两段可用的维护窗口。"),
            ("技术组认可分区实施，先选一处业务量较小的点位核实影响。", "发出施工步骤和中止条件，等对方签回。"),
            ("采购希望单列驻场人工和原厂配件费用，服务期限按自然年核算。", "把含税明细和不同年限的费用对照发给采购。"),
            ("收到新一版平面图，新增点位和原来的走线路径有两处交叉。", "带施工方复核现场距离及可用桥架。"),
            ("已核实服务边界，外包人员只参与现场操作，不接触业务数据。", "整理授权清单，提前登记到访人员。"),
            ("对方要求验收时提供高峰和低峰两组记录，并留存原始数据。", "和运维约定采集时间，补充验收表格。"),
            ("交付回访中提到夜间响应较慢，已补充值班电话和升级联系人。", "下一次巡检时抽查交接记录。"),
            ("评审会上确认本轮只保留必要配置，扩展项等下批预算。", "按确认范围调整清单，核实到货周期。"),
            ("已逐项核对上一轮遗留事项，剩下的两项需要原厂配合。", "安排三方线上沟通并回传会议纪要。")
        ];

        void Add(string name, string alias, string domain, string phone, Channel[] partners, string[] topics,
            params (string Name, string Position, string Gender, string Notes)[] cards)
        {
            var index = result.Count;
            var customer = new Customer {
                FullName = name, ShortName = alias, RegistrationStatus = index == 0 ? "unverified" : "normal", CreatedAt = At(YearStart, 8, 45)
            };
            db.Add(customer);
            foreach (var partner in partners)
                db.CustomerChannels.Add(new CustomerChannel { CustomerId = customer.Id, ChannelId = partner.Id });
            var contacts = new CustomerContact[cards.Length];
            for (var i = 0; i < cards.Length; i++)
            {
                var card = cards[i];
                var date = i < 2 ? YearStart : YearStart.AddDays((today.DayOfYear - 1) * (i - 1) / (cards.Length - 1));
                contacts[i] = new CustomerContact { CustomerId = customer.Id, CreatedAt = At(date, 8, 48 + i) };
                string[] phones = i switch {
                    0 => [$"{phone}#201", $"{phone}#801"], 3 => [], _ => [$"{phone}#{201 + i}"]
                };
                AddContact(db, contacts[i], new(card.Name, phones, card.Name[..1] + (i == 1 ? "经理" : "工"), card.Position, card.Notes)
                {
                    Gender = card.Gender, IsEmployed = i < 3 ? true : index % 2 == 0 ? null : false,
                    Emails = i switch {
                        0 => [$"it@{domain}.invalid", $"support@{domain}.invalid"],
                        1 => [$"purchase@{domain}.invalid"], 2 => [$"ops@{domain}.invalid"], _ => []
                    },
                    Attitude = i == 1 ? "重视交付周期和付款节点。" : "愿意共同确认现场情况，变更前需书面通知。"
                });
            }
            result.Add(new(customer, contacts, partners));

            // 年初可在同日追加；每五条覆盖三种商机来源，单人和多人突破轮换展示两种结果。
            var until = InYear(today.AddDays(-index));
            var dates = Touchpoints(until, random.Next(37, 49), random).ToList();
            while (dates.Count < 5) dates.Add(until);
            // 麓衡今日两次沟通和汀港昨日回访由日报对应的成员录入，不改变随机序列。
            if (index == 0) dates[^2] = today;
            for (var n = 0; n < dates.Count; n++)
            {
                var date = dates[n];
                var topic = topics[(n + n / conversations.Length) % topics.Length];
                var offset = dates.Count - 1 - n;
                var author = (index, offset) switch
                {
                    (0, 0) or (1, 0) => people[3],
                    (0, 1) => people[5],
                    _ => people[(index + n) % people.Length]
                };
                var rank = offset % 5;
                var createdAt = At(date, 17 - rank, random.Next(60));
                var (type, contactCount, channelCount) = rank switch {
                    0 => (CustomerFollowUp.KeyContactBreakthrough, 2, 0),
                    1 => (CustomerFollowUp.OpportunitySource, 2, 2),
                    2 => (CustomerFollowUp.OpportunitySource, 2, 0),
                    3 => (CustomerFollowUp.KeyContactBreakthrough, 1, 0),
                    _ => (CustomerFollowUp.OpportunitySource, 0, 1)
                };
                bool? achieved = type == CustomerFollowUp.KeyContactBreakthrough ? (index + offset) % 2 == 0 : null;
                (string Text, string Next) conversation = (achieved, contactCount) switch {
                    (true, 1) => ("对方已引荐预算负责人，双方约好下周面谈。", "准备费用明细和分期实施建议。"),
                    (false, 1) => ("对方要先了解费用范围，暂未同意引荐预算负责人。", "补发费用估算，下周再争取面谈机会。"),
                    (true, _) => ("双方已敲定联合评审时间，使用部门也确认参加。", "发出评审邀请并附上方案摘要。"),
                    (false, _) => ("使用部门尚未确认排期，本次未能约定联合评审时间。", "提供两个备选时段，请对方协调参会人员。"),
                    _ => conversations[n % conversations.Length]
                };
                var selectedContacts = contacts.Where(c => c.IsEmployed == true && c.CreatedAt <= createdAt)
                    .OrderBy(_ => random.Next()).Take(contactCount).ToArray();
                // 多渠道样例同时展示多人和单人，按同一顺序保存渠道及其联系人的配对快照。
                var pairs = partners.OrderBy(_ => random.Next()).Take(channelCount)
                    .SelectMany((channel, i) => channelContacts[channel.Id]
                        .Where(c => c.IsEmployed == true && c.CreatedAt <= createdAt).OrderBy(_ => random.Next())
                        .Take(i == 0 && channelCount > 1 ? 2 : 1)
                        .Select(contact => (Channel: channel, Contact: contact))).ToArray();
                if (selectedContacts.Select(c => c.Id).Distinct().Count() != contactCount ||
                    pairs.Select(s => s.Channel.Id).Distinct().Count() != channelCount)
                    throw new InvalidOperationException($"{alias} 的跟进目标缺失或重复。");
                var names = string.Join("、", selectedContacts.Select(c => c.Name));
                var source = type switch {
                    CustomerFollowUp.KeyContactBreakthrough => $"与{names}沟通{topic}",
                    _ when channelCount == 0 => $"{names}在回访时提出了{topic}需求",
                    _ when contactCount == 0 => $"合作方转达了客户对{topic}的需求",
                    _ => $"与{names}及合作方共同确认了{topic}需求"
                };
                db.CustomerFollowUps.Add(new CustomerFollowUp {
                    CustomerId = customer.Id, Date = date, AuthorId = author.Id, AuthorName = Display(author),
                    FollowUpType = type, BreakthroughAchieved = achieved,
                    ContactIds = [.. selectedContacts.Select(c => c.Id)],
                    ContactNames = [.. selectedContacts.Select(c => c.Name)],
                    ChannelIds = [.. pairs.Select(s => s.Channel.Id)],
                    ChannelNames = [.. pairs.Select(s => s.Channel.FullName)],
                    ChannelContactIds = [.. pairs.Select(s => s.Contact.Id)],
                    ChannelContactNames = [.. pairs.Select(s => s.Contact.Name)],
                    Content = $"{source}。{conversation.Text}", NextPlan = n % 7 == 6 ? null : conversation.Next,
                    CreatedAt = createdAt
                });
            }
        }

        Add("湖南麓衡精密传动有限公司", "麓衡传动", "luheng", "0731-06835172", [channels[0], channels[1]],
            ["冲压车间采集网", "二厂光纤改造", "工位终端替换", "设备巡检", "生产区准入"],
            ("唐奕川", "信息部主管", "male", "负责两座厂区，夜间变更提前一天通知。"), ("何蓓", "采购经理", "female", "维保与备件分开报价。"),
            ("樊绍安", "自动化班长", "male", "负责冲压车间入场手续。"), ("方晴", "交付专员", "female", "核对交接单与验收资料。"));
        Add("武汉汀港冷链物流有限公司", "汀港冷链", "tinggang", "027-05736218", [channels[1], channels[4]],
            ["冷库无线覆盖", "扫码终端", "车辆调度系统", "仓储专线", "月台监控"],
            ("宋俐", "网络运维主管", "female", "冷库终端由她统一登记，上午十点后方便接听。"), ("甘泽华", "采购经理", "male", "月台收货高峰不安排现场勘察。"),
            ("杨鸿", "仓配中心主任", "male", "负责仓储业务连续性。"), ("林斌", "原项目协调员", "male", "资料已交接至仓配中心。"));
        Add("广州柏穗医学检验有限公司", "柏穗检验", "baisui", "020-03681752", [channels[2], channels[3]],
            ["检验系统备份", "影像归档", "异地调阅", "设备联网", "报告签章服务"],
            ("郁文琪", "信息中心副主任", "female", "负责检验系统和影像归档，日志外发须脱敏。"), ("梁颖", "采购经理", "female", "核对原厂服务资质。"),
            ("许致远", "质量管理专员", "male", "负责保留期限与调阅审批。"), ("谭俊", "平台管理员", "male", "维护机房台账和恢复手册。"));
        Add("江苏澄汐新材料股份有限公司", "澄汐材料", "chengxi", "0510-08257316", [channels[3], channels[0]],
            ["研发园区互联", "实验楼安防", "研发资料隔离", "厂区机房", "设备维保"],
            ("陆启明", "数字化部经理", "male", "园区机房与实验楼分别走变更审批。"), ("谢妍", "采购经理", "female", "报价需附明细和原厂函。"),
            ("章宁", "系统管理员", "female", "保管虚拟化平台配置和离线副本。"), ("周廷光", "原网络管理员", "male", "交接清单在章工处。"));
        Add("杭州研舟工业软件有限公司", "研舟软件", "yanzhou", "0571-06943721", [channels[4], channels[2]],
            ["构建集群", "源码归档", "研发云桌面", "共享存储", "远程接入"],
            ("邵青禾", "研发基础设施负责人", "female", "构建集群持续运行，扩容前先发兼容清单。"), ("田宇", "商务经理", "male", "负责供应商准入。"),
            ("冯文琪", "技术支持", "female", "协调各研发组的变更排期。"), ("顾敏", "运维专员", "female", "夜间安排同步至值班室。"));
        return [.. result];
    }

    private static Channel[] AddChannels(AppDbContext db)
    {
        Channel Add(ChannelInput profile, string specialty, string domain, string phone,
            string manager, string engineer, string coordinator)
        {
            var channel = profile.ToChannel();
            channel.CreatedAt = At(YearStart, 8, 50);
            db.Add(channel);
            (string Name, string Position, string Email, string Notes)[] team = [
                (manager, "渠道商务经理", "sales", "负责联合拜访、厂商授权和报价有效期。"),
                (engineer, "售前工程师", "tech", $"负责{specialty}的配置复核和交付评审。"),
                (coordinator, "交付协调员", "delivery", "负责驻场排期、收货及验收资料移交。")
            ];
            for (var i = 0; i < team.Length; i++)
            {
                var card = team[i];
                var contact = new ChannelContact { ChannelId = channel.Id, CreatedAt = At(YearStart, 8, 51 + i) };
                string[] phones = i switch { 0 => [phone, $"{phone}#601"], 1 => [$"{phone}#602"], _ => [] };
                AddContact(db, contact, new(card.Name, phones, card.Name[..1] + (i == 0 ? "经理" : "工"), card.Position, card.Notes)
                {
                    Gender = i switch { 0 => "female", 1 => "male", _ => null }, IsEmployed = true,
                    Emails = i == 0 ? [$"{card.Email}@{domain}.invalid", $"partners@{domain}.invalid"] : [$"{card.Email}@{domain}.invalid"],
                    Attitude = i == 0 ? "愿意共同安排重点客户走访。" : "技术变更需提前同步现场团队。"
                });
            }
            return channel;
        }
        return [
            Add(new("湖南桥桐系统集成有限公司", "Core", "长株潭三地驻点，交付团队约四十人", "新华三、华为、山石网科",
                "补齐工业园双核心割接和夜间保障能力。", "联合承接厂区网络改造。", "愿意共享厂区年度检修排期。"), "二厂上联",
                "qiaotong", "0731-06405132", "白月宁", "徐靖安", "喻林"),
            Add(new("武汉泓塔通信工程有限公司", "HighValue", "鄂中六个施工班组，另有两名无线工程师", "锐捷网络、信锐、普联",
                "需要低温仓库无线覆盖设计支持。", "配合高位布点及漫游优化。", "希望按巷道出具覆盖报告。"), "低温库",
                "hongta", "027-04938251", "杜芸", "秦向东", "董然"),
            Add(new("广州云杏医疗信息技术有限公司", "Unspecified", "华南检验机构驻场服务商，技术人员六十余人", "迈普通信、华为、爱数",
                "检验平台需要配套备份与容灾服务。", "制定分级恢复顺序与演练计划。", "同意由双方技术负责人签署恢复记录。"), "检验平台",
                "yunxing", "020-05376921", "魏敏仪", "庄永宁", "康晗"),
            Add(new("南京格嵩图文科技有限公司", "Standard", "设计行业软件代理，售后八人", "联想、群晖、佳能",
                "补足大文件跨城协同经验。", "联动文件缓存和归档。", "愿意转介技术咨询，暂不备货。"), "出图室",
                "gesong", "025-06173280", "赵心怡", "范思远", "卫杰"),
            Add(new("杭州森序数据技术有限公司", "Other", "研发云服务团队约三十人，杭州和苏州设点", "浪潮信息、海光、忆联",
                "需要共享存储选型支持。", "将编译节点交付与高速存储联调合并排期。", "赞成使用实际构建耗时验收。"), "构建集群",
                "senxu", "0571-05873163", "裴晓彤", "程凯", "俞和")
        ];
    }
}
