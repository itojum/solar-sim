const std = @import("std");
const bonds = @import("bonds.zig");
const budget = @import("budget.zig");
const dt = @as(f64, 30) / 365.2425;

fn size(x: f64, max: usize) ?usize {
    if (x >= 0 and x <= @as(f64, @floatFromInt(max)) and x == @floor(x)) return @intFromFloat(x);
    return null;
}

const Country = extern struct {
    houses: f64,
    investors: f64,
    requests: f64,
    claims: f64,
    lots: f64,
    parent: f64,
    previous: f64,
    gdp: f64,
    real: f64,
    residents: f64,
    household: f64,
    customs: f64,
    corporate: f64,
    war: f64,
    old_trend: f64,
    old_debt: f64,
    old_balance: f64,
    old_stress: f64,
    old_cash: f64,
    old_spending: f64,
    current: f64,
    financed: f64,
    deflator: f64,
    inflation: f64,
    scar: f64,
    missed: f64,
    cash: f64,
    recurring: f64,
    prior_arms: f64,
    prior_works: f64,
    paid_arms: f64,
    paid_works: f64,
    cap_arms: f64,
    cap_works: f64,
    review: f64,
    months: f64,
    draw: f64,
    cut: f64,
    deficit: f64,
    defense: f64,
    research: f64,
    social: f64,
    works: f64,
    military: f64,
    welfare: f64,
    expansion: f64,
    caution: f64,
    science: f64,
    frontier: f64,
    due: f64,
    abroad: f64,
    settlement: f64,
    yard: f64,
    aid: f64,
    frozen: f64,
    coverage: f64,
    benefit: f64,
    rate: f64,
    // The output and accumulation fields start at trend.
    trend: f64,
    premiums: f64,
    payouts: f64,
    pressure: f64,
    population: f64,
    income: f64,
    taxable: f64,
    spent: f64,
    allocation: f64,
    subsidy: f64,
    recipients: f64,
    support: f64,
    unemployment: f64,
    consumption: f64,
    revenue: f64,
    interest: f64,
    maturity: f64,
    base_rate: f64,
    premium: f64,
    confidence: f64,
    bids: f64,
    available: f64,
    damage: f64,
    project_weight: f64,
    grant: f64,
    investment: f64,
    requested: f64,
    tribute_income: f64,
    grant_income: f64,
    investment_income: f64,
    tribute: f64,
    grants: f64,
    foreign_investment: f64,
    arms_fill: f64,
    works_fill: f64,
    next_tax: f64,
    research_limit: f64,
    debt: f64,
    reserves: f64,
    spending: f64,
    balance: f64,
    stress: f64,
    write_off: f64,
    keep: f64,
    policy: f64,
    failed: f64,
    stimulus: f64,
    total_defense: f64,
    total_works: f64,
    total_social: f64,
    refinanced: f64,
    issued: f64,
    shortfall: f64,
    advance: f64,
    paid: f64,
    defense_share: f64,
    principal: [3]f64,
    purchases: [3]f64,
    coupons: [3]f64,
    redeemed: [3]f64,
    losses: [3]f64,
};

const width = @sizeOf(Country) / 8;
const Home = extern struct {
    rent: f64,
    research: f64,
    allowance: f64,
    subsidy: f64,
    population: f64,
    labor: f64,
    unemployed: f64,
    force: f64,
    reference: f64,
    premiums: f64,
    payouts: f64,
    elder: f64,
    unrest: f64,
    income: f64,
    payroll: f64,
    damage: f64,
    project: f64,
    works: f64,
    weight: f64,
    support: f64,
    investment: f64,
};
const home_width = @sizeOf(Home) / 8;

const Constants = extern struct {
    count: f64,
    ordinary: f64,
    consumption: f64,
    procurement: f64,
};

