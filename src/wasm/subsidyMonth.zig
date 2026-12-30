const std = @import("std");
const economy = @import("economy.zig");
const charges = @import("monthlyInvoices.zig");
const repairs = @import("monthlyUpkeep.zig");
fn count(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(max)) and v == @floor(v))) return null;
    return @intFromFloat(v);
}
fn take(comptime T: type, rest: *[]f64, length: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    const n = count(length, rest.len / width) orelse return null;
    const result: []T = @ptrCast(rest.*[0 .. n * width]);
    rest.* = rest.*[n * width ..];
    return result;
}

const Country = extern struct {
    sites: f64,
    goods: f64,
    budget: f64,
    gdp: f64,
    trend: f64,
    revenue: f64,
    investment: f64,
    debt: f64,
    stress: f64,
    cash: f64,
    expansion: f64,
    military: f64,
    trade: f64,
    war: f64,
    limit: f64,
    requested: f64,
    paid: f64,
    order: [6]f64,
    allocations: [6]f64,

    fn ceiling(f: *Country, dt: f64, bases: []Site, goods: []Good) void {
        var output = f.trend * dt;
        var receipts = (f.revenue - f.investment) * dt;
        if (f.budget == 0) {
            output = 0;
            receipts = 0;
            for (goods) |g| output += g.price * (g.made - g.inputs);
            output = @max(output, f.gdp * dt);
            for (bases) |b| receipts += b.tax;
        }
        const pressure = 1 + 0.45 * (f.debt / @max(1, f.trend)) + @as(f64, if (f.stress != 0) 0.5 else 0);
        f.limit = @max(0, @min(output * 0.012, receipts * 0.065) / pressure);
        f.requested = 0;
        f.order = @splat(0);
        f.allocations = @splat(0);
    }

    fn allocate(f: *Country, code: f64, paid: f64) void {
        // Keep insertion order, including claims paid zero after exhaustion.
        for (&f.order) |*v| {
            if (v.* == code) break;
            if (v.* == 0) {
                v.* = code;
                break;
            }
        }
        f.allocations[@intFromFloat(code - 1)] += paid;
    }
};
const Good = extern struct { price: f64, made: f64, inputs: f64 };
const Site = extern struct {
    paid: f64,
    unmanned: f64,
    coverage: f64,
    blockade: f64,
    frontier: f64,
    stability: f64,
    orders: f64,
    unemployment: f64,
    kind: f64,
    population: f64,
    evacuating: f64,
    damage: f64,
    distance: f64,
    tax: f64,
};
const Branch = extern struct { weight: f64, until: f64, owner: f64, ships: f64 };
const Ship = extern struct { day: f64, quantity: f64, local: f64 };
const Supply = struct {
    day: f64 = 0,
    quantity: f64 = 0,
    fn add(s: *Supply, day: f64, qty: f64) void {
        if (s.day == 0 or day < s.day) s.* = .{ .day = day, .quantity = qty } else if (day == s.day) s.quantity += qty;
    }
};

