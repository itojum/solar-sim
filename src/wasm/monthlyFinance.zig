const std = @import("std");
const fiscal = @import("fiscal.zig");
const take = @import("siteUpkeep.zig").take;
const dt = @as(f64, 30) / 365.2425;

// The full fiscal pass and closeMarkets use the same 4-column investor
// ledger. Only new bids and realized tax proceeds must await commerce.
const Country = extern struct {
    sites: f64,
    investors: f64,
    lots: f64,
    interest: f64,
    maturity: f64,
    premiums: f64,
    payouts: f64,
    population: f64,
    pressure: f64,
    income: f64,
    taxable: f64,
    recipients: f64,
    support: f64,
    unemployment: f64,
    strain: f64,
};

const Site = extern struct {
    population: f64,
    labor: f64,
    unemployed: f64,
    force: f64,
    reference: f64,
    rate: f64,
    payouts: f64,
    elder: f64,
    unrest: f64,
    income: f64,
    payroll: f64,
    premiums: f64,
    weight: f64,
    support: f64,
    social: f64,
    directed: f64,
};

pub fn run(data: []f64) bool {
    if (data.len < 2 or data[1] != 1) return false;
    var rest = data[2..];
    const countries = take(Country, &rest, data[0]) orelse return false;
    for (countries) |*r| {
        const homes = take(Site, &rest, r.sites) orelse return false;
        const investors = take([4]f64, &rest, r.investors) orelse return false;
        const order = take(f64, &rest, r.investors) orelse return false;
        const lots = take(f64, &rest, r.lots) orelse return false;
        const fields: *[@sizeOf(Country) / 8]f64 = @ptrCast(r);
        @memset(fields[3..], 0);
        if (!fiscal.accrue(r, @ptrCast(investors), lots, order)) return false;
        var force: f64 = 0;
        var unemployed: f64 = 0;
        for (homes) |*h| {
            h.premiums = @min(@max(0, h.payroll - h.income), h.rate * h.payroll);
            fiscal.benefits(r, h, &force, &unemployed);
        }
        r.unemployment = if (force != 0) unemployed / force else 0;
        r.strain = r.pressure / @max(1, r.population);
        for (homes) |*h| {
            h.social = if (r.recipients > 0) dt * (h.weight / r.recipients) else 0;
            h.directed = if (r.support > 0) h.support / r.support else 0;
        }
    }
    // Pension origins may include former or now merged employers. No
    // warrants or taxes are submitted here, as they settle after trade.
    if (rest.len != 0 and !fiscal.receipts(rest)) return false;
    data[1] = 2;
    return true;
}

test "monthly finance preserves coupon and principal order across lots, including maturities" {
    try std.testing.expectEqual(15 * 8, @sizeOf(Country));
    try std.testing.expectEqual(16 * 8, @sizeOf(Site));
    var data: [2 + 15 + 32 + 10 + 12]f64 = @splat(0);
    data[0..5].* = .{ 1, 1, 2, 2, 12 };
    data[17..28].* = .{ 100, 1, 10, 50, 2, 0.05, 1, 0.15, 3, 4, 20 };
    data[33..44].* = .{ 200, 1, 2, 150, 1, 0.1, 0, 0.1, 0, 2, 10 };
    data[59..].* = .{ 0.02, 1, 2, 1, 100, 0, 50, 0.03, 0, 1, 1, 10 };
    try std.testing.expect(!run(data[0 .. data.len - 1]));
    try std.testing.expect(run(&data));
    try std.testing.expectEqual(3.3, data[5]);
    try std.testing.expectEqual(150, data[6]);
    try std.testing.expectEqualSlices(f64, &.{ 1, 50, dt, 50, 1, 100, 2 * dt + 0.3 * dt, 110, 1, 0 }, data[49..59]);
    try std.testing.expectEqual(300, data[9]);
    try std.testing.expectEqual(7 / dt, data[14]);
    try std.testing.expectEqual(0.06, data[15]);
    try std.testing.expectEqual(1, data[32]);
    try std.testing.expectEqual(0, data[48]);
    try std.testing.expect(!run(&data));
}
