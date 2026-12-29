const national = @import("national.zig");
const std = @import("std");
const companies = @import("companies.zig");
const economy = @import("economy.zig");

// The worker reserves a variable-sized, eight-byte aligned range beyond the
// production buffer. Offsets inside a ledger are in doubles, never host IDs.
export fn closeLedger(kind: usize, start: usize, words: usize) bool {
    if (comptime @import("builtin").is_test) return false;
    if (start < economy.productionBuffer() or start % 8 != 0 or @as(u64, start) + 8 * @as(u64, words) > 65536 * @as(u64, @wasmMemorySize(0))) return false;
    const data: [*]f64 = @ptrFromInt(start);
    const input = data[0..words];
    return switch (kind) {
        37 => @import("demography.zig").ledger(input),
        56 => performance(input),
        64 => @import("ground.zig").rankLedger(input),
        70 => national.cycles(input),
        71 => national.trade(input),
        72 => national.audit(input),
        73 => @import("income.zig").close(input),
        74 => @import("plots.zig").close(input),
        80 => @import("exports.zig").processing(input),
        81 => @import("exports.zig").mines(input),
        82 => @import("exports.zig").purchase(input),
        83 => @import("exports.zig").afloat(input),
        84 => @import("migration.zig").migrate(input),
        85 => @import("labor.zig").largeReconcile(input),
        86 => @import("labor.zig").largeRecruit(input),
        87 => @import("income.zig").redistribute(input),
        88 => @import("orbitMonthly.zig").stations(input),
        89 => @import("orbitMonthly.zig").bids(input),
        90 => @import("orbitMonthly.zig").operations(input),
        92 => @import("institutions.zig").close(input),
        96 => @import("observation.zig").observe(input),
        98 => @import("social.zig").generations(input),
        99 => @import("opening.zig").open(input),
        102 => @import("salvage.zig").select(input),
        103 => @import("salvage.zig").choose(input),
        104 => @import("accounts.zig").reconcile(input),
        105 => @import("policies.zig").duties(input),
        106 => @import("policies.zig").profiles(input),
        107 => @import("policies.zig").negotiate(input),
        108 => @import("sovereignty.zig").review(input),
        109 => @import("sovereignty.zig").presence(input),
        110 => @import("sovereignty.zig").successors(input),
        111 => @import("conflicts.zig").resolve(input),
        114 => @import("fiscal.zig").close(input),
        115 => @import("fiscal.zig").receipts(input),
        116 => @import("fiscal.zig").peace(input),
        120 => @import("chain.zig").monthly(input),
        121 => @import("closing.zig").margins(input),
        122 => @import("closing.zig").basics(input),
        123 => @import("regional.zig").distribute(input),
        124 => @import("regionalFirms.zig").pool(input),
        125 => @import("regionalFirms.zig").post(input),
        126 => @import("commerce.zig").manifest(input),
        127 => @import("commerce.zig").bids(input),
        128 => @import("commerce.zig").pilots(input),
        129 => @import("commerce.zig").queue(input),
        130 => @import("commerce.zig").quays(input),
        131 => @import("commerce.zig").docks(input),
        132 => @import("credit.zig").repayments(input),
        133 => @import("credit.zig").banks(input),
        134 => @import("credit.zig").subscriptions(input),
        135 => @import("credit.zig").investment(input),
        136 => @import("credit.zig").bids(input),
        138 => @import("lines.zig").due(input),
        139 => @import("lines.zig").orders(input),
        140 => @import("lines.zig").routes(input),
        142 => @import("regionalOpening.zig").open(input),
        143 => @import("regionalMaterials.zig").reserve(input),
        144 => @import("regionalMaterials.zig").settle(input),
        145 => @import("regionalFirms.zig").bills(input),
        146 => @import("industrialPolicy.zig").choose(input),
        147 => @import("industrialPolicy.zig").projects(input),
        148 => @import("industrialPolicy.zig").invest(input),
        149 => @import("industrialPolicy.zig").review(input),
        150 => @import("residents.zig").settle(input),
        151 => @import("residents.zig").housing(input),
        152 => @import("residents.zig").refresh(input),
        153 => @import("residents.zig").employment(input),
        154 => @import("clientServices.zig").reserve(input),
        155 => @import("clientServices.zig").remote(input),
        156 => @import("clientServices.zig").settle(input),
        158 => @import("ground.zig").postSales(input),
        166 => @import("merchant.zig").settle(input),
        167 => @import("crossBorder.zig").close(input),
        168 => @import("services.zig").network(input),
        169 => @import("services.zig").review(input),
        175 => @import("businessOffice.zig").clear(input),
        176 => @import("businessOffice.zig").settle(input),
        177 => @import("companyGrowth.zig").grow(input),
        178 => @import("companyRights.zig").buy(input),
        179 => @import("companyRights.zig").leave(input),
        180 => @import("companyRights.zig").subscribe(input),
        184 => @import("enterprise.zig").close(input),
        185 => @import("enterprise.zig").liquidate(input),
        190 => @import("contracts.zig").review(input),
        191 => @import("commercePlan.zig").slots(input),
        192 => @import("commercePlan.zig").fleets(input),
        193 => @import("commercePlan.zig").desks(input),
        194 => @import("commercePlan.zig").carry(input),
        195 => @import("commercePlan.zig").survey(input),
        196 => @import("commercePlan.zig").allocate(input),
        197 => @import("commercePlan.zig").renew(input),
        198 => @import("reorganization.zig").succession(input),
        199 => @import("reorganization.zig").entry(input),
        200 => @import("reorganization.zig").division(input),
        else => false,
    };
}

