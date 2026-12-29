// Arrival inspection in contract order. Port 0 shares stock with the
// production ledger. Other ports are updated when their next load arrives.
const std = @import("std");
const Column = [40]f64;
const ports = 512;
pub const capacity = 16384;
pub const Event = extern struct {
    phase: f64,
    serial: f64,
    from: f64,
    to: f64,
    item: f64,
    seller_delta: f64,
    seller_low: f64,
    buyer_delta: f64,
    buyer_low: f64,
    stock_delta: f64,
    eligible: f64,
    quantity: f64,
    offer: f64,
    remaining: f64,
    duty: f64,
    target: f64,
    extra: f64,
    cost: f64,
    dock_need: f64,
    dock_bid: f64,
    local: f64,
    resale_budget: f64,
    escrow: f64,
    prepaid: f64,
    fixed: f64,
    purchase: f64,
    seller_refund: f64,
    producer: f64,
    free: f64,
    expense: f64,
    shipping: f64,
    ticket: f64,
};
const Receipt = extern struct {
    accepted: f64,
    price: f64,
    value: f64,
    duty: f64,
    profit: f64,
    stock: f64,
    seller: f64,
    buyer: f64,
    draw: f64,
};
const Cargo = extern struct { quantity: f64, price: f64, item: f64 };
const Book = extern struct {
    serial: f64,
    accounts: @import("world-decisions.zig").Accounts,
    banks: @import("world-decisions.zig").Banks,
    cash: [ports]f64,
    cargo: [capacity]Cargo,
    stock: [ports - 1]Column,
};
pub var book: Book = std.mem.zeroes(Book);
var events: [capacity]Event = undefined;
var receipts: [capacity]Receipt = undefined;
const Undo = struct { cargo: Cargo, seller: f64, buyer: f64, stock: f64 };
var undo: [capacity]Undo = undefined;

export fn arrivals() *[capacity]Event {
    return &events;
}
export fn arrivalBytes() usize {
    return @sizeOf(Event);
}
export fn arrivalCapacity() usize {
    return capacity;
}
export fn receiptRows() *[capacity]Receipt {
    return &receipts;
}
export fn tradeBook() *Book {
    return &book;
}
export fn tradeBytes() usize {
    return @sizeOf(Book);
}

fn index(x: f64, limit: usize) ?usize {
    if (!(x >= 0 and x < @as(f64, @floatFromInt(limit)) and @floor(x) == x)) return null;
    return @intFromFloat(x);
}

fn inspect(e: *const Event, held: f64, seller: f64, buyer: f64) Receipt {
    const landed = e.offer * (1 + e.duty);
    const extra = if (e.cost > 0 and landed >= e.cost) 0 else e.extra;
    const resale = e.resale_budget >= 0;
    const room = if (e.shipping == 3) @min(e.resale_budget / landed, @max(0, e.target - held)) else if (resale) e.resale_budget / landed else @max(0, e.target + extra - held);
    const funded = if (e.escrow < 0 or e.shipping == 3) std.math.inf(f64) else (e.escrow + e.prepaid) / landed;
    const dock = if (e.dock_need > held) e.dock_bid else 0;
    const price = if (e.fixed != 0 or resale) e.offer else @min(e.offer, @max(e.local, dock) / (1 + e.duty));
    var accepted = if (e.eligible != 0) @min(e.quantity * e.remaining, room, funded) else 0;
    var cash = seller - e.seller_refund;
    const local = if (e.producer == 0) price else e.producer;
    const loss = local - price;
    if (e.shipping != 2 and e.purchase == 0 and loss > 0) accepted = @min(accepted, @max(0, cash + e.free) / loss);
    const value = accepted * price;
    const duty = value * e.duty;
    const margin = if (e.purchase != 0) value else if (loss > 0) accepted * (price - local) else value - accepted * local;
    const gap = -margin - cash;
    const draw = if (margin < 0 and gap > 0 and e.free > 0) @min(gap, e.free) else 0;
    cash = if (draw > 0) draw - gap else cash + margin;
    return .{ .accepted = accepted, .price = price, .value = value, .duty = duty, .profit = value - e.expense, .stock = held + accepted, .seller = cash, .buyer = buyer + @max(0, e.escrow) + e.prepaid - (value + duty), .draw = draw };
}

