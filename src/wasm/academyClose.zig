const std = @import("std");
const skills = @import("migrationSkills.zig");

const Supply = extern struct {
    stock: f64,
    price: f64,
    used: f64,
    inputs: f64,
    fn consume(s: *Supply, amount: f64) void {
        s.stock = @max(0, s.stock - amount);
        s.used += amount;
        s.inputs += amount;
    }
};
const Department = extern struct {
    workers: f64,
    trained: f64,
    jobs: f64,
    hiring: f64,
    payroll: f64,
    hours: f64,
    staff: f64,
    revenue: f64,
    rate: f64,
    state: f64,
    reason: f64,
    fn assigned(d: *Department) f64 {
        d.staff = @min(if (std.math.isNan(d.workers)) 0 else d.workers, d.trained, d.jobs);
        return d.staff;
    }
    fn post(d: *Department, total: f64, overhead: f64, use: f64, uptime: f64) void {
        d.revenue = d.payroll + if (total != 0) overhead * d.staff / total else 0;
        d.rate = if (d.hiring == 0) 0 else if (std.math.isNan(d.workers)) d.workers else @min(1, d.workers / d.jobs) * uptime;
        d.state = if (d.rate == 0 or std.math.isNan(d.rate)) 0 else if (d.rate < 0.99) 1 else 2;
        d.reason = if (d.hiring == 0) 0 else if (use == 0) 1 else if (uptime < 0.99) 2 else if (d.workers < d.jobs) 3 else 4;
    }
};
pub const Campus = extern struct {
    force: f64,
    skilled: f64,
    engineers: f64,
    scientists: f64,
    allowance: f64,
    training: f64,
    science_seats: f64,
    engineering_seats: f64,
    professional: f64,
    apprenticeship: f64,
    damage: f64,
    studies: f64,
    employed: f64,
    paid: f64,
    payroll: f64,
    unemployment: f64,
    vacancy: f64,
    labor_force: f64,
    power_supply: Supply,
    components: Supply,
    lab: Department,
    school: Department,
    spent: f64,
    uptime: f64,
    power: f64,
    education: f64,
    mentored: f64,
    jobs: f64,

    fn operate(a: *Campus) void {
        const staff = a.lab.assigned() + a.school.assigned();
        const wages = a.lab.payroll + a.school.payroll;
        const energy = staff * 0.018;
        const components = staff * 0.00012;
        const cost = energy * a.power_supply.price + components * a.components.price;
        const supply = if (staff != 0) @min(1, a.components.stock / components) else 0;
        const use = if (staff != 0) @max(0, @min(1 - a.damage, a.power_supply.stock / energy, (a.allowance - wages) / @max(1e-12, cost))) else 0;
        const kwh = energy * use;
        const parts = components * supply * use;
        a.power_supply.consume(kwh);
        a.components.consume(parts);
        a.spent = wages + kwh * a.power_supply.price + parts * a.components.price;
        a.uptime = use * (0.45 + 0.55 * supply);
        a.power = a.lab.staff * a.uptime * (a.lab.hours / 40);
        a.lab.post(staff, a.spent - wages, use, a.uptime);
        a.school.post(staff, a.spent - wages, use, a.uptime);
    }

    // Paid mentors teach only if the campus left electricity in the store.
    fn apprenticeships(a: *Campus) void {
        a.mentored = 0;
        if (a.power_supply.stock == 0 or a.employed == 0 or a.payroll == 0) return;
        a.mentored = 1;
        const active = @min(a.employed, a.paid) * (1 - a.damage);
        const gaps = @min(a.unemployment, a.vacancy);
        const intensity = ((1 + 4 * gaps) * active) / @max(1, a.labor_force);
        const mentors = @min(a.engineers, active);
        const technicians = @min(a.skilled + mentors, active);
        const credentials = a.professional + @min(mentors / 216, intensity * mentors * 0.0028);
        const trainees = a.apprenticeship + @min(technicians / 120, intensity * technicians * 0.0031);
        a.professional = @rem(credentials, 1);
        a.apprenticeship = @rem(trainees, 1);
        const advanced = @min(a.skilled, @floor(credentials), @max(0, @ceil(a.force * 0.16) - a.engineers));
        const entry = @min(a.force - a.skilled - a.engineers - a.scientists, @floor(trainees), @max(0, @ceil(a.force * 0.32) - a.skilled));
        a.engineers += advanced;
        a.skilled += entry - advanced;
    }

    fn train(a: *Campus, thresholds: []const f64, jobs: []f64) void {
        var bonus: f64 = 0;
        for (thresholds) |t| {
            if (a.studies >= t) bonus += 1;
        }
        const before = a.engineers;
        const teachers = a.school.staff * a.uptime;
        const retirement = 1.0 / 480.0;
        const capacity = a.training + teachers * 0.2 * (1 + bonus * 0.12);
        const seats = @floor(capacity);
        a.training = capacity - seats;
        const science_quota = a.science_seats + seats * 0.08;
        const engineering_quota = a.engineering_seats + seats * 0.27;
        const general = a.force - a.skilled - a.engineers - a.scientists;
        const science = @min(a.engineers, @max(0, @ceil(0.04 * a.force) - a.scientists), @floor(science_quota), seats);
        const engineering = @min(a.skilled, @max(0, @ceil(0.2 * a.force) - a.engineers), @floor(engineering_quota), seats - science);
        a.science_seats = @min(1, science_quota - science);
        a.engineering_seats = @min(1, engineering_quota - engineering);
        const skilled = @min(general, @max(0, @ceil(0.4 * a.force) - a.skilled), seats - science - engineering);
        // Teachers and researchers already paid this month cannot retire.
        a.scientists += science - @min(@max(0, a.scientists - a.school.staff - a.lab.staff), @floor(a.scientists * retirement));
        a.engineers += engineering - science - @floor(a.engineers * retirement);
        a.skilled += skilled - engineering - @floor(a.skilled * retirement);
        a.education = skills.education(a.skilled, a.engineers, a.scientists, a.force);
        if (a.engineers < before) skills.reconcileSpecialists(jobs, a.engineers);
    }
};
const width = @sizeOf(Campus) / 8;
pub fn count(v: f64, max: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(max)) and @floor(v) == v)) return null;
    return @intFromFloat(v);
}
pub fn settle(a: *Campus, thresholds: []const f64, jobs: []f64) void {
    a.operate();
    a.apprenticeships();
    a.train(thresholds, jobs);
}
pub fn close(data: []f64) bool {
    if (data.len == 0) return true;
    const n = count(data[0], data.len - 1) orelse return false;
    const thresholds = data[1..][0..n];
    var rest = data[1 + n ..];
    while (rest.len > 0) {
        if (rest.len < width) return false;
        const a: *Campus = @ptrCast(rest.ptr);
        const jobs = count(a.jobs, rest.len - width) orelse return false;
        settle(a, thresholds, rest[width..][0..jobs]);
        rest = rest[width + jobs ..];
    }
    return true;
}

