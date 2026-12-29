const std = @import("std");
const labor = @import("labor.zig");

const Calendar = extern struct {
    day: f64,
    start: f64,
    cycle: f64,

    fn review(c: Calendar, b: Site) bool {
        const month = @floor((c.day - c.start) / 30);
        if (c.cycle == 1 or @rem(month + b.id, c.cycle) == 0) return true;
        if (c.day - b.founded < 360 or b.blockade != 0 or b.damage >= 0.25 or (b.colony != 0 and b.stable == 0)) return true;
        const food = if (b.unmanned != 0) 1 else @min(1, (b.food + b.meals) / @max(1, b.food_reserve));
        const cover = @min(b.water / @max(1, b.water_reserve), b.energy / @max(1, b.energy_reserve), food);
        return cover < 0.22 or b.oxygen < 0.95;
    }
};
const Site = extern struct {
    id: f64,
    founded: f64,
    blockade: f64,
    damage: f64,
    colony: f64,
    stable: f64,
    unmanned: f64,
    water: f64,
    water_reserve: f64,
    energy: f64,
    energy_reserve: f64,
    food: f64,
    meals: f64,
    food_reserve: f64,
    oxygen: f64,
    occupations: f64,
    places: f64,
    served: f64,
    remote: f64,
    imported: f64,
    quality: f64,
    force: f64,
    opening: f64,
    shops: f64,
    review: f64,
    graduates: f64,
    changed: f64,
    // The next nine columns are the header for labor.retrain.
    unemployed: f64,
    seats: f64,
    carry: f64,
    skilled: f64,
    workforce: f64,
    engineers: f64,
    scientists: f64,
    need: f64,
    technical: f64,
};
const Shop = extern struct {
    openings: f64,
    workers: f64,
    trained: f64,
    share: f64,
    entry: f64,
    automation: f64,
    efficiency: f64,
    manual: f64,
    service: f64,
    dynamic: f64,
    medicine: f64,
    delinquent: f64,
    lots: f64,

    fn requirements(x: Shop, b: Site) [6]f64 {
        var share = x.share;
        if (x.dynamic != 0 and b.opening == 0) {
            const scale = x.workers / @max(1, b.force);
            share += @min(0.15, 0.015 * @max(0, x.automation - 2) + 0.15 * @max(0, scale - 0.1));
        }
        share += 0.025 * (x.medicine - 1);
        const level = if (x.manual != 0) 1 else x.automation;
        const operators = if (x.service != 0 or x.entry == 0) 0 else @min(0.45, x.entry + 0.035 * @max(0, level - 1));
        const grade = if (x.service != 0 or x.manual != 0) 1 else x.efficiency;
        return .{ x.openings, x.workers, x.trained, share, operators, grade };
    }
};
const Lot = extern struct { weight: f64, stopped: f64, delinquent: f64 };

fn take(comptime T: type, rows: *[]f64, count: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(count >= 0 and @floor(count) == count and count <= @as(f64, @floatFromInt(rows.len / width)))) return null;
    const n = @as(usize, @intFromFloat(count)) * width;
    const result: []T = @ptrCast(rows.*[0..n]);
    rows.* = rows.*[n..];
    return result;
}