const Utility = extern struct {
    arrears: f64,
    rate: f64,
    wage: f64,
    demand: f64,
    retail: f64,
    scale: f64,
    used: f64,
    spoiled: f64,
    rations: f64,
    balance: f64,
    price: f64,
    freight: f64,
    branches: f64,
    kind: f64,
    until: f64,
    minimum: f64,
    required: f64,
    next: f64,
    share: f64,

    // A regional operator has one contract. Its most recent obligation
    // and earliest shipments across all branches govern the next award.
    fn bid(u: *Utility, parts: []f64, day: f64, f: *const Country, b: Site, x: *Claim) ?void {
        u.kind = 0;
        var rest = parts;
        var supply: Supply = .{};
        var last: f64 = -1;
        var owner = false;
        const n = count(u.branches, parts.len / 4) orelse return null;
        for (0..n) |_| {
            const part = (take(Branch, &rest, 1) orelse return null)[0];
            if (part.until > last) {
                last = part.until;
                owner = part.owner != 0;
            }
            const ships = take(Ship, &rest, part.ships) orelse return null;
            var local: Supply = .{};
            for (ships) |s| {
                if (s.day <= day or s.day > day + 180 or (x.slot == 2 and s.local == 0) or !(s.quantity > 0)) continue;
                local.add(s.day, s.quantity);
            }
            if (local.day != 0) supply.add(local.day, local.quantity);
        }
        if (rest.len != 0) return null;
        if (b.kind == 0 or b.unmanned != 0 or b.population == 0 or b.evacuating != 0 or b.damage >= 0.65 or f.budget == 0 or f.stress != 0 or f.cash <= 0 or !(x.workers > 0) or u.arrears != 0) return;
        const active = owner and day < last;
        const gap = -x.profit;
        const remote = b.kind == 2 and b.distance > 180;
        const term = if (remote) @min(960, 30 * @ceil(b.distance / 30)) else 180;
        if (!(active and remote) and x.reserves >= 3 * gap) return;
        if (!active and (x.losses < 2 or (last >= 0 and day < last + 360))) return;
        const required = @max(30 * b.population / 1000 * u.demand * (u.retail * u.scale), u.used - u.spoiled);
        const stock = x.stock + if (x.slot == 3) u.rations else 0;
        if (!(required > 0) or stock >= x.target) return;
        const days = 30 * stock / required;
        const distant = stock >= 0.35 * x.target and days >= term + 360;
        if (distant and (b.kind != 2 or (u.balance >= 0 and !active) or !(x.made > 0))) return;
        if (supply.day != 0 and supply.day <= day + days and supply.quantity >= required) return;
        const evacuation = u.wage * b.population * 0.25 / 6;
        const import_cost = if (x.slot == 2 or b.blockade != 0) std.math.inf(f64) else required * (u.price + u.freight);
        const standby = @min(gap, 0.5 * x.payroll);
        const bridge = remote and (u.balance < 0 or active) and x.made > 0;
        var kind: f64 = 0;
        if (distant and !bridge and !(standby > 0)) return;
        if ((distant and !bridge) or (supply.day != 0 and supply.day <= day + 30 and days >= 15 and standby > 0)) {
            kind = 2;
        } else if (@min(required, x.made) * u.price >= gap) {
            kind = 1;
        } else if (bridge and standby > 0 and days >= 30) {
            kind = 2;
        } else if (x.made > 0 and days < 30) {
            kind = 3;
        } else return;
        const request = if (kind == 2) standby else gap;
        if (request > @min(gap, f.cash * 0.01) or !(request < @min(evacuation, import_cost))) return;
        u.kind = kind;
        u.until = if (active) last else day + term;
        u.minimum = if (kind == 2) @max(0.2, u.rate) else if (kind == 3) 1 else @min(1, @max(0.2, u.rate * @max(if (bridge) required else 0, (7 * required - stock) / 6) / x.made));
        u.required = required;
        u.next = supply.day;
        x.tier = 0;
        x.purpose = 1;
        x.request = request;
    }

    fn pay(u: *Utility, parts: []f64, x: *const Claim) bool {
        if (x.paid <= 0) {
            u.kind = 0;
            return true;
        }
        u.share = x.paid / x.request;
        var rest = parts;
        while (rest.len != 0) {
            const p = &(take(Branch, &rest, 1) orelse return false)[0];
            _ = take(Ship, &rest, p.ships) orelse return false;
            p.until = x.paid * p.weight;
            p.owner = u.required * p.weight;
            p.weight = x.request * p.weight;
        }
        return true;
    }
};

// A link points to the subsidy column of a pre-existing inventory-payroll
// claim. Reject bank fields, partial claims and other columns in that row.
fn wageRow(loans: []f64, link: f64) ?[]f64 {
    if (loans.len < 2) return null;
    const banks = count(loans[1], (loans.len - 2) / 12) orelse return null;
    const first = 2 + 12 * banks;
    const k = count(link, loans.len) orelse return null;
    if (k < first + 2 or (k - first - 2) % 19 != 0 or loans.len - k < 17) return null;
    return loans[k - 2 ..][0..19];
}

