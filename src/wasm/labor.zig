const std = @import("std");

// A shared site has already settled disputes on each operator's ledger.
// For an independent workplace the last payroll determines the strike.
fn dispute(x: []const f64, result: []f64) void {
    if (x[5] != 0) {
        result[0..3].* = .{ x[1], x[2], -1 };
        return;
    }
    const staff = x[0];
    const debt = x[1];
    const exposure = if (debt != 0) @min(1, debt / (if (x[2] != 0) x[2] else debt)) else 0;
    const pressure = exposure * @min(1, x[3] / 3);
    const leaving = staff * pressure * 0.06 + x[4];
    const quits = @floor(leaving);
    result[0..3].* = .{ quits, if (x[3] >= 2 and staff > quits) 0.4 * pressure else 0, if (staff != 0 and debt != 0) leaving - quits else 0 };
}

fn limitGrant(count: f64, cap: f64, wage: *f64, hours: *f64) void {
    if (count > 0 and cap >= 0 and count * wage.* > cap) {
        hours.* *= cap / (count * wage.*);
        wage.* = cap / count;
    }
}

// The running totals allow sequential batches without changing sum order.
pub fn renew(x: []const f64, out: []f64) usize {
    if (x.len < 5 or (x.len - 5) % 10 != 0) return 0;
    const n = (x.len - 5) / 10;
    if (out.len < 6 + n * 8) return 0;
    var employed = x[1];
    var payroll = x[4];
    for (0..n) |i| {
        const row = x[5 + 10 * i ..][0..10];
        const result = out[6 + 8 * i ..][0..8];
        dispute(row, result);
        const count = row[0] - result[0];
        employed -= result[0];
        result[3] = count;
        result[4] = if (result[0] != 0) @ceil(row[6] * count / row[0]) else row[6];
        result[5] = row[7];
        result[6] = row[8];
        limitGrant(count, row[9], &result[5], &result[6]);
        result[7] = count * result[5];
        payroll += result[7];
    }
    const unemployed = x[0] - employed;
    out[0..6].* = .{ employed, unemployed, unemployed - x[2], if (x[0] != 0) unemployed / x[0] else 0, payroll, payroll * x[3] };
    return 6 + n * 8;
}

const Market = extern struct {
    force: f64,
    engineers: f64,
    skilled: f64,
    scientists: f64,
    secondary: f64,
    employed: f64,
    tax: f64,
    hours: f64,
    scale: f64,
    previous_force: f64,
};

const Offer = extern struct {
    prior: f64,
    old_debt_or_quits: f64,
    payroll_or_strike: f64,
    delinquent: f64,
    quit_remainder: f64,
    shared: f64,
    openings: f64,
    wage: f64,
    jobs: f64,
    share: f64,
    qualification: f64,
    credential: f64,
    reputation: f64,
    mobility: f64,
    office: f64,
    grant: f64,
    protected: f64,
    losses: f64,
    delay: f64,
    exit_remainder: f64,
    shift_wage: f64,
    share_service: f64,
    hours: f64,
    service_automation: f64,
};

const Contract = extern struct {
    quits: f64,
    strike: f64,
    quit_remainder: f64,
    workers: f64,
    specialists: f64,
    wage: f64,
    hours: f64,
    payroll: f64,
    dismissed: f64,
    exit_remainder: f64,
    trained_limit: f64,
    departures: f64,
    hired: f64,
    mobility: f64,
    service_offer: f64,
};

const Bid = struct {
    row: *const Offer,
    result: *Contract,
    specialists: f64,
    credential: f64,
    retained: f64,
    left: f64,
    weight: f64,
    share: f64 = 0,

    fn school(self: Bid) bool {
        return self.row.grant >= 0;
    }
    fn priority(few: f64, a: *Bid, b: *Bid) bool {
        const tiny = a.row.openings <= few;
        if (tiny != (b.row.openings <= few)) return tiny;
        return a.weight > b.weight;
    }
    fn largerShare(_: void, a: *Bid, b: *Bid) bool {
        return a.share > b.share;
    }
    fn lowerPay(_: void, a: *Bid, b: *Bid) bool {
        return a.row.wage < b.row.wage;
    }
    fn leave(self: *Bid, n: f64) void {
        self.retained -= n;
        self.result.workers -= n;
        self.result.departures += n;
    }
    fn requirement(self: Bid, schools: ?bool) f64 {
        return if (schools == null) self.row.qualification / 20 else self.credential;
    }
};