fn size(value: f64, limit: usize) ?usize {
    if (value >= 0 and value <= @as(f64, @floatFromInt(limit)) and value == @floor(value)) return @intFromFloat(value);
    return null;
}

// Header, 12 observations of four metrics (the last slot receives this
// month), and four outputs. Each peer list follows the variable branch rows.
const Firm = extern struct {
    cash: f64,
    debt: f64,
    capital: f64,
    income: f64,
    owner: f64,
    branches: f64,
    history: [48]f64,
    dividend: f64,
    key: f64,
    largest: f64,
    score: f64,
};
const width = @sizeOf(Firm) / 8;

fn performance(data: []f64) bool {
    if (data.len == 0) return false;
    const count = size(data[0], (data.len - 1) / width) orelse return false;
    const firms: []Firm = @ptrCast(data[1..][0 .. width * count]);
    var rest = data[1 + width * count ..];
    for (firms) |*f| {
        const n = size(f.branches, rest.len / 6) orelse return false;
        var totals = [_]f64{ 0, 0, 0, 0, 0, f.cash, f.debt, f.capital, f.income };
        var metrics: [10]f64 = undefined;
        // Accumulate in branch order. No evaluation crosses the host boundary.
        if (n == 0 and companies.sample(&totals, &metrics) != 10) return false;
        for (0..n) |_| {
            var row: [15]f64 = undefined;
            row[0..9].* = totals;
            row[9..15].* = rest[0..6].*;
            if (companies.sample(&row, &metrics) != 10) return false;
            totals[0..5].* = metrics[0..5].*;
            rest = rest[6..];
        }
        f.history[44..48].* = metrics[5..9].*;
        f.dividend = 0;
        f.score = -1;
        if (f.owner != -1) {
            const owner = size(f.owner, count - 1) orelse return false;
            f.dividend = metrics[9];
            f.cash -= f.dividend;
            firms[owner].cash += f.dividend;
        }
    }
    while (rest.len > 0) {
        const n = size(rest[0], rest.len - 1) orelse return false;
        if (n < 3 or count == 0) return false;
        const group = rest[1..][0..n];
        var row: [54]f64 = @splat(0);
        row[1] = rest[0];
        for (1..3) |pass| {
            row[0] = @floatFromInt(pass);
            for (group) |v| {
                const i = size(v, count - 1) orelse return false;
                row[6..54].* = firms[i].history;
                var out: [8]f64 = undefined;
                if (companies.rate(&row, &out) == 0) return false;
                if (pass == 1) {
                    row[2..6].* = out[0..4].*;
                } else {
                    firms[i].key = out[4];
                    firms[i].largest = out[5];
                    firms[i].score = out[6];
                }
            }
        }
        rest = rest[n + 1 ..];
    }
    // Keep the newest 11 rows in place and leave this month's result in
    // slot 12 for the host snapshot. The next pass overwrites that slot.
    for (firms) |*f| std.mem.copyForwards(f64, f.history[0..44], f.history[4..48]);
    return true;
}

// Native tests skip the wasm32 pointer entry point. Import its ledgers explicitly.
test {
    _ = @import("companyGrowth.zig");
    _ = @import("reorganization.zig");
    _ = @import("commercePlan.zig");
    _ = @import("enterprise.zig");
    _ = @import("companyRights.zig");
    _ = @import("businessOffice.zig");
    _ = @import("clientServices.zig");
    _ = @import("services.zig");
    _ = @import("demography.zig");
    _ = @import("crossBorder.zig");
    _ = @import("industrialPolicy.zig");
    _ = @import("merchant.zig");
    _ = @import("residents.zig");
    _ = @import("regionalMaterials.zig");
    _ = @import("regionalOpening.zig");
    _ = @import("chain.zig");
    _ = @import("closing.zig");
    _ = @import("commerce.zig");
    _ = @import("companies.zig");
    _ = @import("conflicts.zig");
    _ = @import("contracts.zig");
    _ = @import("credit.zig");
    _ = @import("economy.zig");
    _ = @import("exports.zig");
    _ = @import("fiscal.zig");
    _ = @import("ground.zig");
    _ = @import("income.zig");
    _ = @import("institutions.zig");
    _ = @import("labor.zig");
    _ = @import("lines.zig");
    _ = @import("migration.zig");
    _ = @import("national.zig");
    _ = @import("observation.zig");
    _ = @import("orbitMonthly.zig");
    _ = @import("plots.zig");
    _ = @import("policies.zig");
    _ = @import("regional.zig");
    _ = @import("regionalFirms.zig");
    _ = @import("salvage.zig");
    _ = @import("sovereignty.zig");
}