// The order of existing claims and of new bids can differ. Store each claim
// once and address it by investor index in both passes.
const Ledger = struct {
    homes: []Home,
    investors: []f64,
    sectors: []f64,
    requests: []f64,
    claims: []f64,
    lots: []f64,
    payments: []f64,
    shares: []f64,
    awards: []f64,

    fn take(rest: *[]f64, count: f64, stride: usize, header: usize) ?[]f64 {
        if (rest.len < header) return null;
        const n = size(count, (rest.len - header) / stride) orelse return null;
        const row = rest.*[0 .. header + n * stride];
        rest.* = rest.*[row.len..];
        return row;
    }
    fn read(r: *Country, rest: *[]f64) ?Ledger {
        return .{
            .homes = @ptrCast(take(rest, r.houses, home_width, 0) orelse return null),
            .investors = take(rest, r.investors, 4, 9) orelse return null,
            .sectors = take(rest, r.investors, 1, 0) orelse return null,
            .requests = take(rest, r.requests, 2, 0) orelse return null,
            .claims = take(rest, r.claims, 4, 0) orelse return null,
            .lots = take(rest, r.lots, 1, 0) orelse return null,
            .payments = take(rest, r.investors, 6, 8) orelse return null,
            .shares = take(rest, r.houses, 3, 12) orelse return null,
            .awards = take(rest, r.houses, 4, 6) orelse return null,
        };
    }
};

// Shared with the standard monthly pass. A production close can already
// price existing debt and assess social entitlements before the auction.
pub fn benefits(r: anytype, b: anytype, force: *f64, unemployed: *f64) void {
    b.weight = b.population + 0.8 * b.unemployed;
    r.recipients += b.weight;
    b.support = if (b.population != 0 and b.labor != 0) @max(0, b.unemployed - 0.06 * b.force) * b.reference * 0.5 / dt else 0;
    r.support += b.support;
    if (b.labor == 0) return;
    r.premiums += b.premiums / dt;
    r.payouts += b.payouts / dt;
    r.population += b.population;
    r.pressure += b.population * (b.elder * 1.8 + b.unrest / 150);
    r.income += b.income / dt;
    r.taxable += b.payroll / dt;
    force.* += b.force;
    unemployed.* += b.unemployed;
}

pub fn accrue(r: anytype, investors: []f64, lots: []const f64, order: ?[]f64) bool {
    @memset(investors, 0);
    const n = investors.len / 4;
    if (order) |slots| {
        if (slots.len != n) return false;
        @memset(slots, -1);
    }
    var seen: usize = 0;
    if (n == 0) return lots.len == 0 and order != null;
    var pos: usize = 0;
    while (pos < lots.len) {
        if (lots.len - pos < 3) return false;
        const lot = lots[pos..][0..3];
        pos += 3;
        const count = size(lot[2], (lots.len - pos) / 2) orelse return false;
        for (0..count) |_| {
            const i = size(lots[pos], n - 1) orelse return false;
            const amount = lots[pos + 1];
            pos += 2;
            const annual = amount * lot[0];
            const investor = investors[4 * i ..][0..4];
            if (order) |slots| {
                // In closeMarkets the bid column is still free. Remember
                // first appearances even for a zero principal.
                if (investor[0] == 0) {
                    investor[0] = 1;
                    slots[seen] = @floatFromInt(i);
                    seen += 1;
                }
            }
            investor[3] += amount;
            investor[2] += annual * dt;
            r.interest += annual;
            if (lot[1] != 0) {
                investor[1] += amount;
                r.maturity += amount;
            }
        }
    }
    return true;
}