pub const Claim = extern struct {
    paid: f64,
    site: f64,
    slot: f64,
    state: f64,
    profit: f64,
    reserves: f64,
    losses: f64,
    revenue: f64,
    workers: f64,
    payroll: f64,
    air: f64,
    items: f64,
    strategic: f64,
    stock: f64,
    target: f64,
    dependency: f64,
    made: f64,
    words: f64,
    tier: f64,
    purpose: f64,
    request: f64,

    // Only a loss can receive aid. In that case keep the link in the
    // unfilled payout column until the country has ranked all applicants.
    // A rejected application and a profitable sale both leave zero aid.
    pub fn linkPayroll(x: *Claim, loans: []f64, link: f64, stock_change: f64, cost: f64) bool {
        const w = wageRow(loans, link) orelse return false;
        if (w[6] != x.payroll) return false;
        w[2] = 0;
        w[3] = x.reserves;
        w[4] = stock_change;
        w[5] = x.profit;
        w[7] = x.revenue;
        w[8] = cost;
        if (x.profit < 0) x.paid = -link;
        return true;
    }

    fn apply(x: *Claim, f: *const Country, b: Site) void {
        if (x.state == 1) return;
        const deficit = @max(0, -x.profit - 0.15 * x.reserves);
        if (deficit == 0) return;
        const losses = x.losses + 1;
        const stage: f64 = if (losses <= 3) 1 else if (losses <= 6) 0.7 else if (losses <= 12) 0.4 else if (losses <= 24) 0.2 else 0;
        const vital = x.air != 0 or (b.unmanned == 0 and (x.slot == 0 or x.slot == 2 or x.slot == 3));
        const infra = x.slot >= 0 and x.slot != 5 and x.items == 0;
        const cover = x.stock / @max(1e-6, x.target);
        const danger = vital and (cover < 0.35 or b.coverage < 0.85 or b.blockade != 0);
        var purpose: f64 = 1;
        var tier: f64 = 2;
        var rate: f64 = 0;
        if (danger) {
            rate = @max(0.55, stage);
            tier = 0;
        } else if (vital or infra) {
            if (vital and cover > 0.9 and x.reserves >= -x.profit) return;
            rate = if (infra) 0.16 + 0.29 * stage else @max(@as(f64, if (cover < 0.88) 0.28 else 0.12), 0.8 * stage);
            tier = 1;
        }
        if (!danger and b.frontier != 0 and b.unmanned == 0) {
            const ramp = (0.35 + 0.003 * f.expansion) * @max(0.2, 1 - b.stability / 100);
            if (ramp > rate) {
                rate = ramp;
                purpose = 3;
                tier = 1;
            }
        }
        if (!vital and !infra and stage > 0) {
            if ((x.slot == 4 or x.strategic != 0) and (x.revenue > 0 or x.workers != 0 or f.war != 0 or b.blockade != 0 or b.orders != 0)) {
                const offer = stage * (0.24 + 0.003 * f.military + @as(f64, if (f.war != 0) 0.3 else 0));
                if (offer > rate) {
                    rate = offer;
                    purpose = 2;
                    tier = if (f.war != 0) 1 else 2;
                }
            }
            if (b.unemployment > 0.06 and x.payroll != 0 and losses <= 12) {
                const offer = @min(0.65, (b.unemployment - 0.06) * 5) * @min(1, x.payroll / deficit) * stage;
                if (offer > rate) {
                    rate = offer;
                    purpose = 4;
                }
            }
            if (x.dependency >= 0.3 and x.made > 0) {
                const offer = stage * x.dependency * (0.65 - 0.003 * f.trade);
                if (offer > rate) {
                    rate = offer;
                    purpose = 5;
                }
            }
            if (losses <= 6 and x.revenue > 0 and x.profit >= -0.5 * x.revenue) {
                const offer = 0.25 * stage;
                if (offer > rate) {
                    rate = offer;
                    purpose = 6;
                }
            }
        }
        if (rate == 0) return;
        x.tier = tier;
        x.purpose = purpose;
        x.request = deficit * rate;
    }
};

const Yard = extern struct {
    claim: f64,
    site: f64,
    label: f64,
    level: f64,
    automation: f64,
    rate: f64,
    sales: f64,
    cost: f64,
    new_hire: f64,
    orders: f64,
};
pub const yard_words = @sizeOf(Yard) / 8;

// Project reviewYard before ranking applications. Assembly revenue is
// separate from factory sales. Only the excess of the material invoice
// over fixed expenditure increases the expense. The actual TS closing
// still confirms the slips, operating cash and completed local projects.
pub fn yard(data: []const f64, aid: []f64, invoices: []const f64, upkeep: []const f64, region: *const economy.Region) bool {
    if (data.len != yard_words) return false;
    const y: *const Yard = @ptrCast(data.ptr);
    if (y.claim == -1) return true;
    const cw = @sizeOf(Claim) / 8;
    const sw = @sizeOf(Site) / 8;
    if (aid.len < cw + sw) return false;
    const k = count(y.claim, aid.len - cw) orelse return false;
    const j = count(y.site, aid.len - sw) orelse return false;
    const x: *Claim = @ptrCast(aid[k..].ptr);
    const site: *Site = @ptrCast(aid[j..].ptr);
    if (x.slot != 5) return false;
    site.orders = y.orders;
    if (x.state == 0) return true;
    const bill = charges.namedBill(invoices, region.dock_count, y.label) orelse return true;
    const damage = if (region.is_district != 0) site.damage else repairs.damage(upkeep, 0) orelse return true;
    const overhead = (0.55 * y.level * (1 + damage)) / (1 + 0.1 * (y.automation - 1));
    const fixed = overhead * (0.2 + 0.8 * y.rate);
    const cost = y.cost + fixed + x.payroll + @max(0, bill - fixed);
    x.revenue = y.sales;
    x.profit = y.sales - cost;
    if (y.new_hire != 0) x.reserves = overhead * 12;
    return true;
}

