const std = @import("std");
const rules = @import("rules.zig");
const quarter = 90.0 / 365.2425;

fn size(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(limit)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}

// Each loan reports a cash delta. Apply deltas in the original book order
// so a branch collection or a foreclosure can intervene between repayments.
pub fn repayments(data: []f64) bool {
    var rest = data;
    while (rest.len > 0) {
        const kind = rest[0];
        const r = rest[1..];
        if (kind == 1) {
            if (r.len < 19) return false;
            const info: *const rules.Firm = @ptrCast(&r[0]);
            const result = rules.firm(info.*);
            r[0..10].* = result;
            rest = r[19..];
        } else if (kind == 2) {
            if (r.len < 5) return false;
            const n = size(r[4], (r.len - 5) / 3) orelse return false;
            const groups = r[5..][0 .. 3 * n];
            var free: f64 = 0;
            for (0..n) |i| free += @max(0, groups[3 * i] - 2 * groups[3 * i + 1]);
            const interest = r[0] * r[1] * quarter;
            const due = interest + @min(r[0], r[2] / 80 * (1 + r[3]));
            const paid = @min(free, due);
            if (paid > 0) for (0..n) |i| {
                const g = groups[3 * i ..][0..3];
                const surplus = @max(0, g[0] - 2 * g[1]);
                g[0] -= surplus * paid / free;
                g[2] -= surplus * @min(interest, paid) / free;
            };
            r[0] -= @max(0, paid - interest);
            r[1] = paid;
            r[3] = if (paid + 1e-9 < due) r[3] + 1 else 0;
            rest = r[5 + 3 * n ..];
        } else if (kind == 3 or kind == 5 or kind == 6) {
            if (r.len < 9) return false;
            const closed = kind == 3 and r[7] != 0;
            const operator = kind == 6;
            const interest = if (closed) 0 else if (operator) r[0] * r[1] * 90 / 365.2425 else r[0] * r[1] * quarter;
            const due = if (closed) r[0] else @min(r[0], r[2] / r[3] + r[4]);
            const amount = if (operator) @min(due + interest, @max(0, r[6]), r[7]) else r[6];
            const charge = @min(amount, interest);
            const principal = @min(due, amount - charge);
            r[6] -= charge + principal;
            r[0] -= principal;
            r[4] = due - principal;
            const missed = if (operator) amount + 1e-9 < due + interest else r[4] > 1e-9 or charge + 1e-9 < interest;
            r[5] = if (missed) r[5] + 1 else 0;
            if (kind == 5) r[7] = @min(r[0], r[2] / r[3] + r[4]) + r[0] * r[1] * quarter;
            r[1] = if (operator) amount else charge + principal;
            r[2] = charge;
            r[8] = 0;
            if (kind == 3 and (closed or r[5] >= 4) and r[0] > 0) {
                r[8] = r[0];
                r[0] = 0;
                r[4] = 0;
            }
            rest = r[9..];
        } else if (kind == 7) {
            if (r.len < 3) return false;
            const interest = r[0] * r[1] * quarter;
            const paid = @min(@max(0, r[2]), interest);
            r[0] = paid;
            r[1] = if (paid + 1e-9 < interest) 1 else 0;
            r[2] -= paid;
            rest = r[3..];
        } else if (kind == 4) {
            if (r.len < 7) return false;
            const n = size(r[5], (r.len - 7) / 2) orelse return false;
            const draws = r[7..][0 .. 2 * n];
            var protected = r[1];
            const abandoned = r[4] != 0;
            for (0..n) |i| {
                const due = draws[2 * i];
                const amount = draws[2 * i + 1];
                if (abandoned or r[3] >= due + 270) {
                    draws[2 * i] = -1;
                    r[0] -= amount;
                } else {
                    draws[2 * i] = if (due <= r[3]) 1 else 0;
                    protected += amount;
                }
            }
            r[6] = 0;
            if (r[0] - protected > 1e-8) {
                r[2] += 1;
                if (r[2] >= 4 or abandoned) {
                    r[6] = r[0] - protected;
                    r[0] = protected;
                    r[2] = 0;
                }
            } else r[2] = 0;
            rest = r[7 + 2 * n ..];
        } else return false;
    }
    return true;
}

const Bank = extern struct {
    cash: f64,
    loans: f64,
    deposits: f64,
    funding: f64,
    equity: f64,
    loss: f64,
    stress: f64,
    crisis: f64,
    has_pool: f64,
    base_rate: f64,
    rate: f64,
    returned: f64,
};
pub fn banks(data: []f64) bool {
    if (data.len % 12 != 0) return false;
    const books: []Bank = @ptrCast(data);
    for (books) |*b| {
        const assets = b.cash + b.loans;
        const losses = if (b.loss != 0) @min(1, b.loss / @max(1e-9, b.equity)) else 0;
        b.deposits = @min(b.deposits, assets);
        b.funding = @min(b.funding, assets - b.deposits);
        b.equity = assets - b.deposits - b.funding;
        const distressed = if (assets > 0) @max(0, 1 - b.equity / (assets * 0.1)) else 0;
        b.stress = std.math.clamp(b.stress * 0.78 + losses + distressed * 0.22, 0, 1);
        b.crisis = if (b.stress > (if (b.crisis != 0) @as(f64, 0.22) else 0.6)) 1 else 0;
        b.returned = 0;
        if (b.funding != 0 and b.has_pool != 0) {
            const interest = @min(b.cash, b.equity, b.funding * b.base_rate * quarter);
            b.cash -= interest;
            b.equity -= interest;
            const repaid = @min(b.funding, @max(0, b.cash - 0.25 * b.deposits));
            b.cash -= repaid;
            b.funding -= repaid;
            b.returned = interest + repaid;
        }
        b.rate = std.math.clamp(b.rate + 0.024 + b.stress * 0.15, 0.015, 0.3);
    }
    return true;
}

