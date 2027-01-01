const std = @import("std");

const Nation = extern struct {
    trade: f64,
    autonomy: f64,
    military: f64,
    welfare: f64,
    overlord: f64,
};

const Site = extern struct {
    owner: f64,
    city: f64,
    population: f64,
    housing: f64,
    visitors: f64,
    vacancy: f64,
    unemployment: f64,
    unrest: f64,
    hardship: f64,
    coverage: f64,
    pressure: f64,
    water: f64,
    water_reserve: f64,
    food: f64,
    energy: f64,
    energy_reserve: f64,
    damage: f64,
    living: f64,
    wages: f64,
    burden: f64,
    poverty: f64,
    safety: f64,
    children: f64,
    elders: f64,
    autonomy: f64,
    booked: f64,

    distress: f64,
    invitation: f64,
    beds: f64,
    shelter: f64,
    crisis: f64,
    score: f64,
    target: f64,
    people: f64,
    cause: f64,

    fn profile(b: *Site, host: Nation) void {
        const space = @max(0, @floor(b.housing - b.population - b.visitors));
        const room = space / @max(1, b.housing);
        b.distress = clamp(@max((b.unrest - 50) / 40, (b.unemployment - 0.2) / 0.3, b.hardship - 0.12, 0.78 - b.coverage));
        const openness = std.math.clamp(0.48 + 0.004 * host.trade + 0.002 * host.autonomy - 0.003 * host.military, 0.15, 1);
        b.invitation = b.pressure * openness * clamp(1 - 8 * b.unemployment) * clamp((70 - b.unrest) / 35);
        const intake = b.population * (0.00038 + @min(0.004, 0.025 * b.vacancy) + 0.001 * b.invitation) * clamp(1 - 3 * b.unemployment);
        const water = b.water / b.water_reserve;
        const energy = b.energy / b.energy_reserve;
        // Missing reserve denominators cannot make a settlement a safe host.
        const supply = if (std.math.isNan(water) or std.math.isNan(energy) or std.math.isNan(b.food))
            std.math.nan(f64)
        else
            @min(water, b.food, energy);
        b.beds = if (b.unrest < 70 and supply > 0.12 and b.coverage > 0.82)
            @max(0, @floor(@min(space, intake)) - b.booked)
        else
            0;
        b.shelter = if (b.city != 0 and supply > 0.12 and b.coverage >= 0.95 and b.damage < 0.25 and b.unrest < 60)
            @max(0, @floor(@min(space, b.population * 0.002)) - b.booked)
        else
            0;
        b.crisis = if (b.city != 0 and supply < 0.045)
            clamp(1 - b.coverage / 0.82) * (1 - supply / 0.045)
        else
            0;
        b.score = b.living - 30 * b.burden + b.wages + 12 * clamp(room * 4) + 25 * clamp(b.vacancy * 6) -
            44 * b.unemployment - 0.34 * b.unrest - 12 * b.poverty - 15 * b.hardship + 2 * b.safety +
            4 * b.children + 2 * b.elders + 2 * b.autonomy - 12 * b.damage + 10 * b.invitation;
        b.target = -1;
        b.people = 0;
        b.cause = 0;
    }

    fn ranked(sites: []const Site, i: f64, j: f64) bool {
        const a = &sites[@intFromFloat(i)];
        const b = &sites[@intFromFloat(j)];
        if ((a.crisis > 0) != (b.crisis > 0)) return a.crisis == 0;
        if (a.crisis != b.crisis) return a.crisis > b.crisis;
        return a.score > b.score;
    }

    fn reason(a: *const Site, b: *const Site, hiring: f64) f64 {
        if (a.distress > 0.4) return 1;
        const wages = b.wages - a.wages;
        const living = b.living - a.living;
        const jobs = 25 * (clamp(b.vacancy * 6) - clamp(a.vacancy * 6)) + 44 * (a.unemployment - b.unemployment);
        if (@max(wages, living) > @max(2, jobs, hiring * 10)) return if (wages > living) 2 else 3;
        if (hiring > 0.3) return 4;
        if (a.unemployment > b.unemployment + 0.03) return 5;
        return if (b.vacancy > 0.04) 6 else 7;
    }
};

