// One row per existing contract in ledger order. Forecast both outcomes of
// the auction: an unchanged schedule (including a miss), or a confirmed lot.
// Actual voyages, loans, deposits and refunds are applied in ledger order.
const std = @import("std");
const lines = @import("lines.zig");

const Row = extern struct {
    flags: f64, // 0 retired, 1 invalid owner, 2 voyage, 3 local, +4 blockade, +8 reprice
    expiry: f64,
    transit: f64,
    progress: f64,
    next: f64,
    misses: f64,
    quantity: f64,
    interval: f64,
    balance: f64,
    port: f64, // made, used in monthlyPorts
    tariff: f64, // item in monthlyTariff
    status: f64,
    due: f64,
    reason: f64,
    amount: f64,
    filled: f64,
    ground: @import("monthlyGround.zig").Contract,
};

fn position(value: f64, len: usize) ?usize {
    if (!(value >= 0 and value < @as(f64, @floatFromInt(len))) or @floor(value) != value) return null;
    return @intFromFloat(value);
}

pub fn run(data: []f64, tariffs: []const f64, scratch: []const f64) bool {
    if (data.len == 0) return true;
    if (data.len < 2 or (data.len - 2) % (@sizeOf(Row) / 8) != 0 or data[1] != 0) return false;
    const day = data[0];
    const rows: []Row = @ptrCast(data[2..]);
    for (rows) |*r| {
        const flags = position(r.flags, 16) orelse return false;
        const kind = flags & 3;
        var demand: f64 = 0;
        if (r.port != -1) {
            const at = position(r.port, scratch.len -| 1) orelse return false;
            demand = lines.demandFor(r.balance, scratch[at + 1], scratch[at]);
        }
        const duty = if (r.tariff == -1) std.math.inf(f64) else tariffs[position(r.tariff, tariffs.len) orelse return false];
        const open = duty != std.math.inf(f64);
        var a = lines.Agreement{
            .closed = @floatFromInt(@intFromBool(kind == 0)),
            .ended = r.expiry,
            .transit = r.transit,
            .owner = @floatFromInt(@intFromBool(kind >= 2)),
            .open = @floatFromInt(@intFromBool(open)),
            .misses = r.misses,
            .expires = r.expiry,
            .delivered = r.progress,
            .renewed = 0,
            .demand = demand,
            .local = @floatFromInt(@intFromBool(kind == 3)),
            .next = r.next,
            .status = undefined,
            .due = undefined,
        };
        lines.review(&a, day);
        r.status = a.status;
        r.due = a.due;
        r.ground.price = -1;
        r.ground.unit = 0;
        if (a.due != 0 and r.ground.source != 0 and r.port != -1 and demand > 0) {
            if (!r.ground.quote(scratch, r.port, duty, flags & 8 != 0 or a.status == 6)) return false;
        }
        r.amount = -1;
        r.filled = -1;
        r.reason = 0;
        if (kind < 2 or a.status == 2 or a.status == 3 or a.status == 5) continue;
        // The next departure may change during the auction. Only the
        // amount and reason depend on the old due date, not the new one.
        var o = std.mem.zeroes(lines.Obligation);
        o.next = r.next;
        o.misses = r.misses;
        o.blockade = @floatFromInt(flags & 4);
        o.reprice = if (flags & 8 != 0 or a.status == 6) 1 else 0;
        o.quantity = r.quantity;
        o.interval = r.interval;
        lines.reserve(&o, day, demand);
        r.reason = o.status;
        r.amount = o.amount;
        if (o.blockade == 0 and demand > 0) r.filled = @min(demand, r.quantity * 30 / r.interval);
    }
    data[1] = 1;
    return true;
}

test "local renegotiation, missed and filled orders share the actual destination's demand" {
    var x = [_]f64{ 100, 0, 3, 100, 0, 1, 100, 1, 15, 90, -1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0 };
    const ports = [_]f64{ 2, 6 };
    const tariffs = [_]f64{ std.math.inf(f64), 0.1 };
    try std.testing.expect(run(&x, &tariffs, &ports));
    try std.testing.expectEqual([5]f64{ 6, 1, 2, -1, 5 }, x[13..18].*);
    try std.testing.expect(!run(&x, &tariffs, &ports));
    x[1] = 0;
    x[3] = 101;
    x[7] = 0;
    x[10] = 0;
    try std.testing.expect(run(&x, &tariffs, &ports));
    try std.testing.expectEqual([5]f64{ 0, 1, 2, 4, 4 }, x[13..18].*);
    x[1] = 0;
    x[12] = 0;
    try std.testing.expect(run(&x, &tariffs, &ports));
    try std.testing.expectEqual([5]f64{ 2, 0, 0, -1, -1 }, x[13..18].*);
    x[1] = 0;
    x[11] = 1;
    try std.testing.expect(!run(&x, &tariffs, &ports));
}
