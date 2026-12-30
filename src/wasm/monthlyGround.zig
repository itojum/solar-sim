const std = @import("std");
const market = @import("market.zig");
const availableStock = @import("groundLots.zig").availableStock;
const Posting = @import("monthlyPorts.zig").Posting;

// One offer per physical store, without expanding buyer/seller pairs.
// Receipts and merchant inventory are reconciled at the actual auction.
pub const Lot = extern struct {
    domestic: f64,
    foreign: f64,
    floor: f64,
    free: f64,

    pub fn open(store: market.Store, terms: [4]f64, mass: f64) Lot {
        const ask = terms[3];
        const base = 0.008 * mass;
        const domestic = base + ask * 0.008;
        return .{
            .domestic = domestic,
            .foreign = base + ask * 0.025,
            .floor = if (ask >= 0) ask + domestic else ask,
            .free = if (store.target > 0 and store.held > 0) availableStock(store.index, store.held, terms[1]) else 0,
        };
    }
};

// Contract addresses point at the made/used fields of the monthly port row.
fn posting(scratch: []const f64, made: f64) ?*const Posting {
    const first = @offsetOf(market.Store, "made") / 8;
    const width = @sizeOf(Posting) / 8;
    if (!(made >= first and made < @as(f64, @floatFromInt(scratch.len))) or @floor(made) != made) return null;
    const at = @as(usize, @intFromFloat(made)) - first;
    if (width > scratch.len - at) return null;
    return @ptrCast(&scratch[at]);
}

pub const Contract = extern struct {
    source: f64, // positive for domestic, negative for foreign, zero if unavailable
    fixed: f64,
    price: f64,
    unit: f64,

    pub fn quote(c: *Contract, scratch: []const f64, destination: f64, duty: f64, reprice: bool) bool {
        const seller = posting(scratch, @abs(c.source)) orelse return false;
        const buyer = posting(scratch, destination) orelse return false;
        if (buyer.store.index != seller.store.index or buyer.store.index < 5) return false;
        if (reprice) c.fixed = -1;
        if (!reprice and !(c.fixed > 0)) return true;
        // Regular desks cap the bid at parity and pay no premium for
        // overquality on a contract. Delayed and manual deliveries reprice live.
        const terms = market.quote(.{
            .ask = seller.quote[3],
            .bid = buyer.quote[2],
            .freight = if (c.source > 0) seller.ground.domestic else seller.ground.foreign,
            .grade = @min(1, seller.quality / @max(1, buyer.quality)),
            .retained = 1,
            .duty = duty,
            .preference = 1,
            .fixed = c.fixed,
        });
        c.price = terms[0];
        c.unit = terms[1];
        return true;
    }
};

test "inventory floor and fixed-price quotes share port data without crossing products" {
    var postings = std.mem.zeroes([2]Posting);
    const seller = &postings[0];
    const buyer = &postings[1];
    seller.store = .{ .index = 13, .target = 30, .held = 50, .reserve = 0, .made = 0, .used = 0, .spoiled = 0, .unpaid = 0, .replacement = -1, .cargo = 0, .price = 4, .unit = 4, .robot = 0, .local = 0 };
    seller.quote = .{ 0, 8, 4, 4 };
    seller.ground = .open(seller.store, seller.quote, 2);
    try std.testing.expectEqual(8, seller.ground.free);
    try std.testing.expectEqual(4 + (0.008 * 2 + 4 * 0.008), seller.ground.floor);
    seller.store.index = 15;
    seller.ground = .open(seller.store, seller.quote, 2);
    try std.testing.expectEqual(50, seller.ground.free);
    seller.quality = 1;
    buyer.quality = 1;
    buyer.store.index = 15;
    buyer.quote[2] = 10;
    const data: []const f64 = @ptrCast(postings[0..]);
    var c = Contract{ .source = -4, .fixed = 6, .price = -1, .unit = 0 };
    try std.testing.expect(c.quote(data, 40, 0.25, false));
    try std.testing.expectEqual(7.5, c.unit);
    seller.quality = 0.5;
    try std.testing.expect(c.quote(data, 40, 0.25, false));
    try std.testing.expectEqual(0, c.price);
    buyer.store.index = 16;
    try std.testing.expect(!c.quote(data, 40, 0, false));
    try std.testing.expect(!c.quote(data, 100, 0, false));
}
