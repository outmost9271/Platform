using Platform.Web.Features.Admin.Models;

namespace Platform.Web.Features.Admin;

public interface IAdminClient
{
    /// <summary>
    /// 接收到广播日志信息
    /// </summary>
    public Task ReceivedLog(LogMessageModel log);
}
