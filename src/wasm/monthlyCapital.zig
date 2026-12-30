const std = @import("std");
const maintenance = @import("monthlyUpkeep.zig");
const Site = @import("siteUpkeep.zig").Site;
const Head = extern struct {
    site: f64,
    owners: f64,
    projects: f64,
    kit: f64,
    held: f64,
    used: f64,
};
const Owner = extern struct {
    item: f64,
    link: f64,
    opening: f64,
    capacity: f64,
    active: f64,
    closing: f64,

    fn spare(o: Owner) f64 {
        return if (o.active == 0) 0 else 0.25 * @max(0, o.closing - 0.45 * o.capacity);
    }
};
const Job = extern struct {
    quantity: f64,
    credit: f64,
    bill: f64,
    loan: f64,
    own: f64,
};

fn count(x: f64, max: usize) ?usize {
    if (!(x >= 0 and x <= @as(f64, @floatFromInt(max))) or @floor(x) != x) return null;
    return @intFromFloat(x);
}
fn take(comptime T: type, data: *[]f64, n: f64) ?[]T {
    const w = @sizeOf(T) / 8;
    const length = (count(n, data.len / w) orelse return null) * w;
    const out: []T = @ptrCast(data.*[0..length]);
    data.* = data.*[length..];
    return out;
}

// Price each month's purchases after physical repairs. Local subscribers
// finance a new factory from their own balances after equipment renewal.
// Public money and other funds may still finance the remainder on posting.
pub fn run(data: []f64, work: []const f64, renewal: []const f64, stock: []const f64, price: f64) bool {
    if (data.len == 0) return true;
    const n = stock.len / 4;
    var rest = data;
    while (rest.len > 0) {
        const h = &(take(Head, &rest, 1) orelse return false)[0];
        const at = count(h.site, n) orelse return false;
        if (at >= n) return false;
        const owners = take(Owner, &rest, h.owners) orelse return false;
        const jobs = orders(&rest, h.projects, owners.len) orelse return false;
        for (owners) |*o| {
            if (o.link != -1) {
                const k = count(o.link, renewal.len) orelse return false;
                if (k == renewal.len) return false;
                o.opening = renewal[k];
            }
            o.closing = o.opening;
        }
        const k = 4 * at;
        h.kit = stock[k + 2];
        project(h, owners, jobs, stock[k], stock[k + 1], stock[k + 3], work, price) orelse return false;
    }
    return true;
}

const width = @sizeOf(Job) / 8;
fn orders(rest: *[]f64, n: f64, firms: usize) ?[]f64 {
    const stride = width + firms;
    const length = (count(n, rest.len / stride) orelse return null) * stride;
    const out = rest.*[0..length];
    rest.* = rest.*[length..];
    return out;
}

fn project(h: *Head, owners: []Owner, jobs: []f64, held: f64, used: f64, grant: f64, work: []const f64, price: f64) ?void {
    h.held = held;
    h.used = used;
    var room = grant;
    var kit = h.kit;
    var remaining = jobs;
    while (remaining.len != 0) {
        const job = &(take(Job, &remaining, 1) orelse return null)[0];
        if (remaining.len < owners.len) return null;
        const charges = remaining[0..owners.len];
        remaining = remaining[owners.len..];
        const k = count(job.quantity, work.len) orelse return null;
        if (k >= work.len) return null;
        const brought = @min(kit, work[k]);
        kit -= brought;
        if (!(kit > 1e-9)) kit = 0;
        job.bill = @min(work[k] - brought, h.held) * price;
        job.loan = @min(0.6 * job.bill, job.credit);
        job.own = 0;
        if (!(job.bill > 0)) continue;
        var cash: f64 = 0;
        for (owners) |o| cash += o.spare();
        job.own = @min(job.bill - job.loan, cash);
        if (job.own > 0) {
            for (owners, charges) |*o, *charge| {
                const paid = o.spare() * job.own / cash;
                charge.* = paid;
                o.closing -= paid;
            }
        }
        const subsidy = @min(room, job.bill - job.own - job.loan);
        room -= subsidy;
        const bought = (job.own + job.loan + subsidy) / price;
        h.held = @max(0, h.held - bought);
        h.used += bought;
    }
}