fn domestic(r: *Country, l: Ledger, config: Constants) bool {
    var rent: f64 = 0;
    var force: f64 = 0;
    var unemployed: f64 = 0;
    for (l.homes) |*b| {
        rent += b.rent / dt;
        r.spent += b.research / dt;
        r.allocation += b.allowance / dt;
        r.subsidy += b.subsidy / dt;
        r.project_weight += b.project;
        r.damage = @max(r.damage, b.damage);
        b.investment = 0;
        benefits(r, b, &force, &unemployed);
    }
    r.unemployment = if (force != 0) unemployed / force else 0;
    r.consumption = config.consumption * @max(0, r.household - rent);
    r.revenue = r.premiums + r.income + r.corporate + r.consumption + r.customs;
    const g = @max(0, r.gdp);
    r.trend = if (r.previous != 0) r.old_trend * 0.91 + g * 0.09 else g;
    const rates = bonds.rates(.{ .prior = r.old_debt, .trend = r.trend, .real = r.real, .nominal = r.gdp, .previous = r.financed, .deflator = r.deflator, .inflation = r.inflation, .scar = r.scar, .unemployment = r.unemployment, .balance = r.old_balance, .war = r.war, .stress = r.old_stress });
    r.deflator = rates[0];
    r.inflation = rates[1];
    r.base_rate = rates[2];
    r.scar = rates[3];
    r.premium = rates[4];
    r.confidence = rates[5];
    if (r.financed == 0) r.cash = @max(0, r.trend * 0.95 - r.old_debt);
    const investors = l.investors[9..];
    if (!accrue(r, investors, l.lots, null)) return false;
    const n = investors.len / 4;
    for (0..l.requests.len / 2) |j| {
        const i = size(l.requests[2 * j], n - 1) orelse return false;
        const sector = l.sectors[i];
        const cash = if (sector == 2) r.cash else l.requests[2 * j + 1];
        var out: [2]f64 = undefined;
        if (bonds.bids(&.{ r.base_rate + r.premium, r.confidence, r.trend, r.bids, cash, investors[i * 4 + 3], sector }, &out) != 2) return false;
        r.bids = out[0];
        investors[i * 4] = out[1];
    }
    if (r.old_stress == 0 and r.missed <= 1e-10 * @max(1, r.old_trend) and r.houses > 0) {
        const maturing = r.maturity * (1 - r.confidence);
        const available = r.revenue - r.subsidy - r.interest + (r.old_cash - maturing) / dt;
        const debt = r.old_debt / @max(1, r.old_trend);
        r.available = @max(0, @min(available, r.revenue * 0.12 * std.math.clamp((1.5 - debt) * 2, 0, 1)));
    }
    return true;
}

// Assess before any grants arrive, then prorate all siblings together.
fn transfers(countries: []Country) bool {
    for (countries) |*r| {
        if (r.parent < 0 or r.houses == 0) continue;
        const lord = &countries[size(r.parent, countries.len - 1) orelse return false];
        if (lord.houses == 0) continue;
        const floor = if (lord.residents != 0) 0.2 * (lord.gdp / lord.residents) * r.residents else 0;
        const scale = @max(0, r.gdp, r.old_trend * 0.5, floor);
        const shortfall = if (scale > 0) 1 - r.revenue / (0.09 * scale) else 1;
        const leverage = r.old_debt / @max(1, scale);
        const need = if (r.old_stress != 0) 1 else std.math.clamp(@max(shortfall, r.damage, leverage - 0.75, -r.old_balance / @max(1, 0.08 * scale)), 0, 1);
        r.tribute = @min(r.available, r.revenue * 0.055 * std.math.clamp(1 - 2 * need, 0, 1));
        lord.tribute_income += r.tribute;
        r.grant = 0.012 * scale * need;
        r.investment = if (r.project_weight > 0) scale * 0.004 * (1 + r.damage) else 0;
        lord.requested = lord.requested + r.grant + r.investment;
    }
    for (countries) |*r| {
        if (r.parent < 0 or r.houses == 0) continue;
        const lord = &countries[@as(usize, @intFromFloat(r.parent))];
        if (!(lord.requested > 0)) continue;
        const factor = @min(1, lord.available / lord.requested);
        r.grant_income = r.grant * factor;
        r.investment_income = r.investment * factor;
        lord.grants += r.grant_income;
        lord.foreign_investment += r.investment_income;
    }
    return true;
}

fn follow(prior: f64, done: f64, cap: f64) f64 {
    const now = if (cap > 0) @min(1, done / cap) else if (prior >= 0) prior else 1;
    return if (prior < 0) now else 0.9 * prior + 0.1 * now;
}

