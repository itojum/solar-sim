pub const Draw = extern struct { state: u32, bits: u32 };
pub fn roll(state: u32) Draw {
    const next = state +% 0x6d2b79f5;
    var t = (next ^ (next >> 15)) *% (next | 1);
    t ^= t +% ((t ^ (t >> 7)) *% (t | 61));
    return .{ .state = next, .bits = t ^ (t >> 14) };
}

pub fn sample(state: *u32) f64 {
    const next = roll(state.*);
    state.* = next.state;
    return @as(f64, @floatFromInt(next.bits)) / 4294967296.0;
}
