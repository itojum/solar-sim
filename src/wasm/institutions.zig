const std = @import("std");

const Shop = extern struct {
    role: f64, // bank, employer, school, semiconductor plant
    state: f64, // operating, reduced, closed
    profit: f64,
    reserves: f64,
    arrears: f64,
    subsidy: f64,
    bad_debt: f64,
    capacity: f64,
    losses: f64,
    workers: f64,
    cost: f64,
};

const Region = extern struct {
    count: f64,
    active: f64,
    risk: f64,
    blockade: f64,
    weapons: f64,
    energy: f64,
    reserve: f64,
    colony: f64,
    freedom: f64,
    identity: f64,
    unrest: f64,
    medicine: f64,
    medics: f64,
    damage: f64,
    force: f64,
    engineers: f64,
    scientists: f64,
    skilled: f64,
    unemployed: f64,
    reference: f64,
    graduates: f64,
    tuition: f64,
    people: f64,
    due: f64,
    ai: f64,
    computing: f64,
    staff: f64,
    grade: f64,
    chips: f64,
    loan: f64,
    balance: f64,
    months: f64,
    missed: f64,
    borrower: f64,
    lender: f64,
    defaults: f64,
    repaid: f64,
    ready: f64,
    autonomy: f64,
    safety: f64,
    used_energy: f64,
    used_chips: f64,
    written_off: f64,

    crew: f64,
    made: f64,
    stock: f64,
    orbit_energy: f64,
    orbit_metal: f64,
    price: f64,
    power_price: f64,
    metal_price: f64,
    quality: f64,
    output_grade: f64,
    lots: f64,
    bill: f64,
    cost: f64,

    fn credit(r: *Region, shops: []Shop) void {
        var bank: ?usize = null;
        for (shops, 0..) |*s, i| {
            if (s.role == 1) bank = i;
            if (s.bad_debt > 0 and s.profit > 0) {
                s.bad_debt -= s.profit;
                if (s.bad_debt <= 0) s.bad_debt = -1;
            }
        }
        if (r.loan != 0) {
            const x = lookup(shops, r.borrower);
            const lender = lookup(shops, r.lender);
            if (x != null and lender != null and x.?.state != 3 and lender.?.state != 3) {
                const interest = r.balance * 0.0025;
                const due = interest + r.balance / @max(1, 36 - r.months);
                r.months += 1;
                const paid = if (x.?.arrears != 0) 0 else @min(due, @max(0, x.?.reserves) * 0.08);
                x.?.reserves -= paid;
                lender.?.reserves += paid;
                r.repaid += paid;
                r.balance += interest - paid;
                r.missed = if (paid < due * 0.5) r.missed + 1 else 0;
                if (r.balance < 1e-8) {
                    r.loan = 0;
                    return;
                }
                if (r.missed < 12 and r.months < 60) return;
            }
            r.defaults += r.balance;
            if (x) |s| s.bad_debt = @max(0, s.bad_debt) + r.balance;
            r.written_off = 1;
            r.loan = 0;
            return;
        }
        const lender = bank orelse return;
        const source = &shops[lender];
        if (source.profit <= 0 or source.arrears != 0 or source.subsidy != 0 or source.state != 1) return;
        for (shops, 0..) |*s, i| {
            if (i == lender or s.capacity == 0 or s.arrears != 0 or s.bad_debt > 0 or
                s.state != 2 or s.losses > 5 or s.reserves >= s.capacity * 0.3) continue;
            const amount = @min(s.capacity * 0.3, source.reserves * 0.03);
            if (amount <= 0) continue;
            source.reserves -= amount;
            s.reserves += amount;
            r.loan = 1;
            r.borrower = @floatFromInt(i);
            r.lender = @floatFromInt(lender);
            r.balance = amount;
            r.months = 0;
            r.missed = 0;
            break;
        }
    }

    fn places(r: *const Region) f64 {
        return r.force - r.engineers - r.scientists - r.skilled;
    }

    fn train(r: *Region, shops: []Shop, day: f64) void {
        if (r.people >= 0 and day >= r.due) {
            const count = @max(0, @min(r.people, r.places()));
            r.skilled += count;
            r.graduates += count;
            r.people = -1;
        }
        if (r.people >= 0 or r.unemployed == 0) return;
        var employer: ?*Shop = null;
        var teacher: ?*Shop = null;
        for (shops) |*s| {
            if (s.role == 2) employer = s;
            if (s.role == 3) teacher = s;
        }
        const x = employer orelse return;
        const t = teacher orelse return;
        if (t.workers == 0 or x.profit <= 0 or x.arrears != 0) return;
        const fee = @max(0.01, r.reference * 2);
        const count = @floor(@min(r.unemployed * 0.025, t.workers * 0.02, x.reserves * 0.003 / fee, r.places()));
        if (count <= 0) return;
        const cost = count * fee;
        x.reserves -= cost;
        t.reserves += cost;
        r.tuition += cost;
        r.people = count;
        r.due = day + 180;
    }

    fn review(r: *Region, shops: []Shop, day: f64) void {
        r.risk = @min(1, r.risk * 0.972 + (if (r.blockade != 0) @as(f64, 0.08) else 0));
        r.ready = if (r.weapons >= 3 and r.energy > r.reserve * 0.2) 1 else 0;
        r.autonomy = if (r.colony != 0 and r.freedom >= 50 and r.identity > 35) 1 else 0;
        if (r.autonomy != 0) r.unrest = @max(0, r.unrest - 0.15);
        r.safety = if (r.medicine >= 2 and r.medics != 0 and r.energy > 0) 1 else 0;
        if (r.safety != 0) r.damage = @max(0, r.damage - 0.0004);
        r.credit(shops);
        r.train(shops, day);
        const prior = r.ai;
        const capacity = @min(r.staff, r.engineers, r.force * 0.002);
        r.ai = 0;
        r.computing = 0;
        r.used_energy = -1;
        if (r.grade >= 0 and capacity > 0) {
            const units = @max(0, @min(capacity, r.chips * 100, @max(0, r.energy - r.reserve * 0.2) * 5));
            r.ai = ((r.grade - 1) / 1.5 * units) / @max(1, r.force * 0.002);
            r.computing = units;
            r.used_energy = units * 0.2;
            r.used_chips = units * 0.01;
            r.energy = @max(0, r.energy - r.used_energy);
            r.chips = @max(0, r.chips - r.used_chips);
        }
        if (prior > 0.5 and r.ai < 0.1) r.damage = std.math.clamp(r.damage + 0.002, 0, 1);
    }

    // Test only lots still held by the fab, after its debt service.
    fn trial(r: *Region, shops: []Shop) void {
        r.lots = 0;
        const stations = @floor(r.crew / 10) - 1;
        if (stations <= 0) return;
        for (shops) |*fab| {
            if (fab.role != 4 or fab.state != 1 or fab.arrears != 0) continue;
            const lots = @min(stations, r.made, r.stock, (r.orbit_energy - 2) / 0.1, (r.orbit_metal - 1) / 0.01);
            if (!(lots > 0)) return;
            const gain = 0.08 * lots;
            const bill = 0.5 * gain * r.price;
            const cost = lots * (0.1 * r.power_price + 0.01 * r.metal_price);
            if (!(bill > cost and bill <= fab.reserves * 0.1)) return;
            r.lots = lots;
            r.bill = bill;
            r.cost = cost;
            // Host accounting distributes the bill to rights holders in
            // order. Do not debit reserves twice.
            fab.profit -= bill;
            fab.cost += bill;
            r.orbit_energy -= lots * 0.1;
            r.orbit_metal -= lots * 0.01;
            r.quality += gain / r.stock;
            r.output_grade += gain / r.made;
            return;
        }
    }
};

