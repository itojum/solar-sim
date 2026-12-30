const std = @import("std");
const accounts = @import("factoryAccounts.zig");
const economy = @import("economy.zig");
const branches = @import("monthlyBranches.zig");
const grants = @import("subsidyMonth.zig");
const header = 5 + grants.yard_words;
const payroll = @import("inventoryPayroll.zig");

fn size(v: f64, limit: usize) ?usize {
    if (!(v >= 0 and v <= @as(f64, @floatFromInt(limit)) and v == @floor(v))) return null;
    return @intFromFloat(v);
}

fn take(rest: *[]f64, words: f64) ?[]f64 {
    const n = size(words, rest.len) orelse return null;
    const head = rest.*[0..n];
    rest.* = rest.*[n..];
    return head;
}

// One link per factory, ordered as in the review. A payroll link points to
// the subsidy field, two words after the beginning of the claim.
const Link = extern struct {
    grant: f64,
    loan: f64,

    fn aid(l: Link, data: []f64) ?[]f64 {
        if (l.grant == -1) return data[0..0];
        const k = size(l.grant, data.len) orelse return null;
        if (data.len - k < 21) return null;
        return data[k..][0..21];
    }
    fn wages(l: Link, data: []f64) ?[]f64 {
        if (l.loan == -1) return data[0..0];
        const k = size(l.loan, data.len) orelse return null;
        if (k < 2 or data.len - k < 17) return null;
        return data[k - 2 ..][0..19];
    }
};

const Area = struct {
    firms: []accounts.Firm,
    links: []Link,
    review: []f64,
    claims: []f64,

    fn next(input: *[]f64, scratch: []f64) ?Area {
        const h = take(input, header) orelse return null;
        const first = size(h[1], scratch.len) orelse return null;
        const length = size(h[2], scratch.len - first) orelse return null;
        const start = size(h[0], length) orelse return null;
        const review = scratch[first..][0..length];
        const n = if (length > 0) size(review[0], (length - start) / accounts.firm_words) orelse return null else 0;
        if (n > input.len / 2) return null;
        const offset = size(h[3], scratch.len) orelse return null;
        const count = size(h[4], scratch.len - offset) orelse return null;
        const links: []Link = @ptrCast(input.*[0 .. n * 2]);
        input.* = input.*[n * 2 ..];
        return .{
            .firms = @ptrCast(review[start..][0 .. n * accounts.firm_words]),
            .links = links,
            .review = review,
            .claims = scratch[offset..][0..count],
        };
    }
};

// National funding is calculated only after every region has finished
// its sales. Nothing here debits a live bank or pays a shareholder.
pub const Book = struct {
    aid: []f64,
    loans: []f64,
    cargo: []f64,
    links: []f64,
    rest: []f64,

    pub fn open(data: []f64) ?Book {
        if (data.len < 3) return null;
        var remaining = data[3..];
        const aid = take(&remaining, data[0]) orelse return null;
        const loans = take(&remaining, data[1]) orelse return null;
        const cargo = take(&remaining, data[2]) orelse return null;
        return .{ .aid = aid, .loans = loans, .cargo = cargo, .links = remaining, .rest = remaining };
    }

    // Derive the offsets from the actual slices, never from another
    // region's row count. Only scratch-relative offsets survive this pass.
    pub fn register(book: *Book, scratch: []f64, review: []f64, claims: []f64, region: *const economy.Region, invoices: []const f64, upkeep: []const f64) bool {
        if (book.rest.len < header) return false;
        const head = book.rest[0..header];
        if (!grants.yard(head[5..], book.aid, invoices, upkeep, region)) return false;
        head[1] = @floatFromInt((@intFromPtr(review.ptr) - @intFromPtr(scratch.ptr)) / 8);
        head[2] = @floatFromInt(review.len);
        head[3] = @floatFromInt((@intFromPtr(claims.ptr) - @intFromPtr(scratch.ptr)) / 8);
        head[4] = @floatFromInt(claims.len);
        const area = Area.next(&book.rest, scratch) orelse return false;
        for (area.firms, area.links) |*f, l| {
            const g = l.aid(book.aid) orelse return false;
            if (g.len == 0 or f.status != 2) continue;
            const item = size(f.item, 39) orelse return false;
            g[4] = f.profit;
            g[7] = f.revenue;
            if (g[10] != 0) {
                g[13] = region.stock[5];
                g[14] = region.demand.target[5];
            }
            g[16] = region.made[item] + if (item == 5) region.emergency_made else 0;
        }
        return true;
    }

    pub fn close(book: *Book, scratch: []f64) bool {
        if (book.rest.len != 0 or !@import("monthlyCargo.zig").run(book.cargo, scratch)) return false;
        var cursor = book.links;
        while (cursor.len != 0) {
            const area = Area.next(&cursor, scratch) orelse return false;
            for (area.firms, area.links) |*f, link| {
                if (f.status != 2) continue;
                const g = link.aid(book.aid) orelse return false;
                if (g.len != 0) g[5] = accounts.initialReserves(f);
            }
        }
        if (!grants.monthly(book.aid, book.loans)) return false;
        cursor = book.links;
        while (cursor.len != 0) {
            const area = Area.next(&cursor, scratch) orelse return false;
            for (area.firms, area.links) |*f, link| {
                if (f.status != 2) continue;
                const w = link.wages(book.loans) orelse return false;
                if (w.len == 0) continue;
                const g = link.aid(book.aid) orelse return false;
                w[2] = if (g.len != 0) g[0] else 0;
                w[3] = accounts.initialReserves(f);
                w[4] = f.stock_change;
                w[5] = f.profit;
                w[7] = f.revenue;
                w[8] = f.cost;
            }
        }
        if (!payroll.monthly(book.loans)) return false;
        cursor = book.links;
        while (cursor.len != 0) {
            const area = Area.next(&cursor, scratch) orelse return false;
            for (area.firms, area.links) |*f, link| {
                if (f.status != 2) continue;
                const g = link.aid(book.aid) orelse return false;
                const w = link.wages(book.loans) orelse return false;
                const cash = if (w.len == 0) accounts.initialReserves(f) else w[3];
                accounts.settle(f, if (g.len != 0) g[0] else 0, cash, accounts.advanced(f));
            }
            if (!@import("monthlyCargo.zig").repay(book.cargo, scratch, area.review)) return false;
            if (area.claims.len != 0 and !branches.run(area.claims, area.review)) return false;
        }
        return true;
    }
};

