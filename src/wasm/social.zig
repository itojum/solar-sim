const random = @import("random.zig");
const std = @import("std");
fn index(n: f64, max: usize) ?usize {
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(max)) and @floor(n) == n)) return null;
    return @intFromFloat(n);
}
pub fn offices(data: []f64) bool {
    if (data.len % 10 != 0) return false;
    var i: usize = 0;
    while (i < data.len) : (i += 10) {
        const r = data[i..][0..10];
        const work = r[0] + r[1] + r[2];
        const active = work > 0 or r[3] != 0;
        r[4] = if (active) 0 else r[4] + 1;
        const staffed = r[5] != 0;
        r[8] = if (!staffed) -2 else if (r[4] >= 6 and r[6] == 0) -1 else if (active or r[7] != 0) 1 else 0;
        r[9] = if (r[8] == 1) @max(1, @ceil(work / 15)) else r[7];
    }
    return true;
}

// Only draw a name for an emerging figure. Generic names have no regional
// table choice, so they consume one fewer word of the shared random stream.
pub fn generations(data: []f64) bool {
    if (data.len < 5) return false;
    var state: u32 = @intCast(index(data[0], std.math.maxInt(u32)) orelse return false);
    const active = index(data[1], (data.len - 5) / 2) orelse return false;
    const day = data[2];
    const year = data[3];
    const roles = data[4];
    for (0..active) |i| {
        const k = 5 + i * 2;
        data[k] = @floatFromInt(@intFromBool(day - data[k] >= data[k + 1]));
    }
    var countries = data[5 + 2 * active ..];
    while (countries.len > 0) {
        if (countries.len < 8) return false;
        const n = index(countries[1], (countries.len - 8) / 2) orelse return false;
        const r = countries[0..8];
        const names = countries[8..][0 .. n * 2];
        countries = countries[8 + 2 * n ..];
        r[2] = -1;
        if (random.sample(&state) >= 0.006 or r[0] == 0) continue;
        r[2] = @floor(random.sample(&state) * roles);
        if (n > 0) {
            r[3] = @floor(random.sample(&state) * r[1]);
            const pair: usize = @intFromFloat(r[3]);
            r[4] = @floor(random.sample(&state) * names[pair * 2]);
            r[5] = @floor(random.sample(&state) * names[pair * 2 + 1]);
        } else {
            r[4] = @floor(random.sample(&state) * r[4]);
            r[5] = @floor(random.sample(&state) * r[5]);
        }
        r[6] = day - @floor((28 + random.sample(&state) * 30) * year);
        r[7] = @floor((65 + random.sample(&state) * 35) * year);
    }
    data[0] = @floatFromInt(state);
    return true;
}