fn settle(r: *Country, l: Ledger, config: Constants) bool {
    const revenue = r.revenue + r.tribute_income + r.grant_income;
    const outbound = r.tribute + r.grants + r.foreign_investment;
    r.recurring = if (r.financed != 0) r.recurring * 0.91 + revenue * 0.09 else revenue;
    const leverage = r.old_debt / @max(1, r.trend);
    const service = r.interest / @max(1, r.recurring);
    const fragile = r.old_stress != 0 or r.scar > 0.012;
    const idle = r.old_cash - r.old_debt - r.old_spending * (r.months + r.war * 6) / 12;
    const room = if (fragile or r.previous == 0) 0 else @min(@max(0, idle) * r.draw, 0.1 * r.old_trend);
    r.arms_fill = follow(r.prior_arms, r.paid_arms, r.cap_arms);
    r.works_fill = follow(r.prior_works, r.paid_works, r.cap_works);
    const plan = budget.plan(.{
        .gdp = @max(0, r.gdp),
        .trend = r.trend,
        .receipts = r.recurring,
        .revenue = revenue,
        .leverage = leverage,
        .service = service,
        .fragile = if (fragile) 1 else 0,
        .stress = r.old_stress,
        .room = room,
        .current = r.current,
        .ordinary = config.ordinary,
        .review = r.review,
        .taxable = r.taxable,
        .unemployed = r.unemployment,
        .support = r.support,
        .cut = r.cut,
        .deficit = r.deficit,
        .defense = r.defense,
        .research = r.research,
        .social = r.social,
        .works = r.works,
        .military = r.military,
        .welfare = r.welfare,
        .expansion = r.expansion,
        .caution = r.caution,
        .science = r.science,
        .war = r.war,
        .frontier = r.frontier,
        .recipients = r.recipients,
        .pensions = r.due / dt,
        .arms_fill = r.arms_fill,
        .works_fill = r.works_fill,
        .subsidy = r.subsidy,
        .outbound = outbound,
        .payouts = r.payouts,
        .allocation = r.allocation,
        .spent = r.spent,
    });
    r.next_tax = plan[0];
    const planned = plan[7];
    const mandatory = r.subsidy + outbound + r.spent + r.payouts;
    l.investors[0..9].* = .{ r.old_cash, revenue, r.interest, r.trend, r.maturity, mandatory, planned, r.confidence, r.bids };
    if (bonds.clear(l.investors, l.payments) != l.payments.len) return false;
    const paid = l.payments;
    r.refinanced = paid[0];
    r.issued = paid[1];
    r.shortfall = paid[2];
    r.advance = paid[3];
    r.paid = paid[4];
    const executed = paid[5];
    r.reserves = paid[6];
    r.missed = paid[7];
    r.cash -= r.advance;
    for (l.sectors, 0..) |sector, j| {
        const i = size(sector, 2) orelse return false;
        const p = paid[8 + 6 * j ..][0..6];
        const flow = p[2] + p[3] - p[0];
        if (i == 2) r.cash += flow;
        p[0] += p[1]; // newly issued and refinanced claims
        p[1] = flow;
        r.principal[i] += p[5];
        r.purchases[i] += p[0];
        r.coupons[i] += p[2];
        r.redeemed[i] += p[3];
    }
    r.principal[2] += r.advance;
    r.debt = r.principal[0] + r.principal[1] + r.principal[2];
    const spending = executed + mandatory + r.interest;
    const failed = r.missed > 1e-10 * @max(1, r.trend);
    const stressed = failed or (r.debt > 2.5 * r.trend and spending > revenue);
    r.stress = if (stressed) r.old_stress + 1 else 0;
    r.failed = if (r.stress == 1 and failed) 1 else 0;
    r.keep = 1;
    if (r.stress >= 12 and r.debt > 0) {
        const target = @min(r.debt * 0.7, r.trend * 1.2);
        r.write_off = r.debt - target;
        r.keep = target / r.debt;
        for (0..3) |i| {
            r.losses[i] = r.principal[i] * (1 - r.keep);
            r.principal[i] *= r.keep;
        }
        r.debt = target;
        r.scar = 0.035;
        r.stress = 0;
    }
    r.policy = if (r.write_off != 0) 1 else if (r.missed > 1e-9 * @max(1, r.trend)) 2 else if (r.war != 0) 3 else if (fragile or leverage > 0.9 or service > 0.22) 4 else if (@max(plan[1], plan[2]) > 0.001 * r.trend) 5 else 0;
    var bidders: f64 = 0;
    for (l.homes, 0..) |*b, j| {
        if (r.investment_income > 0) b.investment = dt * r.investment_income * (b.project / r.project_weight);
        const amount = b.weight * b.works;
        bidders += amount;
        l.shares[12 + 3 * j ..][0..3].* = .{ b.weight, b.support, amount };
    }
    l.shares[0..12].* = .{ planned, executed, plan[2], plan[1], plan[5], r.trend, plan[3], plan[4], r.recipients, r.support, config.procurement, bidders };
    const shares = if (r.recipients > 0) l.shares else l.shares[0..12];
    if (budget.distribute(shares, l.awards) == 0) return false;
    r.stimulus = l.awards[0];
    r.defense_share = plan[3] / @max(1e-9, plan[3] + l.awards[1]);
    const ordinary = l.awards[2] * plan[4] * dt;
    r.total_social = l.awards[3];
    const arms = l.awards[4];
    const works = l.awards[5];
    const hold = if (r.recipients != 0) config.procurement else 0;
    r.total_defense = arms * (1 - hold) + r.paid_arms / dt;
    r.total_works = works * (1 - hold) + r.paid_works / dt;
    r.settlement /= dt;
    r.yard /= dt;
    r.aid /= dt;
    const actual = spending - arms - works + r.total_defense + r.total_works + r.settlement + r.aid;
    r.revenue = revenue + r.investment_income + r.yard;
    r.research_limit = if (r.frozen != 0) 0 else plan[6] * (if (planned != 0) executed / planned else 1);
    r.spending = actual + r.investment_income;
    r.balance = revenue + r.yard - actual;
    r.reserves += (arms + works) * hold * dt;
    if (r.due != 0) {
        const surplus = @max(0, r.cash - 0.45 * r.trend);
        const gains = @max(0, r.cash - 0.95 * r.trend);
        const payment = @min(r.due, surplus, (surplus + gains) * dt / 20);
        r.cash -= payment;
        const covered = payment / r.due;
        const abroad = @min(ordinary / r.due, 1 - covered);
        const exported = abroad * r.abroad;
        const local = ordinary - exported;
        if (exported > 0 and r.recipients != 0) {
            for (l.homes, 0..) |b, j| {
                const transfer = &l.awards[6 + 4 * j];
                transfer.* = @max(0, transfer.* - exported * (b.weight / r.recipients));
            }
        }
        for (0..l.claims.len / 4) |i| {
            const c = l.claims[4 * i ..][0..4];
            const claim = c[0];
            c[0] = claim * (covered + if (c[1] != 0) @as(f64, 0) else abroad);
            c[3] = @min(local * (if (r.recipients != 0) c[2] / r.recipients else 0), claim * (1 - covered));
        }
    }
    if (r.recipients != 0) {
        for (l.homes, 0..) |_, j| {
            l.awards[8 + 4 * j] *= config.procurement;
            l.awards[9 + 4 * j] *= config.procurement;
        }
    }
    const strain = std.math.clamp((r.debt / @max(1, r.trend) - 0.75) * 0.65 + (if (r.stress != 0) @as(f64, 0.45) else 0) + (@max(0, -r.balance) / @max(1, r.trend)) * 2, 0, 1);
    const pressure = r.pressure / @max(1, r.population);
    const coverage = std.math.clamp(0.69 + r.welfare * 0.0024 + pressure * 0.24 - strain * 0.22, 0.35, 1);
    const benefit = std.math.clamp(0.84 - r.military * 0.0015 + pressure * 0.17 - strain * 0.32, 0.28, 0.96);
    const rate = std.math.clamp((r.payouts * dt / @max(1, r.taxable * dt)) * (0.72 + strain * 0.24), 0.002, 0.105);
    r.coverage += 0.025 * (coverage - r.coverage);
    r.benefit += 0.025 * (benefit - r.benefit);
    r.rate += 0.07 * (rate - r.rate);
    return true;
}