fn clamp(v: f64) f64 {
    return std.math.clamp(v, 0, 1);
}

const Borders = struct {
    nations: []const Nation,
    relations: []const f64,

    fn access(self: Borders, a: *const Site, b: *const Site) f64 {
        if (a.owner == b.owner) return 1;
        const from: usize = @intFromFloat(a.owner);
        const to: usize = @intFromFloat(b.owner);
        const relation = self.relations[from * self.nations.len + to];
        if (relation < -20) return 0;
        const host = self.nations[to];
        if (host.overlord == a.owner or self.nations[from].overlord == b.owner) return 0.9;
        return std.math.clamp(0.31 + 0.32 * b.invitation + relation * 0.003 + host.trade * 0.002 +
            host.welfare * 0.001 - host.military * 0.001, 0.08, 0.98);
    }
};

// The sorted index is also the write-back order for credentials and wealth.
// Opportunities stay frozen, but migrants and returning passengers share beds.
fn route(sites: []Site, order: []f64, borders: Borders, book: Residents) void {
    std.mem.sort(f64, order, @as([]const Site, sites), Site.ranked);
    for (order) |i| {
        const a = &sites[@intFromFloat(i)];
        if (a.population < 100 and a.crisis == 0) continue;
        var utility: f64 = 0;
        var rescue: f64 = 0;
        var best: ?usize = null;
        var reviewed: usize = 0;
        for (order) |j| {
            const index: usize = @intFromFloat(j);
            const b = &sites[index];
            const ceiling = b.score - a.score - 2;
            if (b.crisis != 0 or (a.crisis == 0 and ceiling <= utility)) break;
            if (b.beds < 1 and !(a.crisis != 0 and b.shelter != 0)) continue;
            const access = borders.access(a, b);
            const gain = access * (ceiling - (1 - access) * 6);
            const safe = if (a.crisis != 0 and access != 0)
                @min(b.shelter, @max(1, @floor(a.population * 0.02 * a.crisis * access)))
            else
                0;
            if (safe > rescue or (rescue == 0 and b.beds > 0 and gain > utility)) {
                best = index;
                utility = gain;
                rescue = safe;
            }
            if (a.crisis == 0 and access != 0) {
                reviewed += 1;
                if (reviewed == 16) break;
            }
        }
        const target = best orelse continue;
        const b = &sites[target];
        const hiring = @max(0, b.invitation - a.invitation);
        const mobile = clamp(a.unemployment / 0.1);
        const rate = clamp(utility / 38) * (0.00033 + 0.0028 * a.distress + 0.0009 * hiring * (0.25 + 0.75 * mobile));
        const ordinary = @min(b.beds, @floor(a.population * rate));
        const n = @max(rescue, ordinary);
        if (n < 1) continue;
        a.target = @floatFromInt(target);
        a.people = n;
        a.cause = if (rescue > ordinary) 0 else a.reason(b, hiring);
        const source: usize = @intFromFloat(i);
        book.move(source, target, n);
        a.population -= n;
        b.population += n;
        b.beds = @max(0, b.beds - n);
        b.shelter = @max(0, b.shelter - n);
    }
}

