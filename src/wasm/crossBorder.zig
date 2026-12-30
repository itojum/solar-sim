const std = @import("std");

// Creditors cannot spend another port's repayments until all ports have
// paid their own bills. Balance sheets are shared by all claims on a firm.
const Account = extern struct { cash: f64, cost: f64, profit: f64, losses: f64, changed: f64 };
const Pair = extern struct { repaid: f64, public_loss: f64, loss: f64 };
const Claim = extern struct { pair: f64, account: f64, business: f64, loan: f64, active: f64, due: f64, balance: f64, paid: f64, keep: f64 };
fn index(v: f64, n: usize) ?usize {
    if (!(v >= 0 and @floor(v) == v and v < @as(f64, @floatFromInt(n)))) return null;
    return @intFromFloat(v);
}

pub fn close(data: []f64) bool {
    if (data.len < 3) return false;
    const day = data[0];
    const n = index(data[1], 1 + (data.len - 3) / 5) orelse return false;
    const accounts: []Account = @ptrCast(data[3..][0 .. n * 5]);
    var rest = data[3 + 5 * n ..];
    const m = index(data[2], 1 + rest.len / 3) orelse return false;
    const pairs: []Pair = @ptrCast(rest[0 .. 3 * m]);
    rest = rest[3 * m ..];
    if (rest.len % 9 != 0) return false;
    const claims: []Claim = @ptrCast(rest);
    for (claims) |*d| {
        const p = &pairs[index(d.pair, m) orelse return false];
        if (d.paid != 0) {
            const a = &accounts[index(d.account, n) orelse return false];
            a.cash += d.paid;
            p.repaid += d.paid;
        }
        d.keep = 0;
        if (d.balance == 0) continue;
        if (d.active != 0 and day < d.due + 270) {
            d.keep = 1;
            continue;
        }
        if (d.loan != 0) {
            p.public_loss += d.balance;
            continue;
        }
        p.loss += d.balance;
        if (d.business < 0) continue;
        const a = &accounts[index(d.business, n) orelse return false];
        a.cost += d.balance;
        if (a.profit >= 0 and a.profit < d.balance) a.losses += 1;
        a.profit -= d.balance;
        a.changed = 1;
    }
    return true;
}

test "default follows a partial payment and a profitable firm crosses zero once" {
    var rows = [_]f64{ 300, 1, 1, 10, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 30, 6, 1, 0, 0, 0, 0, 0, 1, 29, 9, 0, 0, 0, 0, -1, 1, 1, 31, 20, 3, 0 };
    try std.testing.expect(close(&rows));
    try std.testing.expect(rows[3] == 14 and rows[5] == -10 and rows[6] == 1 and rows[8] == 4 and rows[10] == 15 and rows[37] == 1);
    try std.testing.expect(!close(rows[0 .. rows.len - 1]));
}