const Record = struct {
    x: *Claim,
    b: *Site,
    u: ?*Utility,
    parts: []f64,
    fn read(rest: *[]f64, sites: []Site) ?Record {
        const x = &(take(Claim, rest, 1) orelse return null)[0];
        const b = &sites[count(x.site, sites.len - 1) orelse return null];
        var parts = take(f64, rest, x.words) orelse return null;
        const u = if (parts.len == 0) null else &(take(Utility, &parts, 1) orelse return null)[0];
        return .{ .x = x, .b = b, .u = u, .parts = parts };
    }
    fn obligation(r: Record) bool {
        return r.u != null and r.u.?.kind != 0;
    }
};

pub fn close(data: []f64) bool {
    return monthly(data, &.{});
}

pub fn monthly(data: []f64, loans: []f64) bool {
    if (data.len == 0) return true;
    if (data.len <= 2 or !(data[1] > 0)) return false;
    const dt = 30 / data[1];
    var rest = data[2..];
    while (rest.len > 0) {
        const f = &(take(Country, &rest, 1) orelse return false)[0];
        const sites = take(Site, &rest, f.sites) orelse return false;
        if (sites.len == 0) return false;
        for (sites) |*b| b.paid = 0;
        const goods = take(Good, &rest, f.goods) orelse return false;
        f.ceiling(dt, sites, goods);
        if (rest.len == 0) return false;
        const size = rest[0];
        rest = rest[1..];
        const claims = take(f64, &rest, size) orelse return false;
        var totals = [_]f64{ 0, 0, 0 };
        var obligations: f64 = 0;
        var cursor = claims;
        while (cursor.len > 0) {
            const r = Record.read(&cursor, sites) orelse return false;
            const x = r.x;
            const pending = if (loans.len > 0 and x.paid < 0) x.paid else 0;
            x.paid = 0;
            x.tier = -1;
            if (r.u) |u| u.kind = 0;
            if (x.state == 0 or !(x.profit < 0)) continue;
            if (r.u) |u| u.bid(r.parts, data[0], f, r.b.*, x) orelse return false;
            if (r.obligation()) obligations += x.request else x.apply(f, r.b.*);
            if (x.tier >= 0) {
                if (x.request > 0) x.paid = pending;
                totals[@intFromFloat(x.tier)] += x.request;
            }
        }
        var remaining = f.limit;
        for (totals, 0..) |total, i| {
            if (total == 0) continue;
            f.requested += total;
            const obligations_here = if (i == 0) obligations else 0;
            const cash = if (obligations_here > 0) f.cash * 0.01 / obligations_here else 1;
            const fraction = @min(1, remaining / total);
            const general = if (cash < fraction and total > obligations_here) @min(1, (remaining - cash * obligations_here) / (total - obligations_here)) else fraction;
            cursor = claims;
            while (cursor.len > 0) {
                const r = Record.read(&cursor, sites) orelse return false;
                const x = r.x;
                if (x.tier != @as(f64, @floatFromInt(i))) continue;
                const utility = r.obligation();
                const paid = @min(remaining, x.request * (if (utility) @min(cash, fraction) else general));
                if (x.paid < 0) {
                    const w = wageRow(loans, -x.paid) orelse return false;
                    w[2] = paid;
                }
                x.paid = paid;
                if (utility and !r.u.?.pay(r.parts, x)) return false;
                f.allocate(x.purpose, x.paid);
                r.b.paid += x.paid;
                remaining -= x.paid;
            }
        }
        f.paid = f.limit - remaining;
    }
    return true;
}

