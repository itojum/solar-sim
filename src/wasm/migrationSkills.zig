// A cargo manifest records the qualifications of the workforce actually
// leaving. Both ground moves and crew replacements use this same book.
const std = @import("std");
fn number(n: usize) f64 {
    return @floatFromInt(n);
}
fn count(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= number(max) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
const Manifest = struct { scientists: f64, engineers: f64, skilled: f64 };
const Service = extern struct {
    need: f64,
    served: f64,
    fn access(s: Service) f64 {
        return if (s.need == 0) 1 else @min(1, s.served / s.need);
    }
};
pub fn reconcileSpecialists(jobs: []f64, engineers: f64) void {
    var total: f64 = 0;
    for (jobs) |j| total += j;
    var left = engineers;
    if (total <= left) return;
    for (jobs) |*j| {
        if (j.* == 0) continue;
        const hired = @round(j.* * left / total);
        total -= j.*;
        left -= hired;
        j.* = hired;
    }
}
pub fn education(skilled: f64, engineers: f64, scientists: f64, force: f64) f64 {
    return @min(1, (skilled + 3 * engineers + 6 * scientists) / @max(1, force));
}
// Same local participation rule before and after a move. A new census
// has no history of missed care yet.
pub fn participation(city: bool, trend: bool, young: f64, adult: f64, mature: f64, elder: f64, senior: f64, children: f64, nursing: f64) f64 {
    const unpaid = if (trend) 0.13 * young * (1 - children) + 0.16 * elder * (1 - nursing) else 0;
    const base = if (city) 0.48 * (adult + mature) / 0.57 - unpaid else 0.48;
    return @min(0.6, @max(0.3, base + senior));
}
const Site = extern struct {
    population: f64,
    owner: f64,
    city: f64,
    disabled: f64,
    demography: f64,
    trend: f64,
    young: f64,
    adult: f64,
    mature: f64,
    elder: f64,
    senior: f64,
    children: Service,
    nursing: Service,
    energy: f64,
    academy: f64,
    force: f64,
    skilled: f64,
    engineers: f64,
    scientists: f64,
    researchers: f64,
    faculty: f64,
    seats: f64,
    power: f64,
    education: f64,
    uptime: f64,
    first: f64,
    jobs: f64,
    changed: f64,
    participation: f64,

    fn labor(s: Site) f64 {
        return participation(s.demography != 0 and s.city != 0, s.demography != 0 and s.trend != 0, s.young, s.adult, s.mature, s.elder, s.senior, s.children.access(), s.nursing.access());
    }
    pub fn workforce(s: Site) f64 {
        return if (s.disabled != 0) 0 else @floor(s.population * s.participation);
    }
    fn educate(s: *Site) void {
        s.education = education(s.skilled, s.engineers, s.scientists, s.force);
        s.changed = 1;
    }
    fn reconcile(s: Site, assignments: []f64) void {
        const first: usize = @intFromFloat(s.first);
        const n: usize = @intFromFloat(s.jobs);
        reconcileSpecialists(assignments[first..][0..n], s.engineers);
    }
    pub fn resize(s: *Site, force: f64, assignments: []f64) void {
        if (force == s.force) return;
        if (force < s.force) {
            const ratio = force / s.force;
            s.scientists = @round(ratio * s.scientists);
            s.engineers = @min(force - s.scientists, @round(ratio * s.engineers));
            s.skilled = @min(force - s.scientists - s.engineers, @round(ratio * s.skilled));
            s.faculty = @min(s.scientists, @round(ratio * s.faculty));
            s.researchers = @min(s.scientists - s.faculty, @round(ratio * s.researchers));
            s.power = @min(s.power, s.researchers);
            s.seats = @min(s.seats, @floor(force * 0.04));
            s.reconcile(assignments);
        }
        s.force = force;
        s.educate();
    }
    fn passengers(s: Site, pool: f64, n: f64) f64 {
        return @min(pool, @round(n * @max(0, pool / s.force)));
    }
    fn board(s: *Site, n: f64, jobs: []f64) ?Manifest {
        if (n == 0 or s.academy == 0) return null;
        s.resize(s.workforce(), jobs);
        const remaining = @max(0, @floor((s.population - n) * s.participation));
        const leaving = @max(0, s.force - remaining);
        if (leaving == 0) return null;
        const scientists = @min(leaving, s.passengers(s.scientists, leaving));
        const engineers = @min(leaving - scientists, s.passengers(s.engineers, leaving));
        const skilled = @min(leaving - scientists - engineers, s.passengers(s.skilled, leaving));
        s.skilled -= skilled;
        s.engineers -= engineers;
        if (engineers != 0) s.reconcile(jobs);
        s.scientists -= scientists;
        s.force = remaining;
        s.faculty = @min(s.scientists, s.faculty);
        s.researchers = @min(s.researchers, s.scientists - s.faculty);
        s.power = @min(s.power, s.researchers);
        s.educate();
        return .{ .scientists = scientists, .engineers = engineers, .skilled = skilled };
    }
    // Newly founded schools start with the incoming roster. A school first
    // recognized at market opening uses the local qualification estimates.
    pub fn initialize(s: *Site, force: f64, incoming: bool) void {
        const city = s.city != 0;
        s.academy = 1;
        s.force = force;
        s.seats = @floor(force * (if (city) @as(f64, 0.014) else 0.009));
        s.uptime = if (s.energy != 0) 1 else 0;
        s.skilled = if (incoming) 0 else @floor(force * (if (city) @as(f64, 0.24) else 0.29));
        s.engineers = if (incoming) 0 else @floor(force * (if (city) @as(f64, 0.06) else 0.15));
        s.scientists = if (incoming) 0 else @floor(force * (if (city) @as(f64, 0.017) else 0.026));
        s.faculty = if (incoming) 0 else @round(s.seats * 0.35);
        s.researchers = if (incoming) 0 else s.seats - s.faculty;
        s.power = s.researchers * s.uptime;
        if (!incoming) s.educate();
    }
    fn land(s: *Site, crew: Manifest, jobs: []f64) bool {
        const force = s.workforce();
        if (s.academy == 0) {
            if (force == 0) return false;
            s.initialize(force, true);
        }
        s.resize(force, jobs);
        var room = @max(0, s.force - s.scientists - s.engineers - s.skilled);
        const scientists = @min(room, crew.scientists);
        s.scientists += scientists;
        room -= scientists;
        const engineers = @min(room, crew.engineers);
        s.engineers += engineers;
        room -= engineers;
        s.skilled += @min(room, crew.skilled);
        s.educate();
        return true;
    }
};
const width = @sizeOf(Site) / 8;
pub const Book = struct {
    words: usize,
    sites: []Site,
    jobs: []f64,
    owners: usize,
    order: []f64,
    sequence: *f64,
    pub fn energy(self: Book, index: usize, stock: f64) void {
        self.sites[index].energy = stock;
    }
    pub fn move(self: Book, from: usize, to: usize, people: f64) void {
        if (people == 0) return;
        const a = &self.sites[from];
        const b = &self.sites[to];
        const passengers = a.board(people, self.jobs);
        a.population -= people;
        b.population += people;
        const manifest = passengers orelse return;
        if (!b.land(manifest, self.jobs)) return;
        if (a.owner == b.owner or (manifest.scientists == 0 and manifest.engineers == 0)) return;
        // Multiple visits in one month renew the same expiry. Retain the order
        // of first insertion across source countries for stable save snapshots.
        const owner: usize = @intFromFloat(a.owner);
        const host: usize = @intFromFloat(b.owner);
        const entry = &self.order[host * self.owners + owner];
        if (entry.* == 0) {
            self.sequence.* += 1;
            entry.* = self.sequence.*;
        }
    }
};
pub const Roster = struct {
    words: usize,
    sites: []Site,
    jobs: []f64,
    owners: usize,
};
pub fn roster(data: []f64, n: usize) ?Roster {
    if (data.len < 4 or n > (data.len - 4) / width) return null;
    const start = 4 + n * width;
    const jobs = count(data[1], data.len - start) orelse return null;
    const owners = count(data[0], n) orelse return null;
    const sites: []Site = @ptrCast(data[4..start]);
    for (sites) |*s| {
        if (count(s.owner, if (owners == 0) 0 else owners - 1) == null) return null;
        const first = count(s.first, jobs) orelse return null;
        if (count(s.jobs, jobs - first) == null) return null;
        s.changed = 0;
        s.participation = s.labor();
    }
    return .{ .words = start + jobs, .sites = sites, .jobs = data[start..][0..jobs], .owners = owners };
}
pub fn parse(data: []f64, n: usize) ?Book {
    const r = roster(data, n) orelse return null;
    const owners = r.owners;
    if (owners > 0 and owners > (data.len - r.words) / owners) return null;
    data[2] = 0;
    data[3] += 720;
    const end = r.words + owners * owners;
    const order = data[r.words..end];
    @memset(order, 0);
    return .{ .words = end, .sites = r.sites, .jobs = r.jobs, .owners = owners, .order = order, .sequence = &data[2] };
}

test "round trip carries a new academy and specialists through the same roster" {
    try std.testing.expectEqual(31, width);
    var d: [4 + 2 * width + 2 + 4]f64 = @splat(0);
    d[0..4].* = .{ 2, 2, 0, 111 };
    d[4] = 1000;
    d[4 + 16 .. 4 + 24].* = .{ 1, 480, 120, 60, 30, 20, 10, 45 };
    d[4 + 28] = 2;
    d[4 + width + 1] = 1;
    d[4 + 2 * width ..][0..2].* = .{ 40, 20 };
    const book = parse(&d, 2) orelse return error.Invalid;
    try std.testing.expectEqual(d.len, book.words);
    book.energy(1, 5);
    book.move(0, 1, 500);
    try std.testing.expectEqual(240, book.sites[0].force);
    try std.testing.expectEqual(30, book.sites[1].engineers);
    try std.testing.expectEqual(1, book.sites[1].uptime);
    try std.testing.expectEqualSlices(f64, &.{ 20, 10 }, book.jobs);
    book.move(1, 0, 100);
    try std.testing.expectEqual(600, book.sites[0].population);
    try std.testing.expectEqual(36, book.sites[0].engineers);
    try std.testing.expectEqual(24, book.sites[1].engineers);
    try std.testing.expectEqualSlices(f64, &.{ 0, 2, 1, 0 }, book.order);
    try std.testing.expectEqual(831, d[3]);
    try std.testing.expect(parse(d[0 .. d.len - 1], 2) == null);
}
test "a shrinking source resizes university seats even if nobody qualified travels" {
    var d: [4 + 2 * width]f64 = @splat(0);
    d[4] = 100;
    d[4 + 16] = 1;
    d[4 + 17] = 100;
    d[4 + 23] = 12;
    const book = parse(&d, 2) orelse return error.Invalid;
    book.move(0, 1, 0.1);
    try std.testing.expectEqual(1, book.sites[0].seats);
    try std.testing.expectEqual(47, book.sites[0].force);
    try std.testing.expectEqual(0, book.sites[1].academy);
}