pub const Sale = struct { quantity: f64, price: f64 };
pub const Batch = struct {
    sales: []const Sale = &.{},
    taken: usize = 0,
    count: usize,
    cursor: usize = 0,

    pub fn apply(self: *Batch, phase: usize, stock: *Column) bool {
        const now: f64 = @floatFromInt(phase);
        while (self.cursor < self.count) {
            const k = self.cursor;
            var event = events[k];
            const e = &event;
            if (e.phase > now) break;
            if (e.phase != now or e.serial != book.serial + 1) return false;
            for (@as(*const [@sizeOf(Event) / 8]f64, @ptrCast(e))) |v| if (!std.math.isFinite(v)) return false;
            const a = index(e.from, ports) orelse return false;
            const b = index(e.to, ports) orelse return false;
            const i = index(e.item, 40) orelse return false;
            if (e.shipping == 1) {
                if (e.quantity != 0 or e.offer != 0) return false;
                if (self.taken >= self.sales.len) return false;
                const sale = self.sales[self.taken];
                self.taken += 1;
                e.quantity = sale.quantity;
                e.offer = sale.price;
            }
            if (a == b or ((e.shipping == 1 or e.ticket == 0) and e.offer <= 0) or e.duty < 0 or e.quantity < 0 or e.remaining < 0 or e.remaining > 1 or e.free < 0 or e.prepaid < 0) return false;
            const shipping = e.shipping == 1;
            const ticket = index(e.ticket, capacity) orelse return false;
            const cargo = &book.cargo[ticket];
            const port = if (shipping) a else b;
            const held = if (port == 0) &stock[i] else &book.stock[port - 1][i];
            const prior = held.* + e.stock_delta;
            if (!std.math.isFinite(prior) or prior < -1e-7) return false;
            const seller = book.cash[a] + e.seller_delta + e.seller_low;
            const buyer = book.cash[b] + e.buyer_delta + e.buyer_low;
            var r: Receipt = undefined;
            if (shipping) {
                if (ticket == 0 or cargo.quantity != 0 or e.quantity <= 0 or prior + 1e-7 < e.quantity) return false;
                r = .{ .accepted = 0, .price = e.offer, .value = 0, .duty = 0, .profit = 0, .stock = prior - e.quantity, .seller = seller, .buyer = buyer, .draw = 0 };
            } else {
                var order = e.*;
                if (ticket != 0) {
                    if (cargo.quantity <= 0 or cargo.item != e.item) return false;
                    order.quantity = cargo.quantity;
                    order.offer = cargo.price;
                }
                r = inspect(&order, @max(0, prior), seller, buyer);
            }
            for (@as(*const [@sizeOf(Receipt) / 8]f64, @ptrCast(&r))) |v| if (!std.math.isFinite(v)) return false;
            undo[k] = .{ .cargo = cargo.*, .seller = book.cash[a], .buyer = book.cash[b], .stock = held.* };
            if (shipping) cargo.* = .{ .quantity = e.quantity, .price = e.offer, .item = e.item } else if (ticket != 0) {
                cargo.* = std.mem.zeroes(Cargo);
            }
            receipts[k] = r;
            held.* = r.stock;
            book.cash[a] = r.seller;
            book.cash[b] = r.buyer;
            book.serial += 1;
            self.cursor += 1;
        }
        return true;
    }
    // Production uses a private copy until commit. Restore the other
    // touched accounts in reverse order, including repeated ports.
    pub fn rollback(self: *Batch) void {
        self.taken = 0;
        while (self.cursor > 0) {
            self.cursor -= 1;
            const e = events[self.cursor];
            const u = undo[self.cursor];
            book.cash[@intFromFloat(e.from)] = u.seller;
            book.cash[@intFromFloat(e.to)] = u.buyer;
            book.cargo[@intFromFloat(e.ticket)] = u.cargo;
            const b: usize = @intFromFloat(if (e.shipping == 1) e.from else e.to);
            if (b != 0) book.stock[b - 1][@intFromFloat(e.item)] = u.stock;
            book.serial -= 1;
        }
    }
};

test "escrow, tariff, seller loss and rejected deliveries" {
    var e = std.mem.zeroes(Event);
    e.eligible = 1;
    e.offer = 10;
    e.quantity = 8;
    e.remaining = 0.75;
    e.local = 10;
    e.duty = 0.25;
    e.escrow = 50;
    e.resale_budget = -1;
    e.target = 100;
    e.producer = 10;
    e.free = 6;
    const r = inspect(&e, 0, 0, 20);
    try std.testing.expectEqual(@as(f64, 3), r.accepted);
    try std.testing.expectEqual(@as(f64, 6), r.draw);
    try std.testing.expectEqual(@as(f64, 40), r.buyer);
    e.purchase = 1;
    try std.testing.expectEqual(@as(f64, 4), inspect(&e, 0, 0, 20).accepted);
    e.eligible = 0;
    try std.testing.expectEqual(@as(f64, 70), inspect(&e, 0, 0, 20).buyer);
}

test "reject duplicate delivery and unwind both ends" {
    book = std.mem.zeroes(Book);
    var local: Column = @splat(0);
    var e = std.mem.zeroes(Event);
    e.serial = 1;
    e.from = 1;
    e.to = 2;
    e.shipping = 1;
    e.ticket = 1;

    e.stock_delta = 10;
    events[0] = e;
    e.serial = 2;
    e.shipping = 0;
    e.stock_delta = 0;
    e.eligible = 1;
    e.remaining = 1;
    e.target = 12;
    e.local = 2;
    e.resale_budget = -1;
    e.escrow = 10;
    e.purchase = 1;
    events[1] = e;
    e.serial = 3;
    events[2] = e;
    var batch = Batch{ .count = 3, .sales = &.{.{ .quantity = 5, .price = 2 }} };
    try std.testing.expect(!batch.apply(0, &local));
    try std.testing.expectEqual(@as(f64, 10), book.cash[1]);
    batch.rollback();
    try std.testing.expectEqual(@as(f64, 0), book.serial);
    try std.testing.expectEqual(@as(f64, 0), book.stock[1][0]);
    try std.testing.expectEqual(@as(f64, 0), book.cash[1]);
    batch.count = 2;
    try std.testing.expect(batch.apply(0, &local));
    try std.testing.expectEqual(@as(f64, 5), book.stock[1][0]);
}

test "large external debit and exact invoice leave no phantom debt" {
    book = std.mem.zeroes(Book);
    var local: Column = @splat(0);
    book.cash[2] = 527531513.5451547;
    var e = std.mem.zeroes(Event);
    e.serial = 1;
    e.from = 1;
    e.to = 2;
    e.buyer_delta = -526922694.45822084;
    e.buyer_low = 5.587935447692871e-9;
    e.quantity = 2337.20007530258;
    e.offer = 236.80980634100962;
    e.eligible = 1;
    e.shipping = 2;
    e.duty = 0.1;
    e.fixed = 1;
    e.remaining = 1;
    e.target = 5000;
    e.escrow = -1;
    e.resale_budget = -1;
    events[0] = e;
    var batch = Batch{ .count = 1 };
    try std.testing.expect(batch.apply(0, &local));
    try std.testing.expectEqual(@as(f64, 0), book.cash[2]);
}
