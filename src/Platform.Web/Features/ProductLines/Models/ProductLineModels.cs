using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.ProductLines.Models;

public sealed record ProductLineInput([Required, StringLength(100)] string Name, [StringLength(1000)] string? Description = null);
public sealed record ProductLineModel(Guid Id, string Name, string Description);
public sealed record ProductLineListModel(ProductLineModel[] Items, int Total, int Page, string RequestToken);
public sealed record ChoiceModel(Guid Id, string Name);
