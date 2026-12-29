const std = @import("std");

const Account = extern struct { profit: f64, exports: f64, imports: f64, customs: f64, outgoing: [40]f64, incoming: [40]f64 };
const Receipt = extern struct { from: u32, seller: u32, origin: u32, to: u32, buyer: u32, destination: u32, carrier: u32, item: u32, value: f64, profit: f64, tariff: f64, haulage: f64 };
var books: [256]Account = undefined;
var rows: [1024]Receipt = undefined;
const none = std.math.maxInt(u32);
const annual: f64 = @as(f64, 365.2425) / 30;

export fn accountRows() *[256]Account {
    return &books;
}
export fn receiptRows() *[1024]Receipt {
    return &rows;
}

// Read and apply in delivery order. Buyer and seller are the parties to
// the sale, even if a different country now owns the destination.
export fn postReceipts(n: usize, count: usize) bool {
    if (n > books.len or count > rows.len) return false;
    for (rows[0..count]) |r| {
        if (@max(r.from, r.seller, r.origin, r.to, r.buyer, r.destination) >= n or (r.carrier != none and r.carrier >= n) or r.item >= 40) return false;
        if (r.carrier != none) {
            for ([_]u32{ r.carrier, r.to, r.destination }) |id| books[id].profit += r.haulage * annual;
        }
        const value = r.value * annual;
        for ([_]u32{ r.from, r.seller, r.origin }) |id| {
            books[id].profit += r.profit * annual;
            if (r.seller != r.buyer) {
                books[id].exports += value;
                books[id].outgoing[r.item] += value;
            }
        }
        if (r.seller != r.buyer) {
            for ([_]u32{ r.to, r.buyer, r.destination }) |id| {
                books[id].customs += r.tariff * annual;
                books[id].imports += value;
                books[id].incoming[r.item] += value;
            }
        }
    }
    for (books[0..n]) |*book| {
        for (@as(*const [84]f64, @ptrCast(book))) |v| if (!std.math.isFinite(v)) return false;
    }
    return true;
}
test "a carrier can be the seller on a domestic trip" {
    @memset(books[0..4], std.mem.zeroes(Account));
    rows[0] = .{ .from = 0, .seller = 1, .origin = 2, .to = 3, .buyer = 1, .destination = 2, .carrier = 1, .item = 2, .value = 50, .profit = 2, .tariff = 5, .haulage = 1 };
    try std.testing.expect(postReceipts(4, 1));
    try std.testing.expectEqual(@as(f64, 0), books[1].exports);
    try std.testing.expectEqual(@as(f64, 0), books[3].customs);
    try std.testing.expectEqual(annual + 2 * annual, books[1].profit);
    rows[0].item = 40;
    try std.testing.expect(!postReceipts(4, 1));
}