test "interest, fourth missed payment and ageing independent imports" {
    var rows = [_]f64{
        3,   20, 0.05, 20, 12,  0, 3, 0, 0,   0,
        4,   30, 10,   2,  400, 0, 2, 0, 100, 7,
        300, 13,
    };
    try std.testing.expect(repayments(&rows));
    try std.testing.expect(rows[9] == 20 and rows[1] == 0);
    try std.testing.expect(rows[11] == 23 and rows[18] == -1 and rows[20] == 1);
    try std.testing.expect(!repayments(rows[10..19]));
}
test "funding absorbs losses before deposits" {
    var b = [_]f64{ 40, 0, 90, 8, 10, 60, 0, 0, 0, 0, 0.02, 0 };
    try std.testing.expect(banks(&b));
    try std.testing.expect(b[2] == 40 and b[3] == 0 and b[4] == 0 and b[7] == 1);
}

// Registers include passengers and foreign holders. Compute contributions
// from opening savings, before dividends or redemptions from any bank.
const Holder = extern struct { savings: f64, income: f64, spent: f64, target: f64, free: f64, paid: f64 };
const Fund = extern struct { cash: f64, deposits: f64, equity: f64, loans: f64, crisis: f64, n: f64 };
const Unit = extern struct { holder: f64, units: f64, eligible: f64, changed: f64 };

pub fn subscriptions(data: []f64) bool {
    if (data.len < 1) return false;
    const n = size(data[0], (data.len - 1) / 6) orelse return false;
    const people: []Holder = @ptrCast(data[1..][0 .. n * 6]);
    for (people) |*g| {
        g.free = @max(0, g.savings - @max(2 * g.spent, g.target));
        g.paid = 0;
    }
    var rest = data[1 + 6 * n ..];
    while (rest.len > 0) {
        if (rest.len < 6) return false;
        const b: *Fund = @ptrCast(&rest[0]);
        const m = size(b.n, (rest.len - 6) / 4) orelse return false;
        if (n == 0 and m != 0) return false;
        const units: []Unit = @ptrCast(rest[6..][0 .. m * 4]);
        rest = rest[6 + 4 * m ..];
        var shares: f64 = 0;
        var total: f64 = 0;
        for (units) |*u| {
            const id = size(u.holder, n - 1) orelse return false;
            if (u.eligible != 0) total += people[id].free else shares += u.units;
            u.changed = 0;
        }
        const spare = @max(0, b.cash - 0.25 * b.deposits);
        const release = @min(spare * 0.25, b.deposits);
        const dividend = @min(spare - release, @max(0, b.equity - @max(b.deposits * 0.25, b.loans * 0.2)));
        if (shares > 0) {
            b.cash -= release + dividend;
            b.deposits -= release;
            b.equity -= dividend;
            for (units) |*u| {
                if (u.eligible != 0 or u.units == 0) continue;
                const g = &people[@intFromFloat(u.holder)];
                g.savings += (release + dividend) * u.units / shares;
                g.income += dividend * u.units / shares;
                g.paid = 1;
                u.units = u.units / shares * (b.deposits + b.equity);
                u.changed = 1;
            }
        }
        if (total <= 0) continue;
        const entry = @min(total * 0.035, @max(0, 0.14 * total - b.deposits - b.equity));
        if (entry <= 0) continue;
        const capital = entry * (if (b.crisis != 0) @as(f64, 0.5) else 0.16);
        b.equity += capital;
        b.deposits += entry - capital;
        b.cash += entry;
        for (units) |*u| {
            if (u.eligible == 0) continue;
            const g = &people[@intFromFloat(u.holder)];
            if (g.free <= 0) continue;
            const payment = entry * g.free / total;
            g.savings -= payment;
            u.units = payment;
            u.changed = 1;
        }
    }
    return true;
}

test "bank subscriptions use opening deposits even after a foreign dividend" {
    var rows = [_]f64{ 1, 100, 0, 0, 0, 0, 0, 200, 50, 50, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0 };
    try std.testing.expect(subscriptions(&rows));
    try std.testing.expectApproxEqAbs(@as(f64, 3.5), rows[17], 1e-14);
    try std.testing.expect(rows[2] > 0);
}

const Site = extern struct {
    id: f64,
    exports: f64,
    unrest: f64,
    damage: f64,
    fn first(_: void, a: Site, b: Site) bool {
        return if (a.exports == b.exports) a.id < b.id else a.exports > b.exports;
    }
};

