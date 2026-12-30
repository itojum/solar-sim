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
pub fn run(data: []f64, work: []const f64, renewal: []const f64, upkeep: []f64, locations: f64, price: f64) bool {
    if (data.len == 0) return true;
    const n = count(locations, upkeep.len) orelse return false;
    const sites = maintenance.assets(upkeep, n) orelse return false;
    var rest = data;
    while (rest.len > 0) {
        const h = &(take(Head, &rest, 1) orelse return false)[0];
        const at = count(h.site, sites.len) orelse return false;
        if (at >= sites.len) return false;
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
        project(h, owners, jobs, &sites[at], work, price) orelse return false;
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

fn project(h: *Head, owners: []Owner, jobs: []f64, site: *const Site, work: []const f64, price: f64) ?void {
    h.held = site.held;
    h.used = site.used;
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
        const bought = (job.own + job.loan) / price;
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
    try std.testing.expect(project(&h, &owners, &jobs, &site, &.{5}, 2) != null);
    try std.testing.expectEqual(6, jobs[4]);
    try std.testing.expectEqual(4.5, jobs[width]);
    try std.testing.expectEqual(1.5, jobs[width + 1]);
    try std.testing.expectEqual(4, h.held);
}
