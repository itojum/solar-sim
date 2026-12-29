const std = @import("std");
const labor = @import("labor.zig");
const services = @import("services.zig");

pub const Site = extern struct {
    count: f64,
    payroll: f64,
    tax: f64,
    rate: f64,
    inflation: f64,
    unemployment: f64,
    vacancy: f64,
    welfare: f64,
    mode: f64,
};
pub const Shop = extern struct {
    count: f64,
    workers: f64,
    payroll: f64,
    closed: f64,
    reserves: f64,
    arrears: f64,
    delinquent: f64,
    customers: f64,
    merchants: f64,
    advanced: f64,
    float: f64,
    bridge: f64,
    hours: f64,
    notify: f64,
    item: f64,
    offset: f64,
    trained: f64,
    active: f64,
};
pub const Lot = extern struct {
    units: f64,
    weight: f64,
    stopped: f64,
    coop: f64,
    result: f64,
    lines: f64,
    premium: f64,
    exists: f64,
    reserves: f64,
    arrears: f64,
    delinquent: f64,
    workers: f64,
    payroll: f64,
    advanced: f64,
    customers: f64,
    merchants: f64,
    float: f64,
    capacity: f64,
    blocked: f64,
    eligible: f64,
    failed: f64,
    sharing: f64,
    expansion: f64,
    public: f64,
    trust: f64,
    bonus_rate: f64,
    added: f64,
    remainder: f64,
    strike: f64,
    quits: f64,
    duty: f64,
    appeal: [5]f64,

    fn openings(l: *const Lot) f64 {
        return if (l.stopped != 0) 0 else l.weight * @max(0, 3 - l.delinquent);
    }
};

fn unit(x: f64) f64 {
    return @min(1, @max(0, x));
}

// Preserve the cooperative's advances and assign the jobs that came with
// newly transferred rights before counting any hires.
pub fn sync(x: *const Shop, lots: []Lot) void {
    var cash: f64 = 0;
    var owed: f64 = 0;
    var fresh: f64 = 0;
    var cooperative: ?*Lot = null;
    for (lots) |*l| {
        if (l.coop != 0) cooperative = l;
        if (l.exists == 0) fresh += l.units else {
            cash += l.reserves;
            owed += l.arrears;
        }
    }
    if (cooperative) |c| {
        if (fresh > 0 and fresh < 10 and c.exists != 0) {
            var units = c.units + fresh;
            for (lots) |*l| {
                if (l.exists != 0) continue;
                l.workers = @round((c.workers * l.units) / units);
                c.workers -= l.workers;
                l.reserves = (@max(0, c.reserves - c.advanced) * l.units) / units;
                c.reserves -= l.reserves;
                units -= l.units;
                l.exists = 1;
            }
            fresh = 0;
        }
    }
    const balance = @max(0, x.reserves);
    const residual = (balance * (10 - fresh)) / 10;
    for (lots) |*l| {
        if (l.exists == 0) l.reserves = (balance * l.units) / 10 else if (cash > residual) l.reserves *= residual / cash else if (residual > cash) {
            const relief = @min(owed, residual - cash);
            l.reserves += (if (owed != 0) (relief * l.arrears) / owed else 0) + ((residual - cash - relief) * l.units) / (10 - fresh);
        }
        if (owed > x.arrears) l.arrears = (l.arrears * x.arrears) / owed else if (l.coop != 0 and x.arrears > owed) {
            l.arrears += x.arrears - owed;
            l.delinquent = @max(l.delinquent, x.delinquent);
        }
        if (l.arrears == 0) l.delinquent = 0;
    }
}

fn preferences(b: *const Site, x: *const Shop, lots: []Lot, retained: f64) void {
    const stress = unit((b.unemployment - 0.05) / 0.15);
    const expansion = unit((b.vacancy - 0.05) / 0.15);
    const comfort = unit((b.welfare - 0.8) / 0.2);
    const groups = [_]f64{
        35 + 15 * unit((b.inflation - 0.02) / 0.1) + 5 * expansion,
        25 + 20 * stress + @as(f64, if (x.arrears != 0) 10 else 0),
        15 + 15 * expansion,
        10 + 5 * comfort,
        15 + 5 * comfort + 5 * unit((x.hours - 40) / 4),
    };
    var size: f64 = 0;
    for (groups) |g| size += g;
    for (lots) |*l| {
        const bonus = if (l.payroll != 0 and l.arrears == 0) unit(l.premium / (0.08 * l.payroll)) else 0;
        const paid: f64 = if (l.arrears != 0 or l.failed != 0) 0 else if (l.payroll != 0) unit(l.reserves / (2 * l.payroll)) else 0.5;
        const cover = if (l.workers != 0) unit((5 * l.workers) / (retained * l.weight)) else 0.5;
        l.appeal = .{ 0.75 * bonus + 0.25 * (l.sharing / 100), paid, 0.5 * (l.expansion / 100) + 0.5 * unit(l.lines / @max(1, l.units)), (l.public + l.trust) / 200, cover };
        for (&l.appeal) |*a| a.* = l.openings() * (0.75 + 0.5 * a.*);
        l.added = 0;
    }
    for (groups, 0..) |g, i| {
        var total: f64 = 0;
        for (lots) |*l| total += l.appeal[i];
        if (total != 0) for (lots) |*l| {
            l.added += (g / size) * (l.appeal[i] / total);
        };
    }
}