// Open every auction against the same balances. Foreign receipts enter
// only after all tribute and investment requests have been assessed.
pub fn close(data: []f64) bool {
    if (data.len < 4) return false;
    const config = @as(*const Constants, @ptrCast(data.ptr)).*;
    const n = size(config.count, (data.len - 4) / width) orelse return false;
    const countries: []Country = @ptrCast(data[4..][0 .. width * n]);
    const rows = data[4 + n * width ..];
    var rest = rows;
    for (countries) |*r| {
        const fields: *[width]f64 = @ptrCast(r);
        @memset(fields[58..], 0);
        const ledger = Ledger.read(r, &rest) orelse return false;
        if (!domestic(r, ledger, config)) return false;
    }
    if (rest.len != 0 or !transfers(countries)) return false;
    rest = rows;
    for (countries) |*r| {
        const ledger = Ledger.read(r, &rest) orelse return false;
        if (!settle(r, ledger, config)) return false;
    }
    return true;
}

// Warrants reduce cash in site order. Only positive operating profits are
// taxable, with each operator of a split facility assessed independently.
pub fn receipts(data: []f64) bool {
    if (data.len < 4) return false;
    const n = size(data[0], (data.len - 4) / 10) orelse return false;
    const books = data[4..][0 .. n * 10];
    var rest = data[4 + n * 10 ..];
    const count = size(data[1], rest.len / 5) orelse return false;
    if (n == 0) return rest.len == 0;
    for (0..count) |_| {
        const i = size(rest[0], n - 1) orelse return false;
        const r = books[10 * i ..][0..10];
        r[0] = @max(0, r[0] - (rest[4] + rest[3]));
        r[1] += rest[3];
        r[2] += rest[4];
        r[3] += rest[1];
        r[4] += rest[2];
        rest = rest[5..];
    }
    // Accrual is by age at residence. Multiple former employers may have
    // merged into one payer; keep the original summation order for both
    // the national bill and each household's benefit.
    const claims = size(data[3], rest.len / 20) orelse return false;
    for (0..claims) |j| {
        if (rest.len < 20) return false;
        const row = rest[0..20];
        rest = rest[20..];
        const origins = size(row[3], rest.len / 2) orelse return false;
        var accrued: f64 = 0;
        for (0..8) |i| accrued += row[4 + 2 * i] * row[5 + 2 * i];
        const due = row[0] * accrued * 0.01 * row[1];
        row[0] = due;
        for (0..origins) |_| {
            const i = size(rest[0], n - 1) orelse return false;
            const r = books[10 * i ..][0..10];
            const amount = due * rest[1];
            r[6] += amount;
            if (row[2] != rest[0]) r[7] += amount;
            const residence: f64 = @floatFromInt(j + 1);
            if (r[8] != residence) r[9] = 0;
            r[8] = residence;
            r[9] += amount;
            rest[1] = r[9];
            rest = rest[2..];
        }
    }
    while (rest.len > 0) {
        if (rest.len < 2) return false;
        const i = size(rest[0], n - 1) orelse return false;
        const firms = size(rest[1], rest.len - 2) orelse return false;
        rest = rest[2..];
        var amount: f64 = 0;
        for (0..firms) |_| {
            if (rest.len == 0) return false;
            const shop = size(rest[0], rest.len - 1) orelse return false;
            var tax: f64 = 0;
            for (rest[1..][0..shop]) |profit| tax += @max(0, profit) * data[2];
            rest[0] = tax;
            amount += tax;
            rest = rest[1 + shop ..];
        }
        books[i * 10 + 5] += amount;
    }
    for (0..n) |i| books[i * 10 + 5] *= 365.2425 / 30.0;
    return true;
}

