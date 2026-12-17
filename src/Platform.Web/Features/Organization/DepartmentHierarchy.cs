using Platform.Web.Features.Organization.Models;

namespace Platform.Web.Features.Organization;

/// <summary>
/// Pure organization-tree operations shared by controllers and covered by unit tests.
/// </summary>
public static class DepartmentHierarchy
{
    /// <summary>
    /// Returns a department and all of its descendants. A visited set keeps the
    /// traversal finite even if legacy data contains an invalid cycle.
    /// </summary>
    public static HashSet<Guid> GetSelfAndDescendants(Guid departmentId, IEnumerable<Department> departments)
    {
        var children = departments
            .Where(d => d.ParentId.HasValue)
            .GroupBy(d => d.ParentId!.Value)
            .ToDictionary(g => g.Key, g => g.Select(d => d.Id).ToArray());

        var result = new HashSet<Guid>();
        var queue = new Queue<Guid>();
        queue.Enqueue(departmentId);

        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (!result.Add(current))
                continue;

            if (!children.TryGetValue(current, out var childIds))
                continue;

            foreach (var childId in childIds)
                queue.Enqueue(childId);
        }

        return result;
    }

    /// <summary>
    /// Checks whether assigning NewParentId would make DepartmentId its own ancestor.
    /// </summary>
    public static bool WouldCreateCycle(Guid departmentId, Guid? newParentId,
        IEnumerable<Department> departments)
    {
        if (newParentId is null)
            return false;

        if (newParentId.Value == departmentId)
            return true;

        var parents = departments.ToDictionary(d => d.Id, d => d.ParentId);
        var visited = new HashSet<Guid>();
        var current = newParentId;

        while (current.HasValue && visited.Add(current.Value))
        {
            if (current.Value == departmentId)
                return true;

            current = parents.TryGetValue(current.Value, out var parent) ? parent : null;
        }

        return false;
    }
}
