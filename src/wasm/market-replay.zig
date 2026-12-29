const decisions = @import("world-decisions.zig");
// Offline single-market replay. No imports from the browser or host clock.
const std = @import("std");
const economy = @import("economy.zig");
const orders = @import("market-orders.zig");
const settlement = @import("market-settlement.zig");
const trade = @import("market-arrivals.zig");
const Column = [40]f64;
const State = extern struct {
    stock: Column,
    made: Column,
    sold: Column,
    elapsed: f64,
    slot: f64,
    rng: f64,
    closings: f64,
    commands: f64,
    sales: f64,
    buyer_flow: f64,
};
const Day = extern struct {
    before: Column,
    after: Column,
    rng: f64,
    accident: f64,
    discovery: f64, // food reserve after discovery, negative if absent
};
var state: State = undefined;
var days: [30]Day = undefined;
var region: economy.Region = undefined;
var pairs: [1644]economy.Pair = undefined;
var display: [5]f64 = undefined;

export fn checkpoint() *State {
    return &state;
}
export fn daily() *[30]Day {
    return &days;
}
export fn conditions() *economy.Region {
    return &region;
}
export fn materials() *[1644]economy.Pair {
    return &pairs;
}
export fn stateBytes() usize {
    return @sizeOf(State);
}
export fn dayBytes() usize {
    return @sizeOf(Day);
}
export fn inspect(item: usize) ?*[5]f64 {
    if (item >= 40) return null;
    display = .{ state.elapsed, state.stock[item], state.made[item], state.sold[item], state.sales };
    return &display;
}

fn valid(x: f64) bool {
    return std.math.isFinite(x) and x >= 0;
}
fn transfer(s: *State, delta: *const Column) bool {
    for (&s.stock, delta) |*value, change| {
        const next = value.* + change;
        // Net movements are recorded as differences of two f64 balances.
        if (!std.math.isFinite(next) or next < -1e-10 * @max(1, value.*)) return false;
        value.* = @max(0, next);
    }
    return true;
}

var catalog: orders.Catalog = undefined;
var drivers: orders.Input = undefined;
var comparison: [4]Column = undefined;

export fn orderCatalog() *orders.Catalog {
    return &catalog;
}
export fn orderInput() *orders.Input {
    return &drivers;
}
export fn orderBytes() usize {
    return @sizeOf(orders.Input);
}
export fn orderCheck() *[4]Column {
    return &comparison;
}

var balances: settlement.Ledger = undefined;
var inputs: settlement.Inputs = undefined;
var tickets: [512]settlement.Ticket = undefined;

export fn balanceSheet() *settlement.Ledger {
    return &balances;
}
export fn balanceBytes() usize {
    return @sizeOf(settlement.Ledger);
}
export fn payments() *settlement.Inputs {
    return &inputs;
}
export fn paymentBytes() usize {
    return @sizeOf(settlement.Inputs);
}
export fn invoices() *[tickets.len]settlement.Ticket {
    return &tickets;
}
export fn advanceSettled(n: usize, count: usize, bills: usize) i32 {
    if (bills > tickets.len) return -1;
    var next = balances;
    const result = progress(n, count, true, &next, tickets[0..bills], null);
    if (result > 0 and result & 256 != 0) balances = next;
    return result;
}

fn close(s: *State, count: usize, generate: bool, ledger: ?*settlement.Ledger, bills: []const settlement.Ticket) bool {
    var r = region;
    r.stock = s.stock;
    if (ledger) |l| settlement.open(&r, l);
    var split: orders.Split = .{};
    if (generate and !orders.generate(&r, pairs[0..count], &catalog, &drivers, &split)) return false;
    // Dock allocations mutate the pairs. A rejected request must be retryable.
    var working: [1644]economy.Pair = undefined;
    @memcpy(working[0..count], pairs[0..count]);
    var cursor: usize = 0;
    if (!economy.close(&r, working[0..count], &cursor) or cursor != count) return false;
    if (ledger) |l| if (!settlement.settle(l, &r, &inputs, &split, bills)) return false;
    if (generate) comparison = .{ r.orders, r.demand.committed, r.demand.estimate, r.demand.target };
    s.stock = r.stock;
    var revenue: f64 = 0;
    for (5..40) |i| {
        const sold = r.purchased[i];
        if (!valid(sold) or sold > s.stock[i] or !valid(r.made[i]) or !valid(r.price[i])) return false;
        s.stock[i] -= sold;
        s.made[i] = r.made[i];
        s.sold[i] = sold;
        revenue += sold * r.price[i];
    }
    s.sales += revenue;
    s.buyer_flow -= revenue;
    s.closings += 1;
    return valid(s.sales) and s.sales == -s.buyer_flow;
}

