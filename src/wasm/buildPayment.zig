const std = @import("std");
const Invoice = extern struct {
    units: f64,
    kit: f64,
    stock: f64,
    price: f64,
    grant: f64,
    works: f64,
    civil: f64,
    home: f64,
    credit: f64,
    share: f64,
    investors: f64,
    used: f64,
    private: f64,
    public: f64,
    paid: f64,
    brought: f64,
    bill: f64,
    loan: f64,
    subsidy: f64,
    fraction: f64,
};
const Party = extern struct { cash: f64, reserve: f64, active: f64, payment: f64 };

pub fn close(data: []f64) bool {
    if (data.len < 20 or (data.len - 20) % 4 != 0) return false;
    const x: *Invoice = @ptrCast(data.ptr);
    const parties: []Party = @ptrCast(data[20..]);
    if (!(x.investors >= 0 and x.investors <= @as(f64, @floatFromInt(parties.len)) and @floor(x.investors) == x.investors)) return false;
    const n = parties.len - @as(usize, @intFromFloat(x.investors));
    const owners = parties[0..n];
    const funds = parties[n..];
    x.brought = @min(x.units, x.kit);
    x.bill = @min(x.units - x.brought, x.stock) * x.price;
    x.fraction = if (x.units > 0) x.brought / x.units else 1;
    if (x.bill <= 0 or x.units <= 0) return true;
    var cash: f64 = 0;
    for (owners) |*o| {
        o.payment = if (o.active == 0) 0 else if (x.home != 0) 0.025 * @max(0, o.cash - 3 * o.reserve) else 0.25 * @max(0, o.cash - 0.45 * o.reserve);
        cash += o.payment;
    }
    x.loan = if (x.home != 0) 0 else @min(0.6 * x.bill, x.credit);
    const own = @min(x.bill - x.loan, cash);
    if (x.home != 0) x.loan = @min(x.bill - own, own * 4, x.credit);
    x.credit = own;
    for (owners) |*o| o.payment = if (own > 0) (o.payment * own) / cash else 0;
    const wanted = x.bill - own - x.loan;
    var left = wanted;
    if (funds.len > 0 and wanted > 0) {
        var best: ?*Party = null;
        var most: f64 = 0;
        for (funds, 0..) |*fund, i| {
            const idle = @max(0, fund.cash - 0.15 * fund.reserve);
            if (i == 0) {
                // Domestic fund: active carries liquid bank cash above the reserve.
                const gap = @min(idle, @max(0, x.loan - fund.active));
                const remaining = @max(0, fund.cash - gap - 0.15 * fund.reserve);
                fund.payment = @min(left, x.share * remaining);
                left -= fund.payment;
                if (left <= 1e-9 * wanted) break;
            } else if (fund.active != 0 and idle > most) {
                best = fund;
                most = idle;
            }
        }
        if (best) |fund| {
            fund.payment = @min(left, x.share * most);
            left -= fund.payment;
        }
    }
    const shares = wanted - left;
    x.subsidy = @min(@max(0, @min(x.grant, x.works - x.civil)), wanted - shares);
    if (x.subsidy > 0) {
        x.civil += x.subsidy;
        x.grant -= x.subsidy;
        x.public += x.subsidy;
    }
    x.private = x.private + own + x.loan + shares;
    x.paid = x.paid + own + x.loan + shares + x.subsidy;
    const bought = (own + x.loan + shares + x.subsidy) / x.price;
    x.stock = @max(0, x.stock - bought);
    x.used += bought;
    x.fraction = (x.brought + bought) / x.units;
    return true;
}

test "settle only funded material, choose one eligible external fund" {
    var row = [_]f64{ 10, 1, 8, 2, 4, 6, 3, 0, 0, 0.02, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50, 0, 1, 0, 1000, 0, 0, 0, 150, 0, 1, 0, 150, 0, 1, 0 };
    try std.testing.expect(close(&row));
    try std.testing.expectEqual(@as(f64, 0.45), row[19]);
    try std.testing.expectEqual(@as(f64, 3), row[31]);
    try std.testing.expect(!close(row[0..21]));
}

test "mortgage uses the original credit ceiling even when it exceeds savings" {
    var row = [_]f64{ 100, 0, 100, 1, 0, 0, 0, 1, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 400, 0, 1, 0 };
    try std.testing.expect(close(&row));
    try std.testing.expectEqual(30, row[17]);
    try std.testing.expectEqual(0.4, row[19]);
}

// A purchase is also the instant at which the next site sees the updated
// capacity, collateral and balance. Keep the progress calculation in Wasm.
pub fn purchase(data: []f64) bool {
    if (data.len < 21) return false;
    const width: usize = if (data[0] == 250) 31 else if (data[0] == 251) 20 else if (data[0] == 0) 0 else return false;
    if (data.len < 1 + width + 20) return false;
    const state = data[1..][0..width];
    const bill = data[1 + width ..];
    if (!close(bill)) return false;
    if (width == 0) return true;
    if (state[0] != 1) return false;
    const x: *Invoice = @ptrCast(bill.ptr);
    if (data[0] == 250) {
        state[1] = x.fraction;
        return @import("facilityBuild.zig").run(state);
    }
    const kit = x.kit - x.brought;
    state[1] = if (kit > 1e-9 or x.brought == 0) kit else 0;
    state[2] = x.stock;
    state[9] = x.fraction;
    return @import("factoryBuild.zig").build(state);
}

test "bank funding takes precedence over a share subscription" {
    var row = [_]f64{ 100, 0, 100, 1, 0, 0, 0, 0, 100, 0.02, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 10, 0 };
    try std.testing.expect(close(&row));
    try std.testing.expectEqual(60, row[17]);
    try std.testing.expectEqual(1, row[23]);
}
