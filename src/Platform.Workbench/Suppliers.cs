using Platform.Web.Features.Suppliers.Models;
using Platform.Web.Infrastructure.Database;

internal static partial class Workbench
{
    private static void AddSuppliers(AppDbContext db)
    {
        void Add(SupplierInput profile, string domain, string phone, string manager, string engineer)
        {
            var supplier = profile.ToSupplier();
            supplier.CreatedAt = At(YearStart, 9, db.Suppliers.Local.Count);
            db.Suppliers.Add(supplier);
            AddContact(db, new SupplierContact { SupplierId = supplier.Id, CreatedAt = supplier.CreatedAt },
                new(manager, [phone, $"{phone}#201"], manager[..1] + "经理", "商务经理", "确认报价、库存和预计发货日期。")
                {
                    IsEmployed = true, Emails = [$"sales@{domain}.invalid"], Attitude = "可以协调分批到货。"
                });
            AddContact(db, new SupplierContact { SupplierId = supplier.Id, CreatedAt = At(YearStart, 9, 10) },
                new(engineer, [$"{phone}#306"], engineer[..1] + "工", "技术支持工程师")
                {
                    IsEmployed = true, Emails = [$"support@{domain}.invalid"]
                });
        }

        Add(new("湖南铭纤光电有限公司", "单模光纤、光模块、ODF 配线架", "长沙市岳麓区青岚路 18 号",
            "机柜跳线按长度分袋，随货附光损报告。"), "mingxian", "0731-06258032", "韩蕊", "梁星海");
        Add(new("武汉知瓦电源设备有限公司", "UPS 不间断电源、蓄电池组、机柜配电单元", "武汉市江夏区辰丰路 36 号",
            "电池组从武汉仓单独发运。"), "zhiwa", "027-06521347", "戴清", "岳文凯");
        Add(new("苏州泓序存储科技有限公司", "企业级固态硬盘、存储阵列扩展柜\nSAS 线缆及备件", "苏州市虎丘区浦云路 9 号",
            "下单前核对阵列固件版本和盘位规格。"), "hongxu", "0512-07364218", "俞乔", "魏天乐");
        Add(new("广东澜谷网络设备有限公司", "园区交换机、无线接入点、工业网关", "广州市黄埔区穗园南路 32 号"),
            "langu", "020-04218657", "贺子宁", "詹睿");
        Add(new("杭州云栖汇智信息技术有限公司", Notes: "新入库，待确认供货清单及提货地址。"),
            "yunqihuizhi", "0571-06738021", "范舒", "柳承安");
    }
}