const header_width = @sizeOf(Market) / @sizeOf(f64);
const input_width = @sizeOf(Offer) / @sizeOf(f64);
const output_width = @sizeOf(Contract) / @sizeOf(f64);
const capacity = (4096 - header_width) / input_width;

// Allocate scarce credentials in wage order while preserving the sum order
// of the remaining pool after each pass.
fn ration(bids: []const *Bid, supply: f64, schools: ?bool) void {
    var pool = supply;
    var buffer: [capacity]*Bid = undefined;
    var n: usize = 0;
    var total: f64 = 0;
    for (bids) |b| {
        if (schools != null and b.school() != schools.?) continue;
        const needed = b.left * b.requirement(schools);
        if (!(needed > 0)) continue;
        buffer[n] = b;
        n += 1;
        total += needed;
    }
    if (total <= pool) return;
    while (n != 0) {
        var weight: f64 = 0;
        for (buffer[0..n]) |b| weight += b.weight * b.left * b.requirement(schools);
        const price = if (weight != 0) @max(0, pool) / weight else 0;
        var count: usize = 0;
        for (buffer[0..n]) |b| {
            if (price * b.weight < 1) {
                buffer[count] = b;
                count += 1;
            } else pool -= b.left * b.requirement(schools);
        }
        if (count == n) {
            for (buffer[0..n]) |b| b.left = @ceil(b.left * price * b.weight);
            return;
        }
        n = count;
    }
}

fn credentials(market: *const Market, bids: []const *Bid, few: f64) void {
    var engineers = market.engineers;
    var skilled = market.skilled;
    var scientists = market.scientists;
    var buffer: [capacity]*Bid = undefined;
    var n: usize = 0;
    for (bids) |b| {
        if (b.specialists == 0 and b.row.qualification == 0) continue;
        buffer[n] = b;
        n += 1;
    }
    const ranked = buffer[0..n];
    std.mem.sort(*Bid, ranked, few, Bid.priority);
    var required: f64 = 0;
    for (ranked) |b| {
        if (!b.school()) required += @ceil(b.retained * b.credential);
    }
    var open: [capacity]*Bid = undefined;
    var count: usize = 0;
    for (ranked) |b| {
        const ratio = b.credential;
        const qualification = b.row.qualification;
        const reserved = @ceil(b.retained * ratio);
        const pool = if (b.school()) &scientists else &engineers;
        const available = @max(0, pool.*);
        const assigned = if (!b.school() and required > available) @floor(available * reserved / required) else @min(available, reserved);
        if (!b.school()) required -= reserved;
        pool.* -= assigned;
        const trained = @min(if (ratio != 0) @floor(assigned / ratio + 1e-8) else b.retained, if (qualification != 0) @floor((skilled * 20 + 19) / qualification) else b.retained, b.retained);
        if (trained < b.retained) {
            b.result.trained_limit = trained;
        } else if (b.row.openings > few) {
            open[count] = b;
            count += 1;
        }
        skilled -= @floor(trained * qualification / 20);
    }
    ration(open[0..count], scientists, true);
    ration(open[0..count], engineers, false);
    ration(open[0..count], skilled, null);
    for (ranked) |b| {
        if (b.result.trained_limit >= 0) {
            b.left = 0;
            continue;
        }
        const ratio = b.credential;
        const qualification = b.row.qualification;
        const pool = if (b.school()) &scientists else &engineers;
        const current = @ceil(b.retained * ratio);
        const max = if (ratio != 0) @floor((current + @max(0, pool.*)) / ratio + 1e-8) else market.force;
        b.left = @max(0, @min(b.left, max - b.retained, if (qualification != 0) @floor(@max(0, skilled) * 20 / qualification) else market.force));
        pool.* -= @ceil((b.retained + b.left) * ratio) - current;
        skilled -= @floor(b.left * qualification / 20);
    }
    var secondary = @floor(@max(0, market.force - market.skilled - market.scientists - market.engineers) * market.secondary);
    for (bids) |b| {
        if (b.row.office != 0) secondary -= @floor(b.retained * (1 - b.specialists));
    }
    for (bids) |b| {
        if (b.row.office == 0 or b.left == 0) continue;
        const ratio = 1 - b.specialists;
        b.left = @min(b.left, @floor(@max(0, secondary) / ratio));
        secondary -= @floor(b.left * ratio);
    }
}

