namespace Platform.Web.Features.Performance;

internal static class PerformanceEdits
{
    // The client baseline only identifies intended edits. Authorize the merged result against the stored sheet.
    internal static PerformanceRow[]? Merge(PerformanceRow[] current, PerformanceRow[] original, PerformanceRow[] proposed)
    {
        static bool SameOrder(PerformanceRow[] a, PerformanceRow[] b) => a.Select(r => r.Id).SequenceEqual(b.Select(r => r.Id));
        if (original.SequenceEqual(current)) return proposed;
        var reordered = !SameOrder(original, proposed);
        if (reordered && !SameOrder(original, current)) return null;
        var before = original.ToDictionary(r => r.Id);
        var latest = current.ToDictionary(r => r.Id);
        var edited = proposed.ToDictionary(r => r.Id);
        foreach (var row in original)
        {
            if (!edited.ContainsKey(row.Id) && latest.GetValueOrDefault(row.Id) != row) return null;
            if (!latest.ContainsKey(row.Id) && edited.GetValueOrDefault(row.Id) != row) return null;
        }

        var conflict = false;
        T MergeValue<T>(T old, T saved, T input)
        {
            var comparer = EqualityComparer<T>.Default;
            if (comparer.Equals(input, old)) return saved;
            if (!comparer.Equals(saved, old) && !comparer.Equals(input, saved)) conflict = true;
            return input;
        }

        var result = new List<PerformanceRow>();
        foreach (var row in reordered ? proposed : current)
        {
            if (!before.TryGetValue(row.Id, out var old))
            {
                result.Add(row);
                continue;
            }
            var saved = latest[row.Id];
            var input = edited[row.Id];
            result.Add(new(row.Id,
                MergeValue(old.Title, saved.Title, input.Title), MergeValue(old.Weight, saved.Weight, input.Weight),
                MergeValue(old.Requirement, saved.Requirement, input.Requirement), MergeValue(old.Standard, saved.Standard, input.Standard),
                MergeValue(old.Source, saved.Source, input.Source), MergeValue(old.Completion, saved.Completion, input.Completion),
                MergeValue(old.SelfScore, saved.SelfScore, input.SelfScore), MergeValue(old.LeaderScore, saved.LeaderScore, input.LeaderScore)));
        }
        return conflict ? null : result.ToArray();
    }

    internal static bool ChangedLeaderScores(PerformanceRow[] old, PerformanceRow[] next)
    {
        var scores = old.ToDictionary(r => r.Id, r => r.LeaderScore);
        return next.Any(r => scores.GetValueOrDefault(r.Id) != r.LeaderScore) ||
            old.Any(r => r.LeaderScore != null && !next.Any(n => n.Id == r.Id));
    }
}