// Replace exports by the rank, then sort the fixed-size prefix. Variable
// workplace rows follow in original order. Each fund owns its own members.
pub fn investment(data: []f64) bool {
    if (data.len == 0) return false;
    const n = size(data[0], (data.len - 1) / 4) orelse return false;
    const sites = std.mem.bytesAsSlice(Site, std.mem.sliceAsBytes(data[1..][0 .. 4 * n]));
    var rest = data[1 + 4 * n ..];
    for (sites) |*s| {
        if (rest.len == 0) return false;
        const m = size(rest[0], (rest.len - 1) / 2) orelse return false;
        var profit: f64 = 0;
        var revenue: f64 = 0;
        for (0..m) |i| {
            profit += rest[1 + 2 * i];
            revenue += rest[2 + 2 * i];
        }
        s.exports = (profit + 0.1 * s.exports * 30 / 365.2425) / @max(1, revenue) - s.unrest / 500 - s.damage;
        rest = rest[1 + 2 * m ..];
    }
    std.mem.sortUnstable(Site, sites, {}, Site.first);
    while (rest.len > 0) {
        const m = size(rest[0], (rest.len - 1) / 3) orelse return false;
        rest[0] = 0;
        for (0..m) |i| {
            const g = rest[1 + 3 * i ..];
            g[0] = @max(0, @min(0.01 * g[0], g[0] - @max(2 * g[1], g[2])));
            rest[0] += g[0];
        }
        rest = rest[1 + 3 * m ..];
    }
    return true;
}

const Bid = extern struct {
    project: f64,
    sponsor: f64,
    score: f64,
    free: f64,
    fn first(_: void, a: Bid, b: Bid) bool {
        if (a.score != b.score) return a.score > b.score;
        if (a.free != b.free) return a.free > b.free;
        if (a.project != b.project) return a.project < b.project;
        return a.sponsor < b.sponsor;
    }
};

pub fn bids(data: []f64) bool {
    if (data.len < 2) return false;
    const n = size(data[0], (data.len - 2) / 2) orelse return false;
    const offset = size(data[1], data.len) orelse return false;
    if (offset < 2 + 2 * n or (data.len - offset) % 4 != 0) return false;
    const out = std.mem.bytesAsSlice(Bid, std.mem.sliceAsBytes(data[offset..]));
    var rest = data[2 + 2 * n .. offset];
    var accepted: usize = 0;
    while (rest.len > 0) {
        if (rest.len < 9) return false;
        const start = size(rest[6], n) orelse return false;
        const end = size(rest[7], n) orelse return false;
        if (start > end) return false;
        var risk = rest[3];
        if (rest[4] >= 0) risk += @max(0, 0.06 + (100 - rest[4]) / 400 - rest[5] / 1000);
        for (start..end) |i| {
            const free = data[2 + 2 * i];
            if (free < rest[1] * 0.2) continue;
            const score = rest[2] - risk - @as(f64, if (data[3 + 2 * i] == rest[8]) 0 else 0.035);
            if (score <= 0) continue;
            if (accepted == out.len) return false;
            out[accepted] = .{ .project = rest[0], .sponsor = @floatFromInt(i), .score = score, .free = free };
            accepted += 1;
        }
        rest = rest[9..];
    }
    std.mem.sortUnstable(Bid, out[0..accepted], {}, Bid.first);
    data[0] = @floatFromInt(accepted);
    return true;
}

test "regional order and the savings buffer survive equal returns" {
    var data = [_]f64{ 2, 0, 0, 0, 0, 1, 0, 0, 0, 1, 10, 100, 1, 20, 200, 2, 100, 50, 0, 100, 20, 99.5 };
    try std.testing.expect(investment(&data));
    try std.testing.expect(data[1] == 0 and data[5] == 1);
    try std.testing.expect(data[15] == 0.5 and data[16] == 0 and data[19] == 0.5);
}

test "a bid must clear the minimum stake, then ties preserve sponsor order" {
    var data = [_]f64{ 3, 8 + 9, 20, 1, 20, 1, 19, 1, 0, 100, 0.5, 0, -1, 0, 0, 3, 1 } ++ @as([12]f64, @splat(0));
    try std.testing.expect(bids(&data));
    try std.testing.expect(data[0] == 2 and data[18] == 0 and data[22] == 1);
    data[0] = 3;
    try std.testing.expect(!bids(data[0..21]));
}

test "branch reserves, operator wages and cargo interest stay separate" {
    var data = [_]f64{
        5, 80,  0,   80, 8, 0, 0, 12, 0,  0,
        6, 80,  0,   80, 4, 0, 3, 16, 12, 0,
        7, 100, 0.1, 1,
    };
    try std.testing.expect(repayments(&data));
    try std.testing.expect(data[1] == 70 and data[7] == 2 and data[8] == 10);
    try std.testing.expect(data[11] == 68 and data[12] == 12 and data[15] == 8 and data[16] == 4);
    try std.testing.expect(data[21] == 1 and data[22] == 1 and data[23] == 0);
}
