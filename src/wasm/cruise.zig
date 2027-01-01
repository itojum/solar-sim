// Freight tug flight model. As in orbit/lowThrust.ts the 12-panel estimate
// selects a single candidate. Only RK4 may certify a rendezvous.
const std = @import("std");
const solar_exclusion_au = @import("transfer.zig").solar_exclusion_au;
const nav = @import("navigation.zig");
const Vec = [3]f64;
const mu = 0.01720209895;
const speed = 149597870.7 / 86400.0;
const Drive = nav.Drive;
fn norm(p: Vec) f64 {
    return @sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
}
fn plus(a: Vec, b: Vec, t: f64) Vec {
    var v: Vec = undefined;
    for (&v, a, b) |*x, u, w| x.* = u + t * w;
    return v;
}
fn power(r: f64) f64 {
    return r * @sqrt(r);
}
fn limit(d: Drive, r: f64) f64 {
    const watts = if (d.solar != 0) d.power / @max(1, r * r) else d.power;
    return @min(d.thrust, 2 * d.efficiency * @min(watts, d.heat / (1 - d.efficiency)) / d.exhaust);
}
const Polar = struct {
    r: f64,
    theta: f64,
    dr: f64,
    omega: f64,
    fn init(e: nav.Endpoint) Polar {
        const p = e.p;
        const v = e.v;
        const r = @sqrt(p[0] * p[0] + p[1] * p[1]);
        return .{ .r = r, .theta = std.math.atan2(p[1], p[0]), .dr = (p[0] * v[0] + p[1] * v[1]) / r, .omega = (p[0] * v[1] - p[1] * v[0]) / (r * r) };
    }
};
const Spline = struct {
    a: f64,
    u: f64,
    k: f64,
    j: f64,
    fn init(a: f64, b: f64, u: f64, v: f64, d: f64) Spline {
        return .{ .a = a, .u = u, .k = (3 * (b - a) / d - 2 * u - v) / d, .j = (u + v - 2 * (b - a) / d) / (d * d) };
    }
    fn eval(s: Spline, t: f64) Vec {
        return .{ s.a + t * (s.u + t * (s.k + t * s.j)), s.u + t * (2 * s.k + 3 * s.j * t), 2 * s.k + 6 * s.j * t };
    }
};
const Guide = struct {
    r: Spline,
    angle: Spline,
    z: Spline,
    fn init(x: nav.Endpoint, y: nav.Endpoint, days: f64) Guide {
        const a = Polar.init(x);
        const b = Polar.init(y);
        const tau = 2 * std.math.pi;
        const turns = @floor(((a.omega + b.omega) * days / 2 + a.theta - b.theta) / tau + 0.5);
        return .{ .r = .init(a.r, b.r, a.dr, b.dr, days), .angle = .init(a.theta, b.theta + turns * tau, a.omega, b.omega, days), .z = .init(x.p[2], y.p[2], x.v[2], y.v[2], days) };
    }
    fn steer(self: Guide, t: f64) Vec {
        const r, const dr, const ddr = self.r.eval(t);
        const theta, const o, const accel = self.angle.eval(t);
        const z, _, const ddz = self.z.eval(t);
        const c = @cos(theta);
        const s = @sin(theta);
        const g = -mu * mu / power(r * r + z * z);
        const radial = ddr - r * (o * o + g);
        const tang = 2 * dr * o + r * accel;
        return .{ radial * c - tang * s, radial * s + tang * c, ddz - z * g };
    }
};
fn screen(g: Guide, x: Vec, y: Vec, d: Drive, days: f64) ?f64 {
    var dv: f64 = 0;
    for (0..13) |i| {
        const a = norm(g.steer(days * @as(f64, @floatFromInt(i)) / 12)) * speed;
        const r = if (i == 0) norm(x) else if (i == 12) norm(y) else 1;
        if (a / 0.0864 * @exp(-dv / d.exhaust) > 1.15 * limit(d, r)) return null;
        dv += a * days / 12 * @as(f64, if (i == 0 or i == 12) 0.5 else 1);
        if (dv > d.exhaust * 1.1) return null;
    }
    return dv;
}
// The live ABI returns only the chosen leg. Each knot has time, position
// and velocity, with at most 64 intervals and an explicit arrival sample.
const Trace = struct {
    out: []f64,
    count: usize = 0,
    peak: f64 = 0,
    fn append(self: *Trace, t: f64, p: Vec, v: Vec) void {
        self.out[7 + 7 * self.count ..][0..7].* = .{ t, p[0], p[1], p[2], v[0], v[1], v[2] };
        self.count += 1;
    }
};
pub const trace_size = 7 + 65 * 7;
const Stage = struct { a: Vec, loss: f64 };
fn evaluate(p: Vec, cmd: Vec, m: f64, d: Drive, closest: *f64, trace: ?*Trace) ?Stage {
    const a = norm(cmd) * speed;
    const r = norm(p);
    closest.* = @min(closest.*, r);
    if (!(r > solar_exclusion_au and m * a / 86.4 <= limit(d, r) and m > 350)) return null;
    if (trace) |tr| tr.peak = @max(tr.peak, m * a / 86.4 * d.exhaust / (2 * d.efficiency));
    return .{ .a = plus(cmd, p, -mu * mu / (r * r * r)), .loss = m * a / d.exhaust };
}
fn step(x: Vec, a: Vec, b: Vec, c: Vec, d: Vec, h: f64) Vec {
    var y: Vec = undefined;
    for (&y, 0..) |*v, i| v.* = x[i] + h / 6 * (a[i] + d[i] + 2 * (b[i] + c[i]));
    return y;
}
fn integrate(x: nav.Endpoint, y: nav.Endpoint, days: f64, precision: f64, d: Drive, trace: ?*Trace) ?f64 {
    const guide = Guide.init(x, y, days);
    const steps = @ceil(days / precision);
    if (!(steps >= 1 and steps <= 2048)) return null;
    if (trace != null and (norm(guide.steer(0)) * speed / 0.0864 > limit(d, norm(x.p)) or norm(guide.steer(days)) * speed / 0.0864 > 2.86 * limit(d, norm(y.p)))) return null;
    const stride: usize = @intFromFloat(@ceil(steps / 64));
    const h = days / steps;
    var p = x.p;
    var v = x.v;
    var m: f64 = 1000;
    var closest = norm(p);
    for (0..@as(usize, @intFromFloat(steps))) |i| {
        const t = h * @as(f64, @floatFromInt(i));
        if (trace) |tr| {
            if (i % stride == 0) tr.append(t, p, v);
        }
        const mid = guide.steer(t + h / 2);
        const a = evaluate(p, guide.steer(t), m, d, &closest, trace) orelse return null;
        const vb = plus(v, a.a, h / 2);
        const b = evaluate(plus(p, v, h / 2), mid, m - a.loss * h / 2, d, &closest, trace) orelse return null;
        const vc = plus(v, b.a, h / 2);
        const c = evaluate(plus(p, vb, h / 2), mid, m - b.loss * h / 2, d, &closest, trace) orelse return null;
        const vd = plus(v, c.a, h);
        const e = evaluate(plus(p, vc, h), guide.steer(t + h), m - c.loss * h, d, &closest, trace) orelse return null;
        if (closest <= solar_exclusion_au + h * @max(norm(v), norm(vd)) / 2) return null;
        p = step(p, v, vb, vc, vd, h);
        v = step(v, a.a, b.a, c.a, e.a, h);
        m -= h * (a.loss + 2 * b.loss + 2 * c.loss + e.loss) / 6;
    }
    if (m < 400 or norm(plus(p, y.p, -1)) > 2e-6 or norm(plus(v, y.v, -1)) * speed > 0.001) return null;
    if (trace) |tr| {
        tr.append(days, p, v);
        tr.out[3..7].* = .{ @floatFromInt(tr.count), closest, tr.peak, 1 - m / 1000 };
    }
    return d.exhaust * @log(1000 / m);
}
fn cost(d: Drive, launch: f64, dv: f64, wait: f64) f64 {
    const fuel = -std.math.expm1(-dv / d.exhaust);
    return (fuel + launch) / (1 - fuel - d.mass / 1000) + 0.00085 * wait + 0.06;
}
fn choose(from: usize, to: usize, day: f64, base: f64, d: Drive, max: f64, lift: f64, level: f64, fast: nav.Route, trace: ?*Trace) nav.Route {
    if (nav.planet(from) == nav.planet(to)) return fast;
    const launch = std.math.expm1(lift / base);
    const budget = if (fast[0] < 0) std.math.inf(f64) else std.math.expm1((lift + fast[2] * (1 - 0.035 * (level - 1))) / base) + 0.00085 * (fast[1] - day);
    const a = nav.radius(from);
    const b = nav.radius(to);
    const transfer = std.math.pi * power((a + b) / 2) / mu;
    const precision = @min(30, power(@min(a, b)) * 1.5);
    if (transfer > 2048 * precision or budget < launch + 0.00085 * transfer + 0.06) return fast;
    const start = @ceil((day - 0.5) / 90) * 90 + 0.5;
    var best = budget;
    var depart: f64 = 0;
    var duration: f64 = 0;
    for ([_]f64{ start, start + 90, start + 180 }) |date| {
        const x = nav.endpoint(from, date);
        for ([_]f64{ 1, 1.55, 2.1 }) |factor| {
            const days = @round(transfer * factor);
            if (days > 2048 * precision) continue;
            const y = nav.endpoint(to, date + days);
            const dv = screen(.init(x, y, days), x.p, y.p, d, days) orelse continue;
            if (dv > max * 1.03) continue;
            const price = cost(d, launch, dv, date + days - day);
            if (price < best) {
                best = price;
                depart = date;
                duration = days;
            }
        }
    }
    if (duration == 0) return fast;
    const dv = integrate(nav.endpoint(from, depart), nav.endpoint(to, depart + duration), duration, precision, d, trace) orelse return fast;
    if (dv > max or cost(d, launch, dv, depart + duration - day) >= budget) {
        if (trace) |tr| tr.out[3] = 0;
        return fast;
    }
    return .{ depart, depart + duration, dv };
}
pub fn freight(x: []const f64, out: []f64) ?usize {
    if (x.len != 10 or out.len < 3) return null;
    for (x[0..2]) |id| if (!(id >= 0 and id < nav.system.count and @floor(id) == id)) return null;
    for (x[3..5]) |id| if (!(id >= 1 and id <= 5 and @floor(id) == id)) return null;
    if (!(x[2] >= 0 and x[2] < 1e9 and x[4] >= 2)) return null;
    const from: usize = @intFromFloat(x[0]);
    const to: usize = @intFromFloat(x[1]);
    var fast = if (from == to) nav.Route{ x[2], x[2] + 1, 0.8 } else nav.search(from, to, x[2], x[8]);
    if (fast[0] < 0 and x[9] > 0) fast = nav.search(from, to, x[2], x[9]);
    out[0..3].* = choose(from, to, x[2], nav.system.boost[@as(usize, @intFromFloat(x[3])) - 1], nav.system.drives[@as(usize, @intFromFloat(x[4])) - 2], x[5], x[6], x[7], fast, null);
    return 3;
}

