using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.ProductLines.Models;

// Independent catalog, shared by any business module.
public sealed class ProductLine
{
    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(100)] public string Name { get; set; } = string.Empty;
    [MaxLength(1000)] public string Description { get; set; } = string.Empty;
}