pub fn balance(data: []f64, site: usize, item: usize, initial: f64) f64 {
    var rest = data;
    const key: f64 = @floatFromInt(site);
    const product: f64 = @floatFromInt(item);
    while (rest.len > 0) {
        const h = &(take(Head, &rest, 1) orelse return initial)[0];
        if (h.site > key) break;
        const owners = take(Owner, &rest, h.owners) orelse return initial;
        _ = orders(&rest, h.projects, owners.len) orelse return initial;
        if (h.site == key) {
            for (owners) |o| if (o.item == product and o.opening == initial) return o.closing;
            break;
        }
    }
    return initial;
}

test "building owner contributions use post-renewal cash and preserve working capital" {
    var h = std.mem.zeroes(Head);
    h.kit = 1;
    var owners = std.mem.zeroes([2]Owner);
    owners[0].active = 1;
    owners[0].closing = 18;
    owners[1].active = 1;
    owners[1].capacity = 20;
    owners[1].closing = 15;
    var site = std.mem.zeroes(Site);
    site.held = 8;
    site.used = 4;
    var jobs = std.mem.zeroes([width + 2]f64);
    jobs[1] = 2;
    try std.testing.expect(project(&h, &owners, &jobs, site.held, site.used, 0, &.{5}, 2) != null);
    try std.testing.expectEqual(6, jobs[4]);
    try std.testing.expectEqual(4.5, jobs[width]);
    try std.testing.expectEqual(1.5, jobs[width + 1]);
    try std.testing.expectEqual(4, h.held);
}

// No opening warehouse is overwritten. The final column records the
// predicted unspent allowance so TS can validate the entire district.
pub fn warehouses(out: []f64, upkeep: []f64, capital: []f64, housing: []const f64) bool {
    if (out.len % 4 != 0) return false;
    const n = out.len / 4;
    const lots = maintenance.lots(upkeep, n) orelse return false;
    if (housing.len != 0 and housing.len < 1 + 5 * n) return false;
    var rest = capital;
    while (rest.len > 0) {
        const h = &(take(Head, &rest, 1) orelse return false)[0];
        const i = count(h.site, n) orelse return false;
        if (i >= n) return false;
        const owners = take(Owner, &rest, h.owners) orelse return false;
        _ = orders(&rest, h.projects, owners.len) orelse return false;
        out[4 * i] = h.held;
        out[4 * i + 1] = h.used;
    }
    for (0..n) |i| {
        const k = 4 * i;
        // The local housing quote is a purchase, not a closing balance.
        const bought = if (housing.len != 0) @min(out[k], housing[1 + 5 * i + 2]) else 0;
        out[k] -= bought;
        out[k + 1] += bought;
        out[k + 2] = 0;
        out[k + 3] = out[k];
        if (lots.len != 0) @memcpy(out[k..][0..3], lots[k..][0..3]);
    }
    return lots.len == 0 or @import("regionalMaterials.zig").settle(out);
}

test "a factory purchase and household repairs draw from real warehouses after the bid" {
    var upkeep: [46 + 2 * 57]f64 = @splat(0);
    upkeep[44] = 2;
    upkeep[45] = 1;
    const lots = maintenance.lots(&upkeep, 2).?;
    @memcpy(lots, &[_]f64{ 1, 2, 6, 0, 8, 3, 3, 0 });
    const sites = maintenance.assets(&upkeep, 2).?;
    sites[0].held = 6;
    sites[1].held = 3;
    const homes = [_]f64{ 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0 };
    var bids = [_]f64{ 0, 0, 0, 0, 4, 2 };
    var out = [_]f64{ 6, 0, 0, 0, 3, 0, 0, 0 };
    try std.testing.expect(warehouses(&out, &upkeep, &bids, &homes));
    try std.testing.expectEqualSlices(f64, &.{ 0, 3, 6, 3, 6, 5, 3, 3 }, &out);
    try std.testing.expectEqual(1, lots[0]);
    try std.testing.expectEqual(8, lots[4]);
    try std.testing.expect(!warehouses(&out, &upkeep, bids[0..5], &homes));
    try std.testing.expect(!warehouses(&out, &upkeep, &bids, homes[0..10]));
}