fn lookup(shops: []Shop, index: f64) ?*Shop {
    if (index >= 0 and index < @as(f64, @floatFromInt(shops.len)) and index == @floor(index)) return &shops[@intFromFloat(index)];
    return null;
}

const width = @sizeOf(Region) / 8;
const stride = @sizeOf(Shop) / 8;

pub fn close(data: []f64) bool {
    if (data.len == 0) return false;
    var rest = data[1..];
    while (rest.len > 0) {
        if (rest.len < width) return false;
        const r: *Region = @ptrCast(rest.ptr);
        rest = rest[width..];
        if (!(r.count >= 0 and r.count <= @as(f64, @floatFromInt(rest.len / stride)) and r.count == @floor(r.count))) return false;
        const n: usize = @intFromFloat(r.count);
        const shops: []Shop = @ptrCast(rest[0 .. n * stride]);
        r.written_off = 0;
        if (r.active != 0) r.review(shops, data[0]);
        r.trial(shops);
        rest = rest[n * stride ..];
    }
    return true;
}

test "credit is repaid before authorizing trials and a closed borrower defaults" {
    var data: [1 + width + 2 * stride]f64 = @splat(0);
    const r: *Region = @ptrCast(&data[1]);
    const shops: []Shop = @ptrCast(data[1 + width ..]);
    r.count = 2;
    r.active = 1;
    r.crew = 30;
    r.stock = 10;
    r.made = 1;
    r.price = 25;
    r.orbit_energy = 10;
    r.orbit_metal = 2;
    r.loan = 1;
    r.balance = 300;
    r.borrower = 1;
    shops[1].role = 4;
    shops[1].state = 1;
    shops[1].reserves = 10;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(0, r.lots);
    try std.testing.expectEqual(0.8, r.repaid);
    shops[1].state = 3;
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(1, r.written_off);
    try std.testing.expectEqual(r.defaults, shops[1].bad_debt);
    try std.testing.expect(!close(data[0 .. data.len - 1]));
}
