using System;
using System.Linq;
using Platform.Web.Features.Organization;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests.Admin;

public class DepartmentHierarchyTests
{
    private static Department Node(Guid id, Guid? parentId = null) => new() { Id = id, ParentId = parentId };

    [Fact]
    public void GetSelfAndDescendants_ReturnsEntireBranchOnly()
    {
        var root = Guid.NewGuid();
        var sales = Guid.NewGuid();
        var insideSales = Guid.NewGuid();
        var engineering = Guid.NewGuid();
        var departments = new[]
        {
            Node(root), Node(sales, root), Node(insideSales, sales), Node(engineering, root)
        };

        var result = DepartmentHierarchy.GetSelfAndDescendants(sales, departments);

        Assert.True(result.SetEquals([sales, insideSales]));
    }

    [Fact]
    public void GetSelfAndDescendants_LeafReturnsItself()
    {
        var leaf = Guid.NewGuid();
        var result = DepartmentHierarchy.GetSelfAndDescendants(leaf, [Node(leaf)]);
        Assert.True(result.SetEquals([leaf]));
    }

    [Fact]
    public void GetSelfAndDescendants_InvalidExistingCycle_Terminates()
    {
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();
        var departments = new[] { Node(first, second), Node(second, first) };

        var result = DepartmentHierarchy.GetSelfAndDescendants(first, departments);

        Assert.True(result.SetEquals([first, second]));
    }

    [Fact]
    public void WouldCreateCycle_RejectsSelfAndDescendantParents()
    {
        var root = Guid.NewGuid();
        var child = Guid.NewGuid();
        var grandchild = Guid.NewGuid();
        var departments = new[] { Node(root), Node(child, root), Node(grandchild, child) };

        Assert.True(DepartmentHierarchy.WouldCreateCycle(root, root, departments));
        Assert.True(DepartmentHierarchy.WouldCreateCycle(root, grandchild, departments));
        Assert.False(DepartmentHierarchy.WouldCreateCycle(grandchild, root, departments));
    }

    [Fact]
    public void WouldCreateCycle_AllowsRootAndUnrelatedParent()
    {
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();
        var departments = new[] { Node(first), Node(second) };

        Assert.False(DepartmentHierarchy.WouldCreateCycle(first, null, departments));
        Assert.False(DepartmentHierarchy.WouldCreateCycle(first, second, departments));
    }
}