fn clear(bids: []*Bid, supply: f64, few: f64) void {
    var available = supply;
    var demand: f64 = 0;
    for (bids) |b| {
        if (b.left != 0 and b.left <= few and b.left <= available) {
            available -= b.left;
            b.result.workers += b.left;
            b.left = 0;
        }
        demand += b.left;
    }
    if (demand <= available) {
        for (bids) |b| b.result.workers += b.left;
        return;
    }
    while (available > 0) {
        var weight: f64 = 0;
        for (bids) |b| weight += b.weight * b.left;
        if (weight == 0) break;
        const price = available / weight;
        var capped = false;
        for (bids) |b| {
            if (b.left == 0 or price * b.weight < 1) continue;
            available -= b.left;
            b.result.workers += b.left;
            b.left = 0;
            capped = true;
        }
        if (capped) continue;
        for (bids) |b| {
            const raw = price * b.weight * b.left;
            const count = @floor(raw);
            b.result.workers += count;
            available -= count;
            b.share = raw - count;
        }
        std.mem.sort(*Bid, bids, {}, Bid.largerShare);
        for (bids) |b| {
            if (available <= 0) break;
            if (b.share > 0) {
                b.result.workers += 1;
                available -= 1;
            }
        }
        break;
    }
}

fn transfer(bids: []*Bid) f64 {
    var switches: f64 = 0;
    var top: f64 = 0;
    for (bids) |b| {
        b.left = @max(0, b.left + b.retained - b.result.workers);
        if (b.left != 0 and !b.school()) top = @max(top, b.row.wage);
    }
    if (top == 0) return 0;
    std.mem.sort(*Bid, bids, {}, Bid.lowerPay);
    var dest = bids.len - 1;
    for (bids, 0..) |b, i| {
        if (i >= dest) break;
        if (b.retained == 0 or b.school()) continue;
        while (dest > i and (bids[dest].school() or bids[dest].left == 0)) dest -= 1;
        const threshold = b.row.wage * 1.08;
        if (dest <= i or bids[dest].row.wage <= threshold) break;
        const redundant = @max(0, b.retained - b.row.openings) / b.retained;
        const mobile = b.retained * (0.008 + 0.032 * redundant) * (1 - 0.03 * b.row.reputation) + @max(0, b.row.mobility);
        var seekers = @floor(mobile);
        b.result.mobility = mobile - seekers;
        while (seekers > 0 and dest > i) {
            const to = bids[dest];
            if (to.school() or to.left == 0) {
                dest -= 1;
                continue;
            }
            if (to.row.wage <= threshold) return switches;
            const moved = @min(seekers, to.left);
            b.leave(moved);
            to.result.workers += moved;
            to.left -= moved;
            switches += moved;
            seekers -= moved;
        }
    }
    return switches;
}

