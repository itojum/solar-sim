// J2000 ecliptic reference frame. Body definitions use degrees and AU.
// Flight times use days and delta-v uses km/s, including the final burn.
const std = @import("std");
const transfer = @import("transfer.zig");
const Vec = [3]f64;
const mu = 0.01720209895;
const pi = std.math.pi;
const rad = pi / 180.0;
const Body = extern struct { parent: f64, period: f64, epoch: [6]f64, rate: [6]f64, extra: [4]f64 };
pub const Drive = extern struct { thrust: f64, exhaust: f64, mass: f64, power: f64, heat: f64, efficiency: f64, solar: f64 };
const System = extern struct { count: f64, epoch: f64, boost: [5]f64, drives: [4]Drive, bodies: [128]Body };
pub var system: System = undefined;
export fn navigationTable() *System {
    return &system;
}
export fn navigationLimit() usize {
    return @sizeOf(System) / 8;
}

pub fn planet(id: usize) usize {
    const parent = system.bodies[id].parent;
    return if (parent < 0) id else @intFromFloat(parent);
}
pub fn radius(id: usize) f64 {
    return system.bodies[planet(id)].epoch[0];
}
fn cubeRootPower(n: f64) f64 {
    return n * @sqrt(n);
}
fn period(r: f64) f64 {
    return 2 * pi * cubeRootPower(r) / mu;
}
fn position(id: usize, day: f64) Vec {
    const b = &system.bodies[id];
    var el = b.epoch;
    if (b.parent < 0) {
        const t = day / 36525;
        for (&el, b.rate) |*v, slope| v.* += slope * t;
        el[1] = std.math.clamp(el[1], 0, 0.99);
        el[3] -= el[4];
        const phase = t * b.extra[3] * rad;
        el[3] += b.extra[0] * t * t + b.extra[1] * @cos(phase) + b.extra[2] * @sin(phase);
    } else if (b.period < 0) {
        el[3] += 13.064993 * day;
        el[4] += 0.111404 * day;
        el[5] -= 0.05295377 * day;
    } else el[3] += 360 * (day - system.epoch) / b.period;
    const m = @rem(el[3], 360) * rad;
    const e = el[1];
    var u = m + e * @sin(m);
    for (0..12) |_| {
        const delta = (u - e * @sin(u) - m) / (1 - e * @cos(u));
        u -= delta;
        if (@abs(delta) < 1e-13) break;
    }
    const x = el[0] * (@cos(u) - e);
    const y = el[0] * @sqrt(1 - e * e) * @sin(u);
    const inc = el[2] * rad;
    const node = el[5] * rad;
    const arg = (el[4] - el[5]) * rad;
    const p = @cos(arg) * x - @sin(arg) * y;
    const q = @sin(arg) * x + @cos(arg) * y;
    var point = Vec{ @cos(node) * p - @sin(node) * q * @cos(inc), @sin(node) * p + @cos(node) * q * @cos(inc), q * @sin(inc) };
    if (b.parent >= 0) for (&point, position(planet(id), day)) |*v, offset| {
        v.* += offset;
    };
    return point;
}
pub const Endpoint = struct { day: f64, id: usize, p: Vec, v: Vec };
// Direct-mapped caches contain only pure functions of the initial catalogue.
var points: [8192]Endpoint = undefined;
var used: [points.len]bool = @splat(false);
pub fn endpoint(id: usize, day: f64) Endpoint {
    const key = (@as(usize, @intFromFloat(@mod(day, 8192))) + id * 139) % points.len;
    const a = &points[key];
    if (used[key] and a.id == id and a.day == day) return a.*;
    var v: Vec = undefined;
    for (&v, position(id, day - 0.001), position(id, day + 0.001)) |*x, l, r| x.* = (r - l) / 0.002;
    a.* = .{ .day = day, .id = id, .p = position(id, day), .v = v };
    used[key] = true;
    return a.*;
}
const Arc = struct { from: usize, to: usize, depart: f64, days: f64, cost: ?f64 };
var arcs: [32768]Arc = undefined;
var known: [arcs.len]bool = @splat(false);
fn cost(from: usize, to: usize, depart: f64, days: f64, local: bool) ?f64 {
    const slot = (from * 137 + to * 7937 + @as(usize, @intFromFloat(@mod(depart, 32768))) * 41 + @as(usize, @intFromFloat(days))) % arcs.len;
    const a = &arcs[slot];
    if (known[slot] and a.from == from and a.to == to and a.depart == depart and a.days == days) return a.cost;
    const start = endpoint(from, depart);
    const end = endpoint(to, depart + days);
    const dv = transfer.cost(.{ .depart = depart, .days = days, .local = if (local) 1 else 0, .r1 = start.p, .r2 = end.p, .origin = start.v, .destination = end.v });
    a.* = .{ .from = from, .to = to, .depart = depart, .days = days, .cost = dv };
    known[slot] = true;
    return dv;
}
export fn configureNavigation(length: usize) bool {
    if (!(system.count > 0 and system.count <= 128 and @floor(system.count) == system.count)) return false;
    const n: usize = @intFromFloat(system.count);
    if (length != @offsetOf(System, "bodies") / 8 + n * 18) return false;
    for (@as([*]const f64, @ptrCast(&system))[0..length]) |x| if (!std.math.isFinite(x)) return false;
    for (system.bodies[0..n], 0..) |b, i| {
        if (b.epoch[0] <= 0 or b.epoch[1] < 0 or b.epoch[1] >= 1) return false;
        if (b.parent < 0) continue;
        if (!(@floor(b.parent) == b.parent and b.parent < @as(f64, @floatFromInt(i))) or b.period == 0 or system.bodies[@intFromFloat(b.parent)].parent >= 0) return false;
    }
    @memset(&plans, null);
    @memset(&used, false);
    @memset(&known, false);
    return true;
}
fn next(day: f64, step: f64) f64 {
    return day + step - @rem(@floor(day), step);
}
const short = [_]f64{ 0, 1, 2, 3, 4, 5, 7, 9, 13, 19, 29, 41, 59 };
const long = [_]f64{ 1, 3, 5, 7, 11, 16, 22, 28, 33, 39, 46, 55 };
pub const Route = [3]f64;
pub fn search(from: usize, to: usize, day: f64, limit: f64) Route {
    const slot = (from * 131 + to * 103 + @as(usize, @intFromFloat(@mod(day, 2048))) * 7) % plans.len;
    if (plans[slot]) |p| {
        if (p.from == from and p.to == to and p.day == day and p.limit == limit) return p.route;
    }
    const route = solve(from, to, day, limit);
    plans[slot] = .{ .from = from, .to = to, .day = day, .limit = limit, .route = route };
    return route;
}
const Plan = struct { from: usize, to: usize, day: f64, limit: f64, route: Route };
var plans: [2048]?Plan = @splat(null);
fn solve(from: usize, to: usize, day: f64, limit: f64) Route {
    var best = Route{ -1, -1, -1 };
    if (from == to or !(limit > 0)) return best;
    const local = planet(from) == planet(to);
    const a = radius(from);
    const b = radius(to);
    const transfer_days = pi * cubeRootPower((a + b) / 2) / mu;
    const window = if (local) 1 else @ceil(1 / @abs(1 / period(a) - 1 / period(b)) / 50);
    if (!std.math.isFinite(window)) return best;
    const step = if (local) 1 else 2 * window;
    const end = next(day, window) + 58 * window;
    var depart = day;
    const rows: []const f64 = if (local) &short else &long;
    for (0..61) |_| {
        if (depart > end) break;
        for (rows) |row| {
            var days = if (local) row + 1 else @round(transfer_days * (row + 1) / 40);
            if (best[1] >= 0 and depart + days > best[1]) break;
            const dv = cost(from, to, depart, days, local) orelse retry: {
                days += 1;
                break :retry cost(from, to, depart, days, local) orelse continue;
            };
            if (dv > limit) continue;
            const arrive = depart + days;
            if (best[1] < 0 or arrive < best[1] or (arrive == best[1] and dv < best[2])) best = .{ depart, arrive, dv };
            break;
        }
        depart = next(depart, step);
    }
    return best;
}
pub fn plan(x: []const f64, out: []f64) ?usize {
    if (x.len != 4 or out.len < 3) return null;
    for (x[0..2]) |id| if (!(id >= 0 and id < system.count and @floor(id) == id)) return null;
    if (!(x[2] >= 0 and x[2] < 1e9)) return null;
    out[0..3].* = search(@intFromFloat(x[0]), @intFromFloat(x[1]), x[2], x[3]);
    return 3;
}
