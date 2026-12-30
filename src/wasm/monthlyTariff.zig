const std = @import("std");
const standard = @import("policyMonth.zig").standard;
const goods = 40;
const Rates = [goods]f64;
const banned = std.math.inf(f64);
const ceiling = 0.55;

const Common = extern struct {
    count: f64,
    ready: f64,
    exempt: Rates,
    embargo: Rates,
    sanctions: Rates,
};

const Importer = extern struct {
    policy: f64,
    partner: f64,
    adjustment: Rates,
    emergency: Rates,
    low: Rates,
    medium: Rates,
    full: Rates,
    preferred: Rates,
    free: Rates,

    fn national(f: *const Importer, i: usize) f64 {
        return std.math.clamp(standard(f.policy, i) + f.adjustment[i], 0, ceiling);
    }
};

fn strategic(i: usize) bool {
    return i >= 34 or i == 13 or i == 21 or i == 26;
}

const head = @sizeOf(Common) / 8;
const width = @sizeOf(Importer) / 8;

// Only the importer's rates depend on national policy. Bilateral controls
// and the treaty's product lists select among these tables when ordering.
pub fn run(data: []f64) bool {
    if (data.len == 0) return true;
    if (data.len < head or (data.len - head) % width != 0) return false;
    const common: *Common = @ptrCast(&data[0]);
    const countries: []Importer = @ptrCast(data[head..]);
    if (common.count != @as(f64, @floatFromInt(countries.len)) or common.ready != 0) return false;
    for (0..goods) |i| {
        common.exempt[i] = 0;
        common.embargo[i] = banned;
        common.sanctions[i] = if (strategic(i)) banned else 0.65;
    }
    for (countries) |*f| {
        const p = f.partner;
        const partner: ?*const Importer = if (p == -1) null else if (p >= 0 and p < common.count and @floor(p) == p)
            &countries[@intFromFloat(p)]
        else
            return false;
        for (0..goods) |i| {
            var base = f.national(i);
            var extra = f.emergency[i];
            if (partner) |other| {
                base = (base + other.national(i)) / 2;
                extra = @max(extra, other.emergency[i]);
            }
            // The treaty reduces only the ordinary rate. Even a free
            // product can be subject to an active emergency surcharge.
            const rate = @min(ceiling, base + extra);
            f.full[i] = rate;
            f.preferred[i] = @min(ceiling, base * 0.5 + extra);
            f.free[i] = @min(ceiling, extra);
            f.low[i] = if (strategic(i)) banned else rate;
            f.medium[i] = if (i >= 37 or i == 13) banned else rate;
        }
    }
    common.ready = 1;
    return true;
}

test "customs union shares ordinary duties and the higher safeguard before applying the ceiling" {
    try std.testing.expectEqual(122, head);
    try std.testing.expectEqual(282, width);
    var data: [head + 2 * width]f64 = @splat(0);
    const common: *Common = @ptrCast(&data);
    const countries: []Importer = @ptrCast(data[head..]);
    common.count = 2;
    const a = &countries[0];
    const b = &countries[1];
    a.policy = 0.27;
    b.policy = 0.03;
    a.partner = 1;
    b.partner = 0;
    a.adjustment[15] = 1;
    b.adjustment[15] = -1;
    a.emergency[15] = 0.1;
    b.emergency[15] = 0.3;
    try std.testing.expect(!run(data[0 .. data.len - 1]));
    try std.testing.expect(run(&data));
    try std.testing.expectEqual(0.55, a.full[15]);
    try std.testing.expectEqual(0.55 * 0.25 + 0.3, a.preferred[15]);
    try std.testing.expectEqual(0.3, b.free[15]);
    try std.testing.expectEqual(banned, a.low[21]);
    try std.testing.expectEqual(banned, a.medium[13]);
    try std.testing.expectEqual(banned, a.medium[37]);
    try std.testing.expectEqual(b.full[21], a.medium[21]);
    try std.testing.expectEqual(0, common.exempt[37]);
    try std.testing.expectEqual(banned, common.embargo[0]);
    try std.testing.expectEqual(0.65, common.sanctions[15]);
    try std.testing.expectEqual(banned, common.sanctions[34]);
    try std.testing.expect(!run(&data));
    common.ready = 0;
    b.partner = 2;
    try std.testing.expect(!run(&data));
}