// One request ends at the next closing or intervention. Positive return is
// days committed in the low byte, plus flags for close (256) and command
// (512). A negative return rejects the batch without publishing partial days.
export fn advance(n: usize, count: usize) i32 {
    return progress(n, count, false, null, &.{}, null);
}
export fn advanceOrders(n: usize, count: usize) i32 {
    return progress(n, count, true, null, &.{}, null);
}
var accounts: decisions.Accounts = undefined;
export fn advanceTrade(n: usize, count: usize, bills: usize, loads: usize, size: usize, outputs: usize) i32 {
    if (bills > tickets.len or loads > trade.capacity) return -1;
    accounts = trade.book.accounts;
    var banks = trade.book.banks;
    if ((decisions.replay(size, &banks, &accounts) orelse return -1) != outputs) return -1;
    var next = balances;
    var batch = trade.Batch{ .count = loads, .sales = decisions.sales[0..decisions.sold] };
    const result = progress(n, count, true, &next, tickets[0..bills], &batch);
    if (result > 0) {
        trade.book.banks = banks;
        trade.book.accounts = accounts;
    }
    if (result < 0) batch.rollback() else if (result & 256 != 0) {
        balances = next;
    }
    return result;
}
fn progress(n: usize, count: usize, generate: bool, ledger: ?*settlement.Ledger, bills: []const settlement.Ticket, batch: ?*trade.Batch) i32 {
    if (n == 0 or n > days.len or count > pairs.len or !valid(state.slot) or state.slot >= 30 or @floor(state.slot) != state.slot) return -1;
    var next = state;
    for (days[0..n], 0..) |*day, i| {
        if (batch) |t| if (!t.apply(2 * i, &next.stock)) return -1;
        if (!transfer(&next, &day.before)) return -1;
        next.elapsed += 1;
        next.slot += 1;
        if (next.slot == 30) {
            if (!close(&next, count, generate, ledger, bills)) return -1;
            next.slot = 0;
        }
        if (batch) |t| if (!t.apply(2 * i + 1, &next.stock)) return -1;
        if (!transfer(&next, &day.after)) return -1;
        if (day.accident == 1) {
            for (next.stock[0..5]) |*stock| stock.* *= 0.44;
            next.commands += 1;
        } else if (day.accident != 0) return -1;
        if (day.discovery >= 0) {
            if (!valid(day.discovery)) return -1;
            next.stock[3] = @max(next.stock[3], day.discovery);
            next.commands += 1;
        } else if (day.discovery != -1) return -1;
        if (!std.math.isFinite(day.rng) or @floor(day.rng) != day.rng) return -1;
        next.rng = day.rng;
        if (next.slot == 0 or day.accident == 1 or day.discovery >= 0 or i + 1 == n) {
            if (batch) |t| if (t.cursor != t.count or t.taken != t.sales.len) return -1;
            state = next;
            var result: i32 = @intCast(i + 1);
            if (next.slot == 0) result |= 256;
            if (day.accident == 1 or day.discovery >= 0) result |= 512;
            return result;
        }
    }
    unreachable;
}

// Compact replay uses the same advance() as the dense reference. Each block
// carries one 64-bit presence mask followed by the selected f64 bit patterns.
const max_values = (@sizeOf(@TypeOf(days)) + @sizeOf(economy.Region) + @sizeOf(@TypeOf(pairs))) / 8;
const max_masks = days.len * 2 + (@sizeOf(economy.Region) / 8 + 63) / 64 + (pairs.len * 2 + 63) / 64;
var packet: [max_values + max_masks]u64 = undefined;
var previous_region: economy.Region = std.mem.zeroes(economy.Region);
var previous_pairs: [pairs.len]economy.Pair = undefined;
var previous_count: usize = 0;

export fn packetBuffer() *[packet.len]u64 {
    return &packet;
}
export fn packetCapacity() usize {
    return packet.len;
}

const Reader = struct {
    words: []const u64,

    fn apply(self: *Reader, dest: []u64) bool {
        var cells = dest;
        while (cells.len != 0) {
            if (self.words.len == 0) return false;
            var mask = self.words[0];
            self.words = self.words[1..];
            const width = @min(64, cells.len);
            while (mask != 0) {
                const bit = @ctz(mask);
                if (bit >= width or self.words.len == 0) return false;
                cells[bit] = self.words[0];
                self.words = self.words[1..];
                mask &= mask - 1;
            }
            cells = cells[width..];
        }
        return true;
    }
};

export fn advancePacked(n: usize, count: usize, length: usize) i32 {
    if (n == 0 or n > days.len or count > pairs.len or length > packet.len) return -1;
    var reader = Reader{ .words = packet[0..length] };
    for (days[0..n]) |*day| {
        day.* = std.mem.zeroes(Day);
        if (!reader.apply(@as(*[@sizeOf(Day) / 8]u64, @ptrCast(day)))) return -1;
    }
    const closing = state.slot + @as(f64, @floatFromInt(n)) >= 30;
    if (closing) {
        region = previous_region;
        const keep = @min(previous_count, count);
        @memcpy(pairs[0..keep], previous_pairs[0..keep]);
        @memset(pairs[keep..count], std.mem.zeroes(economy.Pair));
        if (!reader.apply(@as(*[@sizeOf(economy.Region) / 8]u64, @ptrCast(&region)))) return -1;
        if (!reader.apply(@as(*[pairs.len * 2]u64, @ptrCast(&pairs))[0 .. count * 2])) return -1;
    } else if (count != 0) return -1;
    if (reader.words.len != 0) return -1;
    const result = advance(n, count);
    // A rejected packet or an earlier intervention cannot move the baseline.
    if (result > 0 and result & 256 != 0) {
        previous_region = region;
        @memcpy(previous_pairs[0..count], pairs[0..count]);
        previous_count = count;
    }
    return result;
}

var market_display: [8]f64 = undefined;
export fn inspectSettled(item: usize) ?*[8]f64 {
    const row = inspect(item) orelse return null;
    market_display[0..5].* = row.*;
    market_display[5..8].* = .{ balances.price[item], balances.household, balances.treasury };
    return &market_display;
}
