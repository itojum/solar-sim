// Fixed-stride slots below the production arena. Addresses remain stable as
// the world grows. The tag belongs to the slot, not to a transient invoice.
const std = @import("std");
extern var __heap_base: u8;
const stride = 41 * 8;
var capacity: usize = 0;
pub export fn stateStart() usize {
    if (comptime @import("builtin").is_test) return 0;
    return std.mem.alignForward(usize, @intFromPtr(&__heap_base), 8);
}
pub fn end() usize {
    return stateStart() + capacity * stride;
}
export fn reserveState(slots: usize) bool {
    if (comptime @import("builtin").is_test) return false;
    const high = @as(u64, stateStart()) + @as(u64, slots) * stride;
    if (slots < capacity or high >= 0x100000000 or high > @as(u64, @wasmMemorySize(0)) * 65536) return false;
    capacity = slots;
    return true;
}
fn lookup(comptime n: usize, comptime kind: f64, address: f64) ?*[n]f64 {
    if (comptime @import("builtin").is_test) return null;
    if (!(address >= 8 and address < 4294967296 and @floor(address) == address)) return null;
    const ptr: usize = @intFromFloat(address);
    const base = stateStart();
    if (ptr - 8 < base or ptr >= end() or (ptr - 8 - base) % stride != 0) return null;
    const tag: *const f64 = @ptrFromInt(ptr - 8);
    if (tag.* != kind) return null;
    return @ptrFromInt(ptr);
}
pub fn row(address: f64) ?*[40]f64 {
    return lookup(40, 1, address);
}
pub fn resources(address: f64) ?*[5]f64 {
    return lookup(5, 2, address);
}
pub fn account(address: f64) ?*[40]f64 {
    return lookup(40, 3, address);
}