test "link the actual apportioned subsidy to payroll, including declined facilities" {
    var data: [2 + 29 + 14 + 1 + 3 * 21]f64 = @splat(0);
    data[1] = 30;
    const f: *Country = @ptrCast(&data[2]);
    f.sites = 1;
    f.budget = 1;
    f.trend = 1000;
    f.revenue = 1000;
    data[45] = 3 * 21;
    const claims: []Claim = @ptrCast(data[46..]);
    var loans: [2 + 12 + 3 * 19]f64 = @splat(0);
    loans[1] = 1;
    loans[2] = 10;
    for (claims, 0..) |*x, i| {
        x.state = if (i == 1) 1 else 2;
        x.profit = if (i == 2) -20 else -10;
        x.payroll = 4;
        x.target = 100;
        // Reverse the two active facilities' bank positions. Neither the
        // application nor the payment order is the bank's borrower order.
        const k = 16 + (2 - i) * 19;
        loans[k] = 7;
        loans[k + 4] = 4;
        try std.testing.expect(x.linkPayroll(&loans, @floatFromInt(k), 12, 10));
    }
    try std.testing.expect(!claims[0].linkPayroll(&loans, 2, 0, 0));
    try std.testing.expect(!claims[0].linkPayroll(&loans, 15, 0, 0));
    try std.testing.expect(!claims[0].linkPayroll(loans[0 .. loans.len - 1], 54, 0, 0));
    try std.testing.expect(monthly(&data, &loans));
    try std.testing.expectEqual(12, f.paid);
    try std.testing.expectEqual(0, claims[1].paid);
    try std.testing.expectEqual(0, loans[16 + 19]);
    try std.testing.expectEqual(8, loans[16]);
    try std.testing.expectEqual(4, loans[16 + 38]);
    try std.testing.expectEqual(10, loans[2]);
}

test "pooled yard claims use current slips and only the uncovered material expense" {
    try std.testing.expectEqual(10, yard_words);
    var aid: [2 + 29 + 14 + 1 + 21]f64 = @splat(0);
    aid[1] = 30;
    const f: *Country = @ptrCast(&aid[2]);
    f.sites = 1;
    f.budget = 1;
    f.trend = 10000;
    f.revenue = 10000;
    const b: *Site = @ptrCast(&aid[31]);
    aid[45] = 21;
    const x: *Claim = @ptrCast(&aid[46]);
    x.slot = 5;
    x.state = 2;
    x.payroll = 20;
    x.strategic = 1;
    var region = std.mem.zeroes(economy.Region);
    region.is_district = 1;
    region.dock_count = 2;
    // Summary, two local dwelling amounts and the first named charge.
    var bills: [91]f64 = @splat(0);
    bills[0] = 4;
    bills[1] = 1;
    bills[45 + 2] = 12;
    const data = [_]f64{ 46, 31, 0, 20, 1, 1, 2, 3, 1, 1 };
    try std.testing.expect(!yard(&data, aid[0 .. aid.len - 1], &bills, &.{}, &region));
    try std.testing.expect(yard(&data, &aid, &bills, &.{}, &region));
    try std.testing.expectEqual(1, b.orders);
    try std.testing.expectEqual(2, x.revenue);
    try std.testing.expectEqual(-33, x.profit);
    try std.testing.expectEqual(132, x.reserves);
    try std.testing.expect(close(&aid));
    try std.testing.expectEqual(2, x.purpose);
    try std.testing.expectEqual((33 - @as(f64, 0.15) * 132) * 0.24, x.paid);
}

test "utility obligations share a single national envelope with ordinary claims" {
    var data: [2 + 29 + 14 + 1 + 2 * 21 + 19 + 4]f64 = @splat(0);
    data[0] = 9496.5;
    data[1] = 30;
    const f: *Country = @ptrCast(&data[2]);
    f.sites = 1;
    f.budget = 1;
    f.cash = 1000;
    f.trend = 2000;
    f.revenue = 1000;
    const b: *Site = @ptrCast(&data[31]);
    b.kind = 1;
    b.population = 100000;
    data[45] = data.len - 46;
    const x: *Claim = @ptrCast(&data[46]);
    x.profit = -10;
    x.losses = 2;
    x.state = 2;
    x.workers = 1;
    x.made = 5;
    x.target = 500;
    x.words = 23;
    const u: *Utility = @ptrCast(&data[67]);
    u.wage = 10;
    u.used = 100;
    u.price = 20;
    u.branches = 1;
    data[86] = 0.5;
    data[87] = -1;
    const y: *Claim = @ptrCast(&data[90]);
    y.profit = -100;
    y.state = 2;
    y.target = 500;
    try std.testing.expect(close(data[0..0]));
    try std.testing.expect(!close(data[0 .. data.len - 1]));
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(10 * (@as(f64, 24) / 110), x.paid);
    try std.testing.expectEqual(x.paid * 0.5, data[87]);
    try std.testing.expectEqual(100 * (@as(f64, 24) / 110), y.paid);
    try std.testing.expectEqual(24 - (24 - x.paid - y.paid), f.paid);
    try std.testing.expectEqual(x.paid + y.paid, b.paid);
    try std.testing.expectEqual(110, f.requested);
}
