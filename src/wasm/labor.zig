const std = @import("std");

// A shared site has already settled disputes on each operator's ledger.
// For an independent workplace the last payroll determines the strike.
pub fn dispute(x: []const f64, result: []f64) void {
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
    quota: f64,
    hourly: f64,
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
// Eight words per Bid and four independent stable orderings per workplace.
const sort_words = 12;
comptime {
    if (@sizeOf(Bid) > 8 * @sizeOf(f64)) @compileError("short labour scratch row");
}

// Allocate scarce credentials in wage order while preserving the sum order
// of the remaining pool after each pass.
fn ration(bids: []const *Bid, supply: f64, schools: ?bool, buffer: []*Bid) void {
    var pool = supply;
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

fn credentials(market: *const Market, bids: []const *Bid, few: f64, scratch: []*Bid) void {
    const buffer = scratch[0..bids.len];
    const open = scratch[bids.len..][0..bids.len];
    const rest = scratch[2 * bids.len ..];
    var engineers = market.engineers;
    var skilled = market.skilled;
    var scientists = market.scientists;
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
    ration(open[0..count], scientists, true, rest);
    ration(open[0..count], engineers, false, rest);
    ration(open[0..count], skilled, null, rest);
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
        const rate = if (std.math.isFinite(b.row.quota))
            (0.024 + 0.096 * redundant) / 12
        else
            0.008 + 0.032 * redundant;
        const mobile = b.retained * rate * (1 - 0.03 * b.row.reputation) + @max(0, b.row.mobility);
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
fn settle(x: []const f64, out: []f64, scratch: []f64) usize {
    if (x.len < header_width or (x.len - header_width) % input_width != 0) return 0;
    const n = (x.len - header_width) / input_width;
    if (n > scratch.len / sort_words or out.len < 8 + n * output_width) return 0;
    const market: *const Market = @ptrCast(x.ptr);
    const force = market.force;
    const buffer: [*]Bid = @ptrCast(scratch.ptr);
    const order: []*Bid = @ptrCast(scratch[8 * n ..]);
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
        const planned = std.math.isFinite(r.quota);
        const exits = prior * (if (planned) @as(f64, 0.004) else 0.012) + r.exit_remainder;
        const natural = @min(prior - quits, @floor(exits));
        const protected = r.protected != 0;
        var retained = if (protected)
            @min(prior - natural - quits, @round(prior * market.scale))
        else
            @min(r.openings, @max(0, @floor(prior * (if (planned) @as(f64, 1) else 0.95) * market.scale) - quits - (if (planned) natural else 0)));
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
            .left = @floor(@min(r.quota, @max(0, r.openings - retained)) * @max(0, 3 - r.delay) / 3),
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
    credentials(market, bids, few, order[n..]);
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
    const row = [_]f64{ 0, 0, 0, 0, 0, 0, 10, 1, 10, 0.5, 0, 0.5, 0, -1, 0, -1, 0, 0, 0, 0, -1, 0, 40, -1, 10, 0 };
    var data = header ++ row ++ row;
    var result: [38]f64 = undefined;
    var scratch: [2 * sort_words]f64 = undefined;
    try std.testing.expectEqual(result.len, settle(&data, &result, &scratch));
    try std.testing.expectEqual(8, result[3]);
    try std.testing.expectEqual(4, result[11]);
    try std.testing.expectEqual(4, result[26]);
    data[1] = 10;
    try std.testing.expectEqual(result.len, settle(&data, &result, &scratch));
    try std.testing.expectEqual(5, result[11]);
    try std.testing.expectEqual(4, result[26]);
    try std.testing.expectEqual(0, settle(&data, result[0..37], &scratch));
}

// The wage quote is followed immediately by a local auction.
const Conditions = extern struct {
    market: Market,
    reference: f64,
    premium: f64,
    unemployment: f64,
    payroll: f64,
    supplies: f64,
    seats: f64,
    faculty: f64,
    posts_per_robot: f64,
};

const Workplace = extern struct {
    offer: Offer,
    kind: f64, // plant, service, corporate office, laboratory, university
    state: f64, // operating, suspended, closed
    rate: f64,
    level: f64,
    skill: f64,
    procedure_pay: f64,
    operator_premium: f64,
    prospect: f64, // -1 when no profitable order sets a prospective margin
    profit: f64,
    cost: f64,
    revenue: f64,
    earnings: f64,
    sales: f64,
    orders: f64,
    served: f64,
    improvement: f64,
    target_stock: f64,
    stock: f64,
    arrears: f64,
    last_wage: f64,
    wage_budget: f64,
    demand: f64,
    output: f64,
    robot_share: f64,
    robot_units: f64,
    robot_limit: f64,
    staffing: f64,
    lines: f64,
    retrofit: f64,
    expansion: f64,
    reserves: f64,
    customer_funds: f64,
    merchant_due: f64,
    advanced: f64,
    contracted: f64,
    client_cost: f64,
    subsidy: f64,
    limit_growth: f64,
};

fn quotePay(h: *const Conditions, w: *const Workplace, r: *Offer) f64 {
    const reference = h.reference;
    const m = h.market;
    const shortage = if (r.openings != 0) @max(0, 1 - r.prior / r.openings) else 0;
    const margin = std.math.clamp(if (w.prospect >= 0) w.prospect else w.profit / @max(0.001, w.revenue, w.cost), -1, 1);
    const queue = if (w.orders != 0) @max(0, 1 - w.served / w.orders) else 0;
    const outside = if (m.employed != 0) @max(0, @min(3 * reference, h.payroll / m.employed) - reference) else 0;
    const trend = if (w.prospect >= 0) w.prospect else w.earnings;
    const pressure = if ((w.kind == 0 or w.kind == 2) and trend < 0)
        -trend / (@max(0, w.sales) - trend + 0.001)
    else
        0;
    const headroom = 1 / (1 + 5 * pressure);
    const gains = 1 + w.improvement * headroom * (1 + 0.45 * @max(0, margin));
    const bidding = @max(0, margin) * @min(1, 2 * shortage);
    var target = (1 + (w.operator_premium - 1) * headroom) * w.procedure_pay * gains *
        (1 + 0.3 * queue) * (reference + queue * outside) * (m.hours / 40) * w.skill *
        (1 + 0.07 * (w.level - 1) * headroom) * (1 - 0.32 * (1 - headroom)) *
        std.math.clamp(1 + h.premium + 0.46 * margin + 0.95 * bidding + shortage * 0.65 * headroom - 0.35 * h.unemployment, 0.6, 2.35);
    if (w.target_stock > w.stock and m.employed != 0 and r.prior != 0 and w.last_wage != 0 and
        w.arrears <= 0.01 and shortage > 0 and w.profit > 0)
    {
        const gap = 1 - w.stock / w.target_stock;
        const affordable = w.last_wage + 0.5 * @min(w.profit, w.earnings) / r.prior;
        const alternative = 1.25 * h.payroll / m.employed;
        target += shortage * gap * @max(0, @min(affordable, alternative) - target);
    }
    var speed = if (target > r.wage) 0.28 + 0.25 * bidding else 0.21;
    if (std.math.isFinite(r.quota) and r.hourly == 0 and target > r.wage and
        r.prior > 0 and shortage > 0 and w.profit > 0 and w.earnings > 0 and w.arrears == 0)
    {
        speed *= 2 - speed;
    }
    r.wage = if (m.force == 0) 0 else if (r.wage != 0) r.wage + speed * (target - r.wage) else target;
    if (r.hourly > 0) r.wage = r.hourly * r.hours;
    if (w.wage_budget >= 0) r.wage = @min(r.wage, w.wage_budget);
    return target;
}

fn planPositions(h: *const Conditions, w: *const Workplace, r: *Offer) f64 {
    var robots = w.robot_share;
    const m = h.market;
    if (m.force == 0 or w.state == 2) {
        r.jobs = 0;
    } else if (w.kind >= 3) {
        const seats = @min(h.seats, m.scientists);
        const faculty = @round(seats * h.faculty);
        r.jobs = @min(if (w.kind == 3) seats - faculty else faculty, @floor(r.grant / @max(0.0001, r.wage)));
    } else {
        const tasks = w.kind == 1 or w.kind == 2;
        var output = w.output;
        if (w.kind == 2) {
            const wage = if (r.wage != 0) r.wage else h.reference;
            output = @max(1e-9, @max(1e-9, wage) * 1.29 * (m.hours / 40) * w.retrofit * (1 + w.expansion) / (w.staffing * (1 - robots)));
        }
        const posts = if (tasks)
            @round(w.demand / output) / (1 - robots)
        else
            (r.jobs * 40 / m.hours) * @sqrt(w.lines);
        if (w.robot_units >= 0) {
            const manual = if (tasks) posts else posts * (1 - (1 - w.staffing));
            const per_robot = h.posts_per_robot * 40 / (if (r.hours != 0) r.hours else 40);
            robots = if (manual > 0) @min(w.robot_limit, w.robot_units * per_robot / manual) else 0;
        }
        r.jobs = if (tasks) @round(posts * (1 - robots)) else @max(1, @round(posts * (1 - (1 - w.staffing * (1 - robots)))));
    }
    r.openings = if (w.state == 1) 0 else if (w.kind >= 3) r.jobs else if (w.rate != 0) @ceil(r.jobs * w.rate) else 0;
    return robots;
}

fn limitGrowth(h: *const Conditions, w: *const Workplace, r: *Offer) void {
    const old = w.offer.wage;
    const limits: u8 = @intFromFloat(w.limit_growth);
    if (limits == 0 or r.prior <= 0 or r.wage == 0 or r.openings <= 0) return;
    const free = @max(0, w.reserves - w.arrears - w.customer_funds - w.merchant_due - w.advanced);
    if (limits & 1 != 0 and old > 0) {
        const payroll = r.prior * old;
        const available = if (w.contracted != 0) w.sales * (1 - h.supplies) - w.client_cost else w.sales;
        const cushion = if (w.contracted != 0) @max(0, free - payroll) else free;
        const budget = @max(payroll, @max(0, available) + w.subsidy + cushion / 3);
        if (r.wage > old) r.wage = @min(r.wage, budget / r.prior);
        if (r.openings > r.prior) r.openings = @min(r.openings, @max(r.prior, @floor(budget / r.wage)));
    }
    if (limits & 2 != 0 and r.openings > r.prior and r.wage > 0) {
        const headroom = @max(0, @min(w.profit, w.earnings) + free / 3);
        r.openings = @min(r.openings, r.prior + @floor(headroom / r.wage));
    }
}

const quote_header = @sizeOf(Conditions) / @sizeOf(f64);
const quote_width = @sizeOf(Workplace) / @sizeOf(f64);
const quote_output = output_width + 5;
const work_width = input_width + sort_words;

fn auction(x: []const f64, out: []f64, work: []f64) usize {
    if (x.len < quote_header or (x.len - quote_header) % quote_width != 0) return 0;
    const h: *const Conditions = @ptrCast(x.ptr);
    const n = (x.len - quote_header) / quote_width;
    if (work.len < header_width + n * work_width or out.len < 8 + n * quote_output) return 0;
    const offers = work[0 .. header_width + n * input_width];
    const positions = out[8 + n * output_width ..];
    @memcpy(offers[0..header_width], x[0..header_width]);
    for (0..n) |i| {
        const w: *const Workplace = @ptrCast(&x[quote_header + i * quote_width]);
        const r: *Offer = @ptrCast(&offers[header_width + i * input_width]);
        r.* = w.offer;
        const target = quotePay(h, w, r);
        const robots = planPositions(h, w, r);
        limitGrowth(h, w, r);
        if (r.shift_wage >= 0) r.shift_wage = @min(target, r.wage);
        if (r.quota < 0) r.quota = @max(0, r.openings - r.prior + @ceil(r.prior * 0.012));
        positions[i * 5 ..][0..5].* = .{ r.jobs, r.openings, robots, r.wage, r.quota };
    }
    if (settle(offers, out, work[offers.len..]) == 0) return 0;
    return 8 + n * quote_output;
}

pub fn recruit(x: []const f64, out: []f64) usize {
    const capacity = (4096 - quote_header) / quote_width;
    var work: [header_width + capacity * work_width]f64 = undefined;
    return auction(x, out, &work);
}

// Wider markets use the same auction, with caller-provided memory for
// all competing offers and sort indices. No bidding state spans calls.
pub fn largeRecruit(data: []f64) bool {
    const head = quote_header + 8 + header_width;
    const row = quote_width + quote_output + work_width;
    if (data.len < head or (data.len - head) % row != 0) return false;
    const n = (data.len - head) / row;
    const x = data[0 .. quote_header + quote_width * n];
    const out = data[x.len..][0 .. 8 + quote_output * n];
    return auction(x, out, data[x.len + out.len ..]) == out.len;
}

fn lowerWage(x: []const f64, a: usize, b: usize) bool {
    return x[4 + 4 * a + 3] < x[4 + 4 * b + 3];
}

// Closures never claw back wages. A population shock cuts positions
// from the lowest wage upwards, respecting workplace order on ties.
pub fn reconcile(x: []const f64, out: []f64) usize {
    var order: [1023]usize = undefined;
    return reconcileInto(x, out, &order);
}

pub fn largeReconcile(data: []f64) bool {
    if (data.len < 9 or (data.len - 9) % 8 != 0) return false;
    const n = (data.len - 9) / 8;
    const x = data[0 .. 4 + 4 * n];
    const out = data[x.len..][0 .. 5 + 3 * n];
    return reconcileInto(x, out, @ptrCast(data[x.len + out.len ..])) == out.len;
}

fn reconcileInto(x: []const f64, out: []f64, order: []usize) usize {
    if (x.len < 4 or (x.len - 4) % 4 != 0) return 0;
    const n = (x.len - 4) / 4;
    if (n > order.len or out.len < 5 + 3 * n) return 0;
    const force = x[0];
    var employed: f64 = 0;
    var count: usize = 0;
    for (0..n) |i| {
        const row = x[4 + 4 * i ..][0..4];
        const result = out[5 + 3 * i ..][0..3];
        const closed = row[0] == 2;
        const reset = closed or (x[1] == 0 and row[0] == 1) or force == 0;
        result[0] = if (reset) 0 else row[1];
        result[1] = if (reset) 0 else row[2];
        result[2] = if (closed) 2 else if (reset or row[0] == 1) 1 else 0;
        if (result[0] > 0) {
            employed += result[0];
            order[count] = i;
            count += 1;
        }
    }
    if (employed > force) {
        var excess = employed - force;
        std.mem.sort(usize, order[0..count], x, lowerWage);
        for (order[0..count]) |i| {
            const result = out[5 + 3 * i ..][0..3];
            const cut = @min(excess, result[0]);
            result[1] = @ceil(@max(0, result[1]) * (result[0] - cut) / result[0]);
            result[0] -= cut;
            employed -= cut;
            excess -= cut;
            if (excess == 0) break;
        }
    }
    const growers = if (x[2] != 0) @min(x[2], force - employed) else 0;
    employed += growers;
    const unemployed = force - employed;
    out[0..5].* = .{ growers, employed, unemployed, @min(x[3], unemployed), if (force != 0) unemployed / force else 0 };
    return 5 + 3 * n;
}

// Wage index and hours are needed before service demand can be priced.
// Process eligible manual shifts at the same time using last month's posts.
pub fn reservation(x: []const f64, out: []f64) usize {
    if (x.len < 15 or (x.len - 15) % 9 != 0) return 0;
    const n = (x.len - 15) / 9;
    if (out.len < 3 + n) return 0;
    const adoption = x[0] / @max(1, x[1]);
    const vacancy = x[8];
    const tight = if (x[6] != 0) @max(0, 1 - x[7] / 0.02) * (0.3 + 0.7 * @min(1, vacancy / 0.15)) else 0;
    const reference = 0.15 * x[2] * (0.55 * x[3] + 0.45 * x[4]) * (1 + (0.1 + 0.45 * tight) * adoption + 0.2 * x[5]);
    const matchable = 0.03 * vacancy / (0.05 + vacancy);
    const slack = std.math.clamp((x[7] - 0.04 - matchable) / 0.18, 0, 1);
    const sharing = @min(10, 4.5 * adoption) * slack;
    const hours = @round(std.math.clamp(40 + (if (x[9] != 0) @as(f64, 2) else 4) * tight -
        (1 - tight) * (0.5 * adoption + x[10]) - slack * (7 + 0.25 * (x[11] - 1)) - sharing, 32 - sharing, 44));
    out[0..3].* = .{ reference, hours, 0.09 * tight };
    for (0..n) |i| {
        const row = x[15 + i * 9 ..][0..9];
        const automatic = row[1];
        const was_manual = row[2] != 0;
        const posts = if (was_manual) row[0] else row[0] / @max(0.01, automatic);
        const available = row[3] + x[14];
        const manual = @min(posts, available, x[12] / row[4]) / posts;
        const trained = @min(available, x[12] / @max(row[5], (row[6] - 1) / 20), x[13] * 160 / (row[6] - 1));
        const cap = if (was_manual) trained else @min(trained, row[7]);
        const coverage = @min(1, cap / (posts * automatic));
        const mechanized = coverage + @min(coverage, 1 - coverage) * (1 - automatic);
        const switch_to_manual = if (was_manual) manual > 0 and mechanized < @min(1, manual * 1.1) else row[8] != 0 and manual > mechanized * 1.1;
        out[3 + i] = if (switch_to_manual) 1 else 0;
    }
    return 3 + n;
}

// Each batch carries both shortage sums. Only the final result reclassifies
// graduates, preserving fractional seats and the original workforce.
pub fn retrain(x: []const f64, out: []f64) usize {
    if (x.len < 9 or (x.len - 9) % 6 != 0 or out.len < 6) return 0;
    var need = x[7];
    var technical = x[8];
    for (0..(x.len - 9) / 6) |i| {
        const r = x[9 + i * 6 ..][0..6];
        const gap = @max(0, r[0] - @min(r[1], r[2]));
        need += gap * r[3];
        technical += gap * @max(r[4], (r[5] - 1) / 20);
    }
    const seats = @min(x[0], x[1] + x[2]);
    const graduate = @min(x[3], @ceil(need), @floor(seats));
    const general = @min(x[4] - x[5] - x[3] - x[6], @ceil(technical), @floor(seats) - graduate);
    out[0..6].* = .{ need, technical, seats - @floor(seats), x[3] + (general - graduate), x[5] + graduate, general + graduate };
    return 6;
}

test "reserve and train labour before wage review" {
    var out: [32]f64 = undefined;
    try std.testing.expectEqual(3, reservation(&.{ 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0 }, &out));
    try std.testing.expectEqualSlices(f64, &.{ 0.15, 40, 0 }, out[0..3]);
    try std.testing.expectEqual(6, retrain(&.{ 10, 3.25, 0.5, 2, 100, 1, 3, 0, 0, 10, 0, 0, 0.2, 0.2, 1 }, &out));
    try std.testing.expectEqualSlices(f64, &.{ 2, 2, 0.75, 1, 3, 3 }, out[0..6]);
    try std.testing.expectEqual(11, reconcile(&.{ 6, 0, 0, 0, 0, 5, 2, 1, 0, 5, 2, 1 }, &out));
    try std.testing.expectEqualSlices(f64, &.{ 1, 1, 0, 5, 2, 0 }, out[5..11]);
}

test "quotes and matching handle an empty regional market" {
    var out: [8]f64 = undefined;
    const data: [quote_header]f64 = @splat(0);
    var empty: [36]f64 = @splat(0);
    try std.testing.expect(largeRecruit(&empty));
    try std.testing.expect(largeReconcile(empty[0..9]));
    try std.testing.expectEqual(8, recruit(&data, &out));
    try std.testing.expectEqual(0, recruit(data[1..], &out));
}