// The ballistic quote is already available to the live caller. Reuse it
// instead of searching again with the same two propulsion limits.
pub fn live(x: []const f64, out: []f64) usize {
    if ((x.len != 11 and x.len != 5) or out.len < trace_size) return 0;
    for (x) |v| if (!std.math.isFinite(v)) return 0;
    for (x[0..2]) |id| if (!(id >= 0 and id < nav.system.count and @floor(id) == id)) return 0;
    if (!(x[2] >= 0 and x[2] < 1e9 and x[4] >= 2 and x[4] <= 5 and @floor(x[4]) == x[4])) return 0;
    const from: usize = @intFromFloat(x[0]);
    const to: usize = @intFromFloat(x[1]);
    const drive = nav.system.drives[@as(usize, @intFromFloat(x[4])) - 2];
    var trace = Trace{ .out = out };
    out[3] = 0;
    if (x.len == 5) {
        if (x[3] <= 0 or x[3] > 61440 or nav.planet(from) == nav.planet(to)) return trace_size;
        const precision = @min(30, power(@min(nav.radius(from), nav.radius(to))) * 1.5);
        const dv = integrate(nav.endpoint(from, x[2]), nav.endpoint(to, x[2] + x[3]), x[3], precision, drive, &trace) orelse return trace_size;
        out[0..3].* = .{ x[2], x[2] + x[3], dv };
    } else {
        if (!(x[3] >= 1 and x[3] <= 5 and @floor(x[3]) == x[3])) return 0;
        out[0..3].* = choose(from, to, x[2], nav.system.boost[@as(usize, @intFromFloat(x[3])) - 1], drive, x[5], x[6], x[7], x[8..11].*, &trace);
    }
    return trace_size;
}

test "coasting stages still respect the thermal exclusion zone" {
    const d = Drive{ .thrust = 1, .exhaust = 40, .mass = 100, .power = 100, .heat = 100, .efficiency = 0.5, .solar = 0 };
    const coast = Vec{ 0, 0, 0 };
    var closest: f64 = 1;
    try std.testing.expect(evaluate(.{ 0.3, 0, 0 }, coast, 1000, d, &closest, null) == null);
    try std.testing.expect(evaluate(.{ 0.307, 0, 0 }, coast, 1000, d, &closest, null) != null);
}
