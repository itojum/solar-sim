// Zero-revolution solar transfer in AU and days. Use bracketed interpolation
// with bisection fallback for short local and long heliocentric transfers.
const std = @import("std");
const Vec = [3]f64;
// Shared by ballistic and low-thrust transfers. See orbit/lowThrust.ts.
pub const solar_exclusion_au: f64 = 0.3;
const mu = 0.01720209895;
const speed = 149597870.7 / 86400.0;
fn dot(a: Vec, b: Vec) f64 {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
fn diff(a: Vec, b: Vec) Vec {
    return .{ a[0] - b[0], a[1] - b[1], a[2] - b[2] };
}
fn sq(x: f64) f64 {
    return x * x;
}
fn mix(a: Vec, b: Vec, u: f64, v: f64) Vec {
    var res: Vec = undefined;
    for (&res, a, b) |*p, x, y| p.* = x * u + y * v;
    return res;
}
const Equation = struct {
    sum: f64,
    scale: f64,
    local: bool,
    y0: f64,
    goal: f64,
    fn evaluate(self: Equation, z: f64) struct { error_days: f64, y: f64 } {
        const k = @sqrt(@abs(z));
        const small = @abs(z) < 1e-3;
        const c = if (small) 0.5 - z * (1.0 / 24.0 - z * (1.0 / 720.0 - z / 40320)) else if (z > 0) 2 * sq(@sin(k / 2)) / z else (1 - std.math.cosh(k)) / z;
        const s = if (small) 1.0 / 6.0 - z * (1.0 / 120.0 - z * (1.0 / 5040.0 - z / 362880)) else if (z > 0) (1 - @sin(k) / k) / z else (1 - std.math.sinh(k) / k) / z;
        const y = if (self.local) self.y0 + 2 * @sqrt(2.0) * self.scale * (if (z > 0) sq(@sin(k / 4)) else -sq(std.math.sinh(k / 4))) else self.sum + self.scale * (z * s - 1) / @sqrt(c);
        const t = if (y <= 0) 0 else @sqrt(y) * (y * s / (c * @sqrt(c)) + self.scale);
        return .{ .error_days = t - self.goal, .y = y };
    }
};
pub const Path = extern struct { depart: f64, days: f64, local: f64, r1: Vec, r2: Vec, origin: Vec, destination: Vec };
pub fn cost(p: Path) ?f64 {
    return solve(p, null);
}
pub fn solve(p: Path, launch: ?*Vec) ?f64 {
    const a = @sqrt(dot(p.r1, p.r1));
    const b = @sqrt(dot(p.r2, p.r2));
    const local = p.local != 0;
    if (!(p.days > 0 and a > solar_exclusion_au and b > solar_exclusion_au)) return null;
    const cos = dot(p.r1, p.r2) / (a * b);
    if (cos < -1 + 1e-10 or (!local and cos > 1 - 1e-10)) return null;
    const long = !local and p.r1[0] * p.r2[1] < p.r1[1] * p.r2[0];
    const scale = @sqrt(a * b * (1 + cos)) * (if (long) @as(f64, -1) else 1);
    const chord = diff(p.r2, p.r1);
    const eq = Equation{ .sum = a + b, .scale = scale, .local = local, .y0 = if (local) dot(chord, chord) / (a + b + scale * @sqrt(2.0)) else 0, .goal = mu * p.days };
    var low: f64 = if (local) -8 * eq.y0 / (@sqrt(2.0) * scale) else -4;
    const pi2 = std.math.pi * std.math.pi;
    var high: f64 = if (local) @min(4 * pi2, @sqrt(2.0) * pi2 * sq(eq.goal / scale) / scale) else 4 * pi2;
    while (eq.evaluate(low).error_days > 0) {
        high = low;
        low *= 4;
        if (low < -16384 or low == 0) return null;
    }
    var below = eq.evaluate(low).error_days;
    var above = std.math.nan(f64);
    var fraction: f64 = 0.5;
    for (0..96) |_| {
        const z = high + fraction * (low - high);
        const sample = eq.evaluate(z);
        if (@abs(sample.error_days) < 1e-13 * eq.goal) {
            const y = sample.y;
            const inv = mu / (scale * @sqrt(y));
            const v1 = mix(p.r1, p.r2, (y / a - 1) * inv, inv);
            const v2 = mix(p.r1, p.r2, -inv, (1 - y / b) * inv);
            const inbound = dot(p.r1, v1) < 0;
            const outbound = dot(p.r2, v2) > 0;
            if (if (long) inbound or outbound else inbound and outbound) {
                const r = p.r1;
                const h = Vec{ r[1] * v1[2] - r[2] * v1[1], r[2] * v1[0] - r[0] * v1[2], r[0] * v1[1] - r[1] * v1[0] };
                if (dot(h, h) <= 2 * mu * mu * solar_exclusion_au + (dot(v1, v1) - 2 * mu * mu / a) * sq(solar_exclusion_au)) return null;
            }
            const u = diff(v1, p.origin);
            const v = diff(v2, p.destination);
            if (launch) |vout| vout.* = v1;
            return @sqrt(dot(u, u)) * speed + @sqrt(dot(v, v)) * speed;
        }
        const e = sample.error_days;
        if (!std.math.isFinite(e)) {
            high = z;
            above = std.math.nan(f64);
            fraction = 0.5;
            continue;
        }
        if (!std.math.isFinite(above)) {
            if (e < 0) {
                low = z;
                below = e;
            } else {
                high = z;
                above = e;
            }
            continue;
        }
        // Chandrupatla step. High is the most recent endpoint, not
        // necessarily the larger one. Keep the opposite sign in low.
        var old = high;
        var prior = above;
        if ((e > 0) != (above > 0)) {
            old = low;
            prior = below;
            low = high;
            below = above;
        }
        high = z;
        above = e;
        const x = (high - low) / (old - low);
        const ratio = (above - below) / (prior - below);
        fraction = 0.5;
        if (sq(ratio) < x and sq(1 - ratio) < 1 - x) {
            const next = above / (below - above) * (prior / (below - prior)) + (old - high) / (low - high) * (above / (prior - above)) * (below / (prior - below));
            if (next > 0 and next < 1) fraction = next;
        }
    }
    return null;
}

test "circular quarter orbit and solar exclusion" {
    var path = Path{ .depart = 0, .days = std.math.pi / (2 * mu), .local = 0, .r1 = .{ 1, 0, 0 }, .r2 = .{ 0, 1, 0 }, .origin = .{ 0, mu, 0 }, .destination = .{ -mu, 0, 0 } };
    try std.testing.expect(cost(path).? < 1e-9);
    path.r1[0] = 0.3;
    try std.testing.expect(cost(path) == null);
}
