using Microsoft.AspNetCore.Mvc.Core.Infrastructure;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Localization;
using Platform.Web.Features.ServiceTickets;

namespace Platform.Web.Middlewares;

/// <summary>
/// Localized API responses for antiforgery failures
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class ApiAntiforgeryFailureAttribute : Attribute, IAlwaysRunResultFilter, IOrderedFilter
{
    public int Order => int.MinValue;

    public void OnResultExecuting(ResultExecutingContext context)
    {
        if (context.Result is not IAntiforgeryValidationFailedResult)
            return;

        var localizer = context.HttpContext.RequestServices.GetRequiredService<IStringLocalizer<Program>>();
        var message = localizer[nameof(Resources.Program.Auth_InvalidRequestToken)].Value;
        context.Result = context.ActionDescriptor.RouteValues.TryGetValue("controller", out var controller) && controller == "ServiceTickets"
            ? ServiceTicketWrites.Error(context.HttpContext, 400, "antiforgery_failed", message)
            : RequestResponse.Result(message);
    }

    public void OnResultExecuted(ResultExecutedContext context) { }
}