pub fn assign(b: *const Site, x: *Shop, lots: []Lot) void {
    var retained: f64 = 0;
    var weight: f64 = 0;
    for (lots) |*l| {
        retained += l.workers;
        weight += l.openings();
    }
    const hiring = x.workers >= retained and weight > 0;
    var left = if (hiring) x.workers - retained else x.workers;
    x.notify = if (hiring and left > 0) 1 else 0;
    const choice = b.mode == 0 and x.notify != 0 and retained > 0;
    if (choice) preferences(b, x, lots, retained);
    var pool = if (choice) 1 else if (hiring) weight else retained;
    for (lots) |*l| {
        const n = if (choice) l.added else if (hiring) l.openings() else l.workers;
        l.added = if (pool > 0) @min(left, @round((left * n) / pool)) else 0;
        l.workers = (if (hiring) l.workers else 0) + l.added;
        left -= l.added;
        pool -= n;
    }
    if (left != 0) lots[0].workers += left;
}

pub fn distribute(x: *Shop, lots: []Lot, supplement: bool) f64 {
    var base = x.payroll;
    if (!supplement) for (lots) |*l| {
        base -= l.premium;
    };
    base = @max(0, base);
    var added: f64 = 0;
    const liquid = @max(0, x.reserves - x.customers - x.merchants - @max(x.advanced, x.float) - x.bridge);
    for (lots) |*l| {
        l.payroll = base * (if (x.workers != 0) l.workers / x.workers else l.units / 10);
        if (!supplement) {
            l.payroll += l.premium;
            continue;
        }
        l.premium = std.math.nan(f64);
        if (l.eligible == 0 or l.failed != 0 or l.stopped != 0 or !(l.result > 0) or l.workers == 0 or l.payroll == 0 or l.arrears != 0 or l.blocked != 0) continue;
        const spare = @max(0, l.reserves - @max(l.payroll, 0.45 * l.capacity) - l.customers - l.merchants - @max(l.advanced, l.float));
        const free = @min(liquid, spare) - 2 * l.payroll;
        if (free <= 0) continue;
        l.premium = (l.bonus_rate / 100) * @min(0.08 * l.payroll, 0.1 * l.result, free);
        l.payroll += l.premium;
        added += l.premium;
    }
    x.payroll += added;
    return added;
}

fn disputes(x: *const Shop, lots: []Lot, row: []f64) void {
    var idle: f64 = 0;
    var departures: f64 = 0;
    var blocked: f64 = 0;
    var sum: f64 = 0;
    var units: f64 = 0;
    for (lots) |*l| {
        var result: [3]f64 = undefined;
        labor.dispute(&.{ l.workers, l.arrears, l.payroll, l.delinquent, l.remainder, 0 }, &result);
        l.quits = result[0];
        l.strike = result[1];
        l.remainder = result[2];
        l.workers -= l.quits;
        departures += l.quits;
        if (x.item == -1 or l.stopped == 0) idle += l.workers * l.strike;
        blocked += l.weight * (if (l.stopped != 0) 3 else @min(3, l.delinquent));
        if (l.stopped == 0) {
            units += l.units;
            if (l.coop == 0) sum += l.units * ((l.trust - 50) / 50);
        }
    }
    row[1] = departures;
    row[2] = if (departures < x.workers) idle / (x.workers - departures) else 0;
    if (row.len > 6) {
        row[12] = if (units > 0) sum / units else 0;
        row[18] = blocked / 10;
        if (row[20] == -2) row[20] = if (row[17] >= 3 or blocked != 0) 0 else -1;
        if (row[21] == -2) row[21] = if (row[17] >= 3 or blocked > 0) 1 else 0;
    }
}