test "warrants and split operators keep losses separate" {
    var data = [_]f64{ 1, 1, 0.2, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 20, 3, 4, 0, 2, 2, 10, -5, 1, 20 };
    try std.testing.expect(receipts(&data));
    try std.testing.expectEqual(5, data[4]);
    try std.testing.expectEqual(2, data[21]);
    try std.testing.expectEqual(4, data[24]);
}

test "two historic employers resolve to one foreign pension payer" {
    var d: [4 + 20 + 20 + 4]f64 = @splat(0);
    d[0] = 2;
    d[3] = 1;
    d[24..30].* = .{ 100, 2, 0, 2, 0.25, 40 };
    d[44..48].* = .{ 1, 0.25, 1, 0.75 };
    try std.testing.expect(receipts(&d));
    try std.testing.expectEqual(20, d[24]);
    try std.testing.expectEqual(20, d[20]);
    try std.testing.expectEqual(20, d[21]);
    try std.testing.expectEqual(20, d[47]);
}
test "a treasury with no homes can still fund its bank and close" {
    var data: [4 + 129 + 9 + 4 + 1 + 2 + 8 + 6 + 12 + 6]f64 = @splat(0);
    data[0..4].* = .{ 1, 0.2, 0.065, 0.7 };
    const r: *Country = @ptrCast(&data[4]);
    r.parent = -1;
    r.investors = 1;
    r.requests = 1;
    r.works = 1;
    r.gdp = 100;
    r.customs = 10;
    r.prior_arms = -1;
    r.prior_works = -1;
    data[4 + 129 + 13] = 2;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(100, r.trend);
    try std.testing.expectEqual(1, r.arms_fill);
    try std.testing.expect(!close(data[0 .. data.len - 1]));
}