// Household orders are already posted. Training changes the mix of workers
// available at that site, never the size of the shared labour force.
pub fn train(data: []f64) bool {
    var rows = data;
    const c = (take(Calendar, &rows, 1) orelse return false)[0];
    if (!(c.cycle > 0)) return false;
    const due = @rem(c.day - c.start, 90) == 0;
    while (rows.len > 0) {
        const header = rows;
        const b = &(take(Site, &rows, 1) orelse return false)[0];
        b.review = @floatFromInt(@intFromBool(c.review(b.*)));
        b.graduates = 0;
        b.changed = 0;
        if (b.occupations != 0 and b.served != 0 and b.unemployed != 0) {
            const courses = (b.served - b.remote) * b.quality + b.imported;
            b.places += @min(b.unemployed * 0.025, courses * 0.00055);
        }
        b.seats = b.places;
        if (due) b.places = 0;
        b.need = 0;
        b.technical = 0;
        if (!(b.shops >= 0 and b.shops == @floor(b.shops) and b.shops <= @as(f64, @floatFromInt(rows.len / (@sizeOf(Shop) / 8))))) return false;
        // Reuse the consumed shop rows for the original six-column kernel.
        // A shared employer is blocked only if the weighted delay reaches 3.
        const kernel = header[@offsetOf(Site, "unemployed") / 8 ..];
        var end: usize = 9;
        for (0..@as(usize, @intFromFloat(b.shops))) |_| {
            const x = (take(Shop, &rows, 1) orelse return false)[0];
            const lots = take(Lot, &rows, x.lots) orelse return false;
            if (!due or b.occupations == 0 or b.unemployed == 0 or !(b.seats > 0)) continue;
            var delay = x.delinquent;
            if (lots.len >= 2) {
                var blocked: f64 = 0;
                for (lots) |l| blocked += l.weight * (if (l.stopped != 0) 3 else @min(3, l.delinquent));
                delay = blocked / 10;
            }
            if (delay >= 3) continue;
            kernel[end..][0..6].* = x.requirements(b.*);
            end += 6;
        }
        if (end == 9) continue;
        var out: [6]f64 = undefined;
        if (labor.retrain(kernel[0..end], &out) != 6) return false;
        if (out[0] == 0 and out[1] == 0) continue;
        b.changed = 1;
        b.carry = out[2];
        b.skilled = out[3];
        b.engineers = out[4];
        b.graduates = out[5];
    }
    return true;
}

test "a shortage overrides rotation, including preserved meals and the unmanned exception" {
    var rows: [3 + 36 * 3]f64 = @splat(0);
    rows[0..3].* = .{ 390, 0, 3 };
    const sites: []Site = @ptrCast(rows[3..]);
    for (sites) |*b| {
        b.water = 1;
        b.energy = 1;
        b.food_reserve = 100;
        b.oxygen = 0.95;
    }
    sites[0].meals = 22;
    sites[1].meals = 21;
    sites[2].unmanned = 1;
    try std.testing.expect(train(&rows));
    try std.testing.expectEqual(@as(f64, 0), sites[0].review);
    try std.testing.expectEqual(@as(f64, 1), sites[1].review);
    try std.testing.expectEqual(@as(f64, 0), sites[2].review);
    rows[0] = 450;
    try std.testing.expect(train(&rows));
    for (sites) |b| try std.testing.expectEqual(@as(f64, 1), b.review);
}

test "quarterly credits cover technical posts but exclude fully delinquent operators" {
    const expect = std.testing.expect;
    var rows: [3 + 36 + 2 * 13 + 6]f64 = @splat(0);
    rows[0..3].* = .{ 90, 0, 1 };
    const b: *Site = @ptrCast(&rows[3]);
    b.occupations = 1;
    b.served = 10000;
    b.remote = 10000;
    b.imported = 5000;
    b.places = 0.5;
    b.carry = 0.25;
    b.unemployed = 200;
    b.workforce = 300;
    b.skilled = 30;
    b.engineers = 2;
    b.shops = 2;
    const blocked: *Shop = @ptrCast(&rows[39]);
    blocked.share = 1;
    blocked.openings = 10;
    blocked.lots = 2;
    blocked.medicine = 1;
    rows[52..58].* = .{ 4, 1, 0, 6, 0, 4 };
    const shop: *Shop = @ptrCast(&rows[58]);
    shop.openings = 10;
    shop.entry = 0.07;
    shop.automation = 5;
    shop.efficiency = 4;
    shop.medicine = 1;
    try expect(train(&rows));
    try expect(b.places == 0 and b.carry == 0.5);
    try expect(b.graduates == 3 and b.skilled == 33 and b.engineers == 2);
    try expect(!train(rows[0 .. rows.len - 1]));
}