// Columns preserve issuer insertion order within each group. A balance of
// zero and the absence of a holding are different in the save format.
const Wallet = struct {
    row: []f64,
    fn group(site: []f64, width: usize, i: usize) Wallet {
        return .{ .row = site[2 + i * width ..][0..width] };
    }
    fn credit(dst: Wallet, issuer: f64, amount: f64) void {
        var i: usize = 2;
        while (i < dst.row.len) : (i += 2) {
            if (dst.row[i] == issuer or dst.row[i] == 0) {
                if (dst.row[i] == 0) {
                    dst.row[i] = issuer;
                    dst.row[i + 1] = 0;
                }
                dst.row[i + 1] += amount;
                return;
            }
        }
        unreachable; // issuer IDs are bounded by the number of columns
    }
    fn moveTo(src: Wallet, dst: Wallet, fraction: f64, empty: bool) void {
        const cash = src.row[1] * fraction;
        dst.row[1] += cash;
        if (!empty) src.row[1] -= cash;
        var i: usize = 2;
        while (i < src.row.len and src.row[i] != 0) : (i += 2) {
            const units = src.row[i + 1] * @min(1, fraction);
            if (!empty and units == 0) continue;
            dst.credit(src.row[i], units);
            if (!empty) src.row[i + 1] -= units;
        }
    }
};

fn settle(src: []f64, dst: []f64, groups: usize, width: usize, fraction: f64) void {
    if (src[0] == 0 or dst[0] == 0) return;
    src[1] = @max(src[1], 1);
    dst[1] = @max(dst[1], 1);
    var people: f64 = 0;
    for (0..groups) |i| {
        const target = Wallet.group(dst, width, i);
        Wallet.group(src, width, i).moveTo(target, fraction, false);
        people += target.row[0];
    }
    if (!(people > 0)) return;
    for (0..groups) |i| {
        const from = Wallet.group(dst, width, i);
        if (from.row[0] > 0) continue;
        for (0..groups) |j| {
            const target = Wallet.group(dst, width, j);
            if (target.row[0] > 0) from.moveTo(target, target.row[0] / people, true);
        }
        @memset(from.row[1..], 0);

        dst[1] = 2;
    }
}

fn indexOf(value: f64, limit: usize) ?usize {
    if (value >= 0 and value <= @as(f64, @floatFromInt(limit)) and @floor(value) == value) return @intFromFloat(value);
    return null;
}

const nation_width = @sizeOf(Nation) / 8;
const site_width = @sizeOf(Site) / 8;

pub const Book = struct {
    data: []f64,
    stride: usize,
    groups: usize,
    width: usize,
    words: usize,
    pub fn move(self: Book, from: usize, to: usize, fraction: f64) void {
        if (fraction <= 0) return;
        settle(self.data[from * self.stride ..][0..self.stride], self.data[to * self.stride ..][0..self.stride], self.groups, self.width, fraction);
    }
};

pub fn wallets(rest: []f64, n: usize) ?Book {
    if (n == 0) return null;
    if (rest.len < 2) return null;
    const groups = indexOf(rest[0], (rest.len - 2) / n) orelse return null;
    const funds = indexOf(rest[1], (rest.len - 2) / n) orelse return null;
    const width = 2 + 2 * funds;
    if (groups > ((rest.len - 2) / n) / width) return null;
    const stride = 2 + width * groups;
    if (stride > (rest.len - 2) / n) return null;
    const rows = rest[2..][0 .. n * stride];
    for (0..n) |j| {
        const site = rows[j * stride ..][0..stride];
        site[1] = 0;
        if (site[0] == 0) continue;
        for (0..groups) |g| {
            const row = Wallet.group(site, width, g).row;
            var k: usize = 2;
            while (k < width) : (k += 2) {
                if (indexOf(row[k], funds) == null) return null;
            }
        }
    }

    return .{ .data = rows, .stride = stride, .groups = groups, .width = width, .words = 2 + n * stride };
}

const Rights = @import("migrationPensions.zig");
const Training = @import("migrationSkills.zig");

pub const Residents = struct {
    states: []f64,
    assets: Book,
    rights: Rights.Book,
    training: Training.Book,
    words: usize,

    pub fn move(self: Residents, from: usize, to: usize, people: f64) void {
        if (!(people > 0)) return;
        const a = self.states[3 * from ..][0..3];
        const b = self.states[3 * to ..][0..3];
        self.assets.move(from, to, people / a[0]);
        self.rights.move(from, to, people);
        self.training.move(from, to, people);
        a[0] -= people;
        b[0] += people;
        a[1] += people;
        b[2] += people;
    }
};