// A labour market is indivisible. Keep pointers to the original output slots
// while sorting so the caller can apply results in workplace order.
pub fn recruit(x: []const f64, out: []f64) usize {
    if (x.len < header_width or (x.len - header_width) % input_width != 0) return 0;
    const n = (x.len - header_width) / input_width;
    if (n > capacity or out.len < 8 + n * output_width) return 0;
    const market: *const Market = @ptrCast(x.ptr);
    const force = market.force;
    var buffer: [capacity]Bid = undefined;
    var order: [capacity]*Bid = undefined;
    const bids = order[0..n];
    var kept: f64 = 0;
    for (bids, 0..) |*slot, i| {
        const offer = x[header_width + input_width * i ..][0..input_width];
        const r: *const Offer = @ptrCast(offer);
        const contract = out[8 + output_width * i ..][0..output_width];
        dispute(offer, contract);
        const result: *Contract = @ptrCast(contract);
        const prior = r.prior;
        const quits = result.quits;
        const exits = prior * 0.012 + r.exit_remainder;
        const natural = @min(prior - quits, @floor(exits));
        const protected = r.protected != 0;
        var retained = if (protected)
            @min(prior - natural - quits, @round(prior * market.scale))
        else
            @min(r.openings, @max(0, @floor(prior * 0.95 * market.scale) - quits));
        const dismissed = if (protected and (r.losses >= 3 or r.delay >= 3) and retained > r.openings)
            @ceil((retained - r.openings) / 4)
        else
            0;
        retained -= dismissed;
        kept += retained;
        result.workers = retained;
        result.wage = r.wage;
        result.hours = r.hours;
        result.dismissed = dismissed;
        result.exit_remainder = exits - @floor(exits);
        result.trained_limit = -1;
        result.departures = prior - retained;
        result.mobility = r.mobility;
        result.service_offer = -1;
        const specialists = if (r.service_automation >= 0)
            r.share + @min(0.15, 0.015 * @max(0, r.service_automation - 2) + 0.15 * @max(0, retained / @max(1, market.previous_force) - 0.1))
        else
            r.share;
        buffer[i] = .{
            .specialists = specialists,
            .credential = @max(specialists, r.credential),
            .row = r,
            .result = result,
            .retained = retained,
            .left = @floor(@max(0, r.openings - retained) * @max(0, 3 - r.delay) / 3),
            .weight = r.wage * r.wage * (1 + 0.02 * r.reputation),
        };
        slot.* = &buffer[i];
    }
    if (kept > force) {
        const excess = kept - force;
        var left = excess;
        for (bids) |b| {
            const cut = @floor(b.retained * excess / kept);
            b.leave(cut);
            left -= cut;
        }
        for (0..2) |pass| {
            for (bids) |b| {
                if (left == 0) break;
                const cut = @min(left, b.retained, if (pass == 0) @as(f64, 1) else left);
                b.leave(cut);
                left -= cut;
            }
        }
        kept = force;
    }
    const few = force * 1e-5;
    credentials(market, bids, few);
    const searching = @max(0, @min(force, market.employed) - kept);
    clear(bids, force - kept - searching, few);
    const switches = if (kept != 0) transfer(bids) else 0;
    var payroll: f64 = 0;
    var employed: f64 = 0;
    var openings: f64 = 0;
    var missing: f64 = 0;
    for (bids) |b| {
        const r = b.row;
        const result = b.result;
        const count = result.workers;
        result.hired = count - b.retained;
        const trained = if (result.trained_limit >= 0) @min(count, result.trained_limit) else count;
        result.specialists = @ceil(trained * b.specialists);
        openings += r.openings;
        missing += @max(0, r.openings - count);
        limitGrant(count, r.grant, &result.wage, &result.hours);
        if (r.shift_wage >= 0 and count > r.openings) {
            const share = @max(0.5, r.openings / count);
            result.hours = market.hours * share;
            result.wage = r.shift_wage * share;
        }
        const staff = trained * (1 - result.strike);
        if (r.share_service != 0 and staff != 0 and r.jobs < staff and result.wage != 0) {
            const share = @max(0.5, r.jobs / staff);
            result.service_offer = result.wage;
            result.wage *= share;
            result.hours = market.hours * share;
        }
        result.payroll = count * result.wage;
        payroll += result.payroll;
        employed += count;
    }
    out[0..8].* = .{ switches, searching, if (openings != 0) missing / openings else 0, employed, payroll, payroll * market.tax, force - employed, if (force != 0) (force - employed) / force else 0 };
    return 8 + n * output_width;
}

test "renew applies disputes before capping grant-funded pay" {
    var result: [14]f64 = undefined;
    const data = [_]f64{ 100, 100, 0, 0.1, 0, 100, 200, 200, 3, 0.25, 0, 50, 2, 40, 94 };
    try std.testing.expectEqual(result.len, renew(&data, &result));
    try std.testing.expectEqualSlices(f64, &.{ 94, 6, 6, 0.06, 94, 94 * 0.1, 6, 0.4, 0.25, 94, 47, 1, 20, 94 }, &result);
    try std.testing.expectEqual(0, renew(data[1..], &result));
}

test "stable hiring and qualification rationing" {
    const header = [_]f64{ 9, 4, 0, 0, 0.65, 0, 0.1, 40, 1, 0 };
    const row = [_]f64{ 0, 0, 0, 0, 0, 0, 10, 1, 10, 0.5, 0, 0.5, 0, -1, 0, -1, 0, 0, 0, 0, -1, 0, 40, -1 };
    var data = header ++ row ++ row;
    var result: [38]f64 = undefined;
    try std.testing.expectEqual(result.len, recruit(&data, &result));
    try std.testing.expectEqual(8, result[3]);
    try std.testing.expectEqual(4, result[11]);
    try std.testing.expectEqual(4, result[26]);
    data[1] = 10;
    try std.testing.expectEqual(result.len, recruit(&data, &result));
    try std.testing.expectEqual(5, result[11]);
    try std.testing.expectEqual(4, result[26]);
    try std.testing.expectEqual(0, recruit(&data, result[0..37]));
}
