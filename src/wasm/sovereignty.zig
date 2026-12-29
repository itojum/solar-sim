// Faction indices follow the world's insertion order. Landed successor
// ties use first inhabited base order, not faction order.
const std = @import("std");
fn size(value: f64, limit: usize) ?usize {
    if (value >= 0 and value <= @as(f64, @floatFromInt(limit)) and @floor(value) == value) return @intFromFloat(value);
    return null;
}

const Country = extern struct { merged: f64, war: f64, landed: f64, alive: f64 };
pub fn presence(data: []f64) bool {
    if (data.len < 2) return false;
    const n = size(data[0], (data.len - 2) / 4) orelse return false;
    const states: []Country = @ptrCast(data[2..][0 .. 4 * n]);
    const rows = data[2 + 4 * n ..];
    if (rows.len % 2 != 0) return false;
    const sites = size(data[1], rows.len / 2) orelse return false;
    var rank: f64 = 0;
    for (0..rows.len / 2) |i| {
        const owner = size(rows[2 * i], n) orelse return false;
        if (owner == n or !(rows[2 * i + 1] >= 1)) continue;
        const c = &states[owner];
        c.alive = 1;
        if (i < sites and c.war == 0 and c.landed == 0) {
            rank += 1;
            c.landed = rank;
        }
    }
    for (states) |*c| {
        if (c.war != 0 or c.merged != 0) c.alive = 1;
    }
    return true;
}

fn follow(links: []const f64, id: f64) ?usize {
    var v = id;
    for (0..links.len) |_| {
        const i = size(v, links.len) orelse return null;
        if (i == links.len) return null;
        v = links[i];
        if (v == -2) return i;
    }
    return null;
}

// Links are -2 for an eligible heir, -1 for a blocked or uninhabited
// state, and otherwise a prior absorption to follow.
pub fn successors(data: []f64) bool {
    if (data.len < 2) return false;
    const n = size(data[0], data.len - 2) orelse return false;
    const m = size(data[1], data.len - 2 - n) orelse return false;
    const links = data[2..][0..n];
    const heirs = data[2 + n ..][0..m];
    var rows = data[2 + n + m ..];
    while (rows.len != 0) {
        if (rows.len < 4 + m) return false;
        const id = size(rows[0], n) orelse return false;
        if (id == n) return false;
        var chosen = follow(links, rows[1]) orelse follow(links, rows[2]);
        if (chosen == null) {
            var trust = -std.math.inf(f64);
            for (heirs, rows[4..][0..m]) |heir, relation| {
                if (relation > trust) {
                    const index = size(heir, n) orelse return false;
                    if (index == n) return false;
                    trust = relation;
                    chosen = index;
                }
            }
        }
        rows[3] = if (chosen) |index| @floatFromInt(index) else -1;
        links[id] = rows[3];
        rows = rows[4 + m ..];
    }
    return true;
}

// Each row holds the current country's data and its actual trading partners.
// Actions: 0 no change, 1 release, 2 merge, 3 adjust trust, 4 seek protection.
// End the snapshot at the first structural change; merging can reassign
// commercial invoices and GDP before the next country makes its decision.
const State = extern struct {
    living: f64,
    subject: f64,
    age: f64,
    autonomy: f64,
    gdp: f64,
    subjects: f64,
    partners: f64,
    action: f64,
    choice: f64,
    acceptance: f64,
    economic: f64,
    trust: f64,
};
pub fn review(data: []f64) bool {
    if (data.len < 2) return false;
    const axes = size(data[0], data.len) orelse return false;
    if (axes == 0) return false;
    const width = 5 + axes;
    var rest = data[2..];
    while (rest.len != 0) {
        if (rest.len < 12 + axes) return false;
        const a: *State = @ptrCast(rest.ptr);
        const values = rest[12..][0..axes];
        rest = rest[12 + axes ..];
        const count = size(a.partners, rest.len / width) orelse return false;
        const partners = rest[0 .. count * width];
        rest = rest[count * width ..];
        a.action = 0;
        var total: f64 = 0;
        for (0..count) |i| total += partners[i * width];
        const gdp = @max(1, a.gdp);
        for (0..count) |i| {
            const b = partners[i * width ..][0..width];
            const overlord = b[4] != 0;
            if (!overlord and (a.subject != 0 or a.subjects != 0 or b[2] != 0 or a.living == 0 or b[1] < 1.4 * a.gdp)) continue;
            const trust = b[3];
            if (overlord and (trust < -45 or b[2] == 2)) {
                a.action = 1;
                a.choice = @floatFromInt(i);
                break;
            }
            const share = if (total > 0) 100 * b[0] / total else 0;
            const economic = share * @min(1, (100 * b[0] / gdp) / 5);
            if (!overlord and economic < 40) continue;
            var distance: f64 = 0;
            for (values, b[5..]) |x, y| distance += @abs(x - y);
            const affinity = 100 - distance / data[0];
            const scale = @max(-12, @min(12, @log2(@max(1, b[1]) / gdp) * 3));
            const acceptance = @round(@max(0, @min(100, 0.42 * economic + 0.22 * affinity + 0.23 * trust + 0.3 * (50 - a.autonomy) + scale)));
            if (overlord) {
                a.choice = @floatFromInt(i);
                if (b[2] == 0 and a.living != 0 and a.age >= data[1] * 10 and trust >= 65 and economic >= 65 and affinity >= 75 and acceptance >= 75 and a.autonomy < 35) {
                    a.action = 2;
                } else {
                    a.action = 3;
                    a.trust = @max(-100, @min(100, trust + (affinity - a.autonomy + economic * 0.4) / 18));
                }
                break;
            }
            if (acceptance >= 60 and (a.action == 0 or acceptance > a.acceptance)) {
                a.action = 4;
                a.choice = @floatFromInt(i);
                a.acceptance = acceptance;
                a.economic = economic;
                a.trust = trust;
            }
        }
        if (a.action != 0 and a.action != 3) break;
    }
    return true;
}

test "settlers in transit keep a state alive but cannot inherit" {
    var rows = [_]f64{ 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 4 };
    try std.testing.expect(presence(&rows));
    try std.testing.expectEqualSlices(f64, &.{ 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0 }, rows[2..14]);
}

test "succession follows earlier absorption, respecting the landed order on ties" {
    var rows = [_]f64{ 4, 2, -2, -2, -1, -1, 1, 0, 2, -1, -1, -1, 4, 4, 3, -1, 2, -1, 0, 15 };
    try std.testing.expect(successors(&rows));
    try std.testing.expectEqual(1, rows[11]);
    try std.testing.expectEqual(1, rows[17]);
}

test "a strong patron may merge after ten years, or release after hostility" {
    var rows = [_]f64{ 1, 365.2425, 1, 1, 4000, 15, 1e6, 0, 1, 0, 0, 0, 0, 0, 15, 60000, 1e8, 0, 95, 1, 15 };
    try std.testing.expect(review(&rows));
    try std.testing.expectEqual(2, rows[9]);
    rows[18] = -46;
    try std.testing.expect(review(&rows));
    try std.testing.expectEqual(1, rows[9]);
}