fn index(n: f64, limit: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(limit)) and n == @floor(n))) return null;
    return @intFromFloat(n);
}

fn process(data: []f64, target: []f64, width: usize) bool {
    var rest = data;
    while (rest.len > 0) {
        if (rest.len < 9) return false;
        const b: *Site = @ptrCast(rest.ptr);
        rest = rest[9..];
        const count = index(b.count, rest.len / 18) orelse return false;
        var total: f64 = 0;
        for (0..count) |_| {
            if (rest.len < 18) return false;
            const x: *Shop = @ptrCast(rest.ptr);
            rest = rest[18..];
            const n = index(x.count, rest.len / 36) orelse return false;
            if (n < 2) return false;
            const lots: []Lot = @ptrCast(rest[0 .. 36 * n]);
            rest = rest[36 * n ..];
            if (b.mode == 0 and (x.closed != 0 or x.workers == 0 or x.payroll == 0)) {
                x.active = 0;
                continue;
            }
            x.active = 1;
            sync(x, lots);
            assign(b, x, lots);
            if (b.mode == 0 or b.mode == 1) {
                total += distribute(x, lots, b.mode == 0);
            } else {
                const at = index(x.offset, target.len) orelse return false;
                if (width > target.len - at) return false;
                if (b.mode == 2 and (width == 6 or width == 22)) {
                    disputes(x, lots, target[at..][0..width]);
                } else if (b.mode == 3 and width == 1) {
                    var duty: f64 = 0;
                    for (lots) |*l| {
                        l.duty = if (l.stopped == 0) l.workers * (1 - l.strike) else 0;
                        duty += l.duty * (l.weight / l.units);
                    }
                    target[at] = if (x.workers != 0) (duty * @min(x.trained, x.workers)) / x.workers else 0;
                } else return false;
            }
        }
        if (total != 0) {
            b.payroll += total;
            b.tax = b.payroll * b.rate;
        }
    }
    return true;
}
pub fn pay(data: []f64) bool {
    return process(data, &.{}, 0);
}
pub fn market(data: []f64) bool {
    if (data.len < 3) return false;
    const end = index(data[0], data.len) orelse return false;
    if (end < 3) return false;
    const rows = data[2..end];
    if (data[1] == 0) {
        const size = index(data[2], rows.len - 1) orelse return false;
        const input = rows[1..][0..size];
        const out = rows[1 + size ..];
        return process(data[end..], input, 6) and labor.renew(input, out) == out.len and out.len != 0;
    }
    return process(data[end..], rows, 22) and labor.largeRecruit(rows);
}
pub fn network(data: []f64) bool {
    if (data.len < 1) return false;
    const end = index(data[0], data.len) orelse return false;
    if (end == 0) return false;
    return process(data[end..], data[1..end], 1) and services.network(data[1..end]);
}

test "new rights retain jobs and advances; only spare funds pay supplements" {
    var site = std.mem.zeroes(Site);
    var x = std.mem.zeroes(Shop);
    x.workers = 100;
    x.payroll = 50;
    x.reserves = 500;
    var lots = std.mem.zeroes([2]Lot);
    lots[0].units = 7;
    lots[0].exists = 1;
    lots[0].coop = 1;
    lots[0].workers = 100;
    lots[0].reserves = 500;
    lots[0].advanced = 100;
    lots[1].units = 3;
    lots[1].eligible = 1;
    lots[1].result = 100;
    lots[1].bonus_rate = 100;
    sync(&x, &lots);
    assign(&site, &x, &lots);
    try std.testing.expectEqual(30, lots[1].workers);
    try std.testing.expectEqual(120, lots[1].reserves);
    try std.testing.expectEqual(1.2, distribute(&x, &lots, true));
    try std.testing.expectEqual(51.2, x.payroll);
}
test "pay ledger requires complete lot rows and valid offsets" {
    var data = @as([99]f64, @splat(0));
    data[0] = 1;
    data[9] = 2;
    try std.testing.expect(pay(&data));
    try std.testing.expect(!pay(data[0..98]));
    try std.testing.expect(!market(&data));
    try std.testing.expect(!network(&data));
}