pub fn residents(data: []f64, n: usize) ?Residents {
    if (n == 0 or n > data.len / 3) return null;
    const states = data[0 .. 3 * n];
    const assets = wallets(data[states.len..], n) orelse return null;
    const rights = Rights.parse(data[states.len + assets.words ..], n) orelse return null;
    const training = Training.parse(data[states.len + assets.words + rights.words ..], n) orelse return null;
    return .{ .states = states, .assets = assets, .rights = rights, .training = training, .words = states.len + assets.words + rights.words + training.words };
}

pub fn migrate(data: []f64) bool {
    if (data.len == 0) return false;
    const count = indexOf(data[0], (data.len - 1) / nation_width) orelse return false;
    if (count == 0) return false;
    const nations: []const Nation = @ptrCast(data[1..][0 .. count * nation_width]);
    const tail = data[1 + count * nation_width ..];
    if (count > tail.len / count) return false;
    const borders: Borders = .{ .nations = nations, .relations = tail[0 .. count * count] };
    var rest = tail[count * count ..];
    while (rest.len > 0) {
        const n = indexOf(rest[0], (rest.len - 1) / (site_width + 1)) orelse return false;
        if (n < 2) return false;
        const sites: []Site = @ptrCast(rest[1..][0 .. n * site_width]);
        const order = rest[1 + n * site_width ..][0..n];
        for (sites, 0..) |*b, i| {
            const owner = indexOf(b.owner, count - 1) orelse return false;
            b.profile(nations[owner]);
            order[i] = @floatFromInt(i);
        }
        rest = rest[1 + n * (site_width + 1) ..];
        const book = residents(rest, n) orelse return false;
        route(sites, order, borders, book);
        rest = rest[book.words..];
    }
    return true;
}

test "preserve source ties and never book the last refuge twice" {
    var data: [8 + 3 * (site_width + 1) + 9 + 8 + 1 + 97]f64 = @splat(0);
    data[0] = 1;
    data[7] = 3;
    const sites: []Site = @ptrCast(data[8..][0 .. 3 * site_width]);
    for (sites) |*site| {
        site.city = 1;
        site.population = 1000;
        site.water_reserve = 1;
        site.energy_reserve = 1;
    }
    sites[1].water = 1;
    sites[1].energy = 1;
    sites[1].food = 1;
    sites[1].coverage = 1;
    sites[1].housing = 2000;
    sites[1].booked = 1;
    try std.testing.expect(migrate(&data));
    try std.testing.expectEqual(1, sites[0].people);
    try std.testing.expectEqual(1, sites[0].target);
    try std.testing.expectEqual(0, sites[2].people);
    try std.testing.expect(!migrate(data[0 .. data.len - 1]));
}

test "a return trip reuses settled holdings and preserves the empty group flag" {
    var data = [_]f64{
        2, 1,
        1, 0,
        1, 100,
        1, 20,
        1, 40,
        1, 4,
        1, 0,
        1, 80,
        0, 0,
        0, 10,
        0, 0,
    };
    const book = wallets(&data, 2).?;
    book.move(0, 1, 0.5);
    try std.testing.expectEqual(160, data[15]);
    try std.testing.expectEqual(12, data[17]);
    book.move(1, 0, 0.25);
    try std.testing.expectEqual(2, data[13]);
    try std.testing.expectEqual(90, data[5]);
    try std.testing.expectEqual(13, data[7]);
    try std.testing.expectEqual(0, data[20]);
    try std.testing.expect(wallets(data[0 .. data.len - 1], 2) == null);
    data[6] = 2;
    try std.testing.expect(wallets(&data, 2) == null);
}