test "two regions share one subsidy envelope and one bank before paying their employees" {
    // Two employers per region. The first loses 10, the second holds
    // unsold goods and asks the same bank to bridge a four-credit gap.
    const review_words = 2 + 2 * 21;
    const width = review_words + 2 * accounts.firm_words;
    const first_claim = 2 + 29 + 2 * 14 + 1;
    const aid_words = first_claim + 4 * 21;
    const loan_words = 2 + 12 + 2 * 19;
    var scratch: [2 * width]f64 = @splat(0);
    var data: [3 + aid_words + loan_words + (header + 4) * 2]f64 = @splat(0);
    data[0] = aid_words;
    data[1] = loan_words;
    var book = Book.open(&data).?;
    book.aid[1] = 30;
    book.aid[2] = 2;
    book.aid[4] = 1;
    book.aid[6] = 1000; // 1.2% of national output = 12
    book.aid[7] = 500;
    book.aid[first_claim - 1] = 4 * 21;
    book.loans[0] = 0.2;
    book.loans[1] = 1;
    book.loans[2] = 5;
    book.loans[6] = 100;
    const region = std.mem.zeroes(economy.Region);
    for (0..2) |i| {
        const review = scratch[i * width ..][0..width];
        review[0] = 2;
        const firms: []accounts.Firm = @ptrCast(review[review_words..]);
        const link = book.rest;
        link[0] = review_words;
        link[5] = -1;
        const loan = 14 + i * 19;
        book.loans[loan + 1] = @floatFromInt(i);
        book.loans[loan + 6] = 4;
        for (firms, 0..) |*f, j| {
            f.status = 2;
            f.item = @floatFromInt(5 + j);
            f.prior_rate = 1;
            f.unit = 1;
            f.capacity = 36;
            f.cash.payroll = 4;
            f.cash.tax = 0.2;
            const k = first_claim + (i * 2 + j) * 21;
            book.aid[k + 1] = @floatFromInt(i);
            book.aid[k + 2] = -1;
            book.aid[k + 3] = 2;
            book.aid[k + 10] = if (j == 0) 1 else 0;
            link[header + j * 2] = @floatFromInt(k);
            link[header + j * 2 + 1] = if (j == 0) -1 else @floatFromInt(loan + 2);
        }
        firms[0].profit = -10;
        firms[1].profit = 5;
        firms[1].revenue = 20;
        firms[1].cost = 15;
        firms[1].stock_change = 8;
        firms[1].cash.stock_change = 8;
        try std.testing.expect(book.register(&scratch, review, review[width..], &region, &.{}, &.{}));
    }
    try std.testing.expect(book.close(&scratch));
    try std.testing.expectEqual(12, book.aid[2 + 16]);
    try std.testing.expectEqual(1, book.loans[2]);
    try std.testing.expectEqual(4, book.loans[4]);
    for (0..2) |i| {
        const firms: []accounts.Firm = @ptrCast(scratch[i * width + review_words ..][0 .. 2 * accounts.firm_words]);
        try std.testing.expectEqual(6, firms[0].cash.subsidy);
        try std.testing.expectEqual(0, firms[1].cash.subsidy);
        const expected: f64 = if (i == 0) 4 else 0;
        try std.testing.expectEqual(expected, firms[1].settlement_reserves);
        try std.testing.expectEqual(expected, firms[1].cash.disbursed);
    }
}

test "reject truncated sections and links into another claim" {
    var row = [_]f64{ 0, 0, 0, 1 };
    try std.testing.expect(Book.open(row[0..2]) == null);
    var partial = Book.open(&row).?;
    try std.testing.expect(!partial.close(&.{}));
    const bad = Link{ .grant = 1, .loan = 1 };
    try std.testing.expect(bad.aid(&row) == null);
    try std.testing.expect(bad.wages(&row) == null);
}