// Freeze payer capacity before receiving anything, then spend that room
// across treaties in agreement order. Rows are updated in place.
pub fn peace(data: []f64) bool {
    if (data.len < 3) return false;
    const day = data[0];
    const n = size(data[1], (data.len - 3) / 9) orelse return false;
    if (n == 0) return false;
    const books = data[3..][0 .. 9 * n];
    var rest = data[3 + 9 * n ..];
    const orders = size(data[2], rest.len / 3) orelse return false;
    for (0..n) |i| {
        const r = books[9 * i ..][0..9];
        r[8] = r[0] - r[1] / 12;
    }
    for (0..orders) |_| {
        const owner = size(rest[0], n - 1) orelse return false;
        books[9 * owner + 8] -= rest[1] + rest[2];
        rest = rest[3..];
    }
    for (0..n) |i| {
        const r = books[9 * i ..][0..9];
        r[8] = @max(0, @min(r[2] / 1200, r[8] * 0.05));
    }
    if (rest.len % 12 != 0) return false;
    while (rest.len > 0) {
        const c = rest[0..12];
        rest = rest[12..];
        const payer = size(c[0], n - 1) orelse return false;
        const recipient = size(c[1], n - 1) orelse return false;
        const from = books[9 * payer ..][0..9];
        const to = books[9 * recipient ..][0..9];
        c[9] = if (c[6] != 0) @min(c[9], @max(0, c[7] - c[8])) else 0;
        if (day <= c[2] or day > c[3] or c[10] != 0 or c[11] != 0 or from[6] == 0 or to[6] == 0 or from[7] != 0) continue;
        const paid = @min(c[4] - c[5], from[8]);
        if (paid <= 0) continue;
        c[5] += paid;
        c[10] = 1;
        from[8] -= paid;
        from[0] -= paid;
        to[0] += paid;
        const annual = paid * 365.2425 / 30;
        from[4] += annual;
        to[5] += annual;
        from[1] += annual;
        from[3] -= annual;
        to[2] += annual;
        to[3] += annual;
    }
    return true;
}

test "treaties compete for one payer cap after escrow" {
    var d = [_]f64{ 30, 2, 1, 500, 120, 1200, 1080, 0, 0, 1, 0, 0, 0, 120, 100, -20, 0, 0, 1, 0, 0, 0, 280, 200, 0, 1, 0, 720, 30, 0, 1, 0.2, 0.1, 0.3, 0, 0, 0, 1, 0, 720, 30, 0, 1, 0.2, 0.1, 0.3, 0, 0 };
    try std.testing.expect(peace(&d));
    try std.testing.expectEqual(499.5, d[3]);
    try std.testing.expectEqual(0.5, d[12]);
    try std.testing.expectEqual(0.5, d[29]);
    try std.testing.expectEqual(0, d[41]);
    try std.testing.expectEqual(0.1, d[33]);
}