// The review already has the business Cash rows for all operators. Reuse
// two result slots for initial ownership until the provider is settled.
pub fn review(data: []f64) bool {
    if (data.len < 1) return false;
    var rest = data[1..];
    while (rest.len != 0) {
        if (rest.len < 5) return false;
        const firms = index(rest[0], 8) orelse return false;
        rest = rest[5..];
        for (0..firms) |_| {
            if (rest.len < 47) return false;
            const n = index(rest[16], 10) orelse return false;
            var x = std.mem.zeroes(Shop);
            x.reserves = rest[28];
            x.arrears = rest[31];
            x.delinquent = rest[32];
            rest = rest[47..];
            if (n == 0) continue;
            if (rest.len < n * 35) return false;
            // Ten rights per workplace, with at least one right per lot.
            var temp: [10]Lot = undefined;
            const lots = temp[0..n];
            for (lots, 0..) |*l, i| {
                const r = rest[35 * i ..];
                l.* = std.mem.zeroes(Lot);
                l.units = r[0];
                l.exists = r[6];
                l.coop = r[7];
                l.reserves = r[16];
                l.arrears = r[19];
                l.delinquent = r[20];
                l.advanced = r[23];
                l.workers = r[25];
            }
            sync(&x, lots);
            for (lots) |*l| {
                rest[16] = l.reserves;
                rest[19] = l.arrears;
                rest[20] = l.delinquent;
                rest[25] = l.workers;
                rest = rest[35..];
            }
        }
    }
    return services.review(data);
}

const Bank = @import("companyGrowth.zig").Bank;

// The previous wage round has already reserved premium pay. Reconcile
// operator books before using that payroll to price new working capital.
// Vacancies are never advertised in this pass, so the five preference
// words instead carry exposure index, sales, inputs, inventory and lock.
pub fn advance(data: []f64) bool {
    if (data.len < 3) return false;
    const nb = index(data[0], (data.len - 3) / 11) orelse return false;
    const banks: []Bank = @ptrCast(data[3..][0 .. 10 * nb]);
    const stress = data[3 + 10 * nb ..][0..nb];
    var rest = data[3 + 11 * nb ..];
    const ne = index(data[1], rest.len) orelse return false;
    const exposure = rest[0..ne];
    @memset(exposure, 0);
    rest = rest[ne..];
    const loans = index(data[2], rest.len / 2) orelse return false;
    for (0..loans) |_| {
        const i = index(rest[0], ne) orelse return false;
        if (i == ne) return false;
        exposure[i] += rest[1];
        rest = rest[2..];
    }
    if (!pay(rest)) return false;
    if (rest.len < 9 or rest[8] != 1) return false;
    rest = rest[9..];
    while (rest.len != 0) {
        if (rest.len < 18) return false;
        const x: *Shop = @ptrCast(rest.ptr);
        const j = index(x.offset, nb) orelse return false;
        if (j == nb) return false;
        const bank = &banks[j];
        rest = rest[18..];
        const n = index(x.count, rest.len / 36) orelse return false;
        const lots: []Lot = @ptrCast(rest[0 .. 36 * n]);
        rest = rest[36 * n ..];
        x.trained = bank.rate + 0.02;
        for (lots) |*l| {
            const id, const sales, const inputs, const stock, const locked = l.appeal;
            l.added = 0;
            if (locked != 0 or l.stopped != 0 or l.delinquent >= 3 or sales <= 0 or l.result <= 0) continue;
            const bills = @max(inputs + l.payroll, sales - l.result, 0);
            const need = bills + @max(0, stock) + l.arrears - l.reserves;
            const gap = @min(need, 0.4 * sales, 3 * l.result);
            if (!(gap > 1e-9)) continue;
            const i = index(id, ne) orelse return false;
            const used = if (i == ne) 0 else exposure[i];
            const paid = @min(gap, bank.room(used) * (1 - stress[j]));
            if (!(paid > 1e-9)) continue;
            bank.lend(paid);
            if (i != ne) exposure[i] += paid;
            x.reserves += paid;
            l.reserves += paid;
            l.added = paid;
        }
    }
    return true;
}
test "operator advances respect existing borrowing and are drawn once" {
    var data: [116]f64 = @splat(0);
    data[0..3].* = .{ 1, 1, 1 };
    data[3..13].* = .{ 1, 1000, 0, 100, 20, 0.04, 0, 0, 0, 0 };
    data[15..17].* = .{ 0, 20 };
    data[17] = 1;
    data[25] = 1;
    data[26..29].* = .{ 2, 10, 10 };
    const lots: []Lot = @ptrCast(data[44..]);
    for (lots) |*l| {
        l.units = 5;
        l.weight = 5;
        l.result = 5;
        l.appeal = .{ 0, 20, 0, 0, 0 };
    }
    try std.testing.expect(advance(&data));
    try std.testing.expectEqual(5, lots[0].added);
    try std.testing.expectEqual(0, lots[1].added);
    try std.testing.expectEqual(995, data[4]);
}