test "a power shortage suppresses mentoring after staff and students use all electricity" {
    try std.testing.expectEqual(54, width);
    try std.testing.expect(close(&.{}));
    var data: [1 + width + 2]f64 = @splat(0);
    const a: *Campus = @ptrCast(&data[1]);
    a.force = 5000;
    a.engineers = 960;
    a.jobs = 2;
    a.employed = 1333;
    a.payroll = 100;
    a.lab.workers = 100;
    a.lab.jobs = 90;
    a.lab.trained = 80;
    a.lab.hiring = 1;
    a.allowance = 100;
    a.power_supply.stock = 0.72;
    a.power_supply.price = 1;
    data[1 + width ..].* = .{ 480, 480 };
    try std.testing.expect(close(&data));
    try std.testing.expectEqual(80, a.lab.staff);
    try std.testing.expectEqual(0.225, a.uptime);
    try std.testing.expectEqual(0, a.mentored);
    try std.testing.expectEqual(958, a.engineers);
    try std.testing.expectEqualSlices(f64, &.{ 479, 479 }, data[1 + width ..]);
    try std.testing.expect(!close(data[0 .. data.len - 1]));
}

test "paid mentors and funded courses compete for the same trainees" {
    var d: [5 + width]f64 = @splat(0);
    d[0..5].* = .{ 4, 3, 4, 11, 25 };
    const a: *Campus = @ptrCast(&d[5]);
    a.force = 20000;
    a.skilled = 1000;
    a.engineers = 500;
    a.scientists = 500;
    a.studies = 25;
    a.school.workers = 200;
    a.school.jobs = 200;
    a.school.hiring = 1;
    a.school.trained = 200;
    a.lab.workers = 300;
    a.lab.trained = 300;
    a.lab.jobs = 300;
    a.lab.hiring = 1;
    a.lab.hours = 20;
    a.allowance = 1000;
    a.power_supply.stock = 60;
    a.components.stock = 10;
    a.labor_force = 20000;
    a.employed = 20000;
    a.paid = 20000;
    a.payroll = 100;
    try std.testing.expect(close(&d));
    try std.testing.expectEqual(1, a.mentored);
    try std.testing.expectEqual(150, a.power);
    try std.testing.expectEqual(504, a.scientists);
    try std.testing.expectEqual(511, a.engineers);
    try std.testing.expectEqual(1026, a.skilled);
}
