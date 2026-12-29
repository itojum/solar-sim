const std = @import("std");
const Goods = [40]f64;
const Prices = extern struct {
    annual: f64,
    wear: f64,
    count: f64,
    research: f64,
    trade: f64,
    infrastructure: f64,
    housing: f64,
    sector: Goods,
    service_sector: [8]f64,
    output: Goods,
    input: Goods,
    services: [8]f64,
};
const Aggregate = extern struct {
    knowledge: f64,
    services: f64,
    sectors: [12]f64,
    operating: f64,
    commercial: f64,
    payroll: f64,
    cash_pay: f64,
    inventory: f64,
    investment: f64,
    procurement: f64,
    wear: f64,
    loss: f64,
    receivables: f64,
    surplus: f64,
};
const Site = extern struct {
    country: f64,
    body: f64,
    shops: f64,
    lots: f64,
    services: f64,
    payroll: f64,
    research: f64,
    cpi: f64,
    housing: f64,
    clients: f64,
    office_sales: f64,
    office_purchases: f64,
    office_output: f64,
    office_input: f64,
    public_units: f64,
    public_cost: f64,
    units: f64,
    home_food: f64,
    public: f64,
    private: f64,
    pending: f64,
    legacy: f64,
    depreciation: f64,
    lab: f64,
    common: f64,
    university: f64,
    tuition: f64,
    office: f64,
    office_cost: f64,
    knowledge: f64,
    service_value: f64,
    sectors: [12]f64,
    price_address: f64,
    stock_address: f64,
};
const Shop = extern struct { value: f64, payroll: f64, profit: f64, request: f64 };
const Good = extern struct { made: f64, used: f64, price: f64, held: f64, opening: f64, spoiled: f64, unpaid: f64, grade: f64, quality: f64, shop: f64 };
const Lot = extern struct { product: f64, item: f64, units: f64 };
const Service = extern struct { served: f64, imported: f64, exported: f64, price: f64, quality: f64, income: f64, sales: f64, supplied: f64, received: f64, cost: f64, shop: f64 };
fn take(comptime T: type, rest: *[]f64, n: f64) ?[]T {
    const width = @sizeOf(T) / 8;
    if (!(n >= 0 and n <= @as(f64, @floatFromInt(rest.len / width)) and n == @floor(n))) return null;
    const len: usize = @intFromFloat(n);
    const result: []T = @ptrCast(rest.*[0 .. len * width]);
    rest.* = rest.*[len * width ..];
    return result;
}
fn valid(v: f64, n: usize) bool {
    return v >= 0 and v < @as(f64, @floatFromInt(n)) and @floor(v) == v;
}
fn post(shops: []Shop, id: f64, delta: f64) void {
    if (id >= 0) shops[@intFromFloat(id)].value += delta;
}
pub fn reconcile(data: []f64) bool {
    var rest = data;
    const p = &(take(Prices, &rest, 1) orelse return false)[0];
    const totals = take(Aggregate, &rest, p.count) orelse return false;
    for (p.sector) |v| if (!valid(v, 12)) return false;
    for (p.service_sector) |v| if (!valid(v, 12)) return false;
    while (rest.len > 0) {
        const s = &(take(Site, &rest, 1) orelse return false)[0];
        if (!valid(s.country, totals.len) or !valid(s.body, totals.len)) return false;
        const a = &totals[@intFromFloat(s.country)];
        const body = &totals[@intFromFloat(s.body)];
        const shops = take(Shop, &rest, s.shops) orelse return false;
        const goods = take(Good, &rest, 40) orelse return false;
        if (s.price_address != 0) {
            const price = @import("state.zig").row(s.price_address) orelse return false;
            for (goods, price) |*g, v| g.price = v;
        }
        if (s.stock_address != 0) {
            const stock = @import("state.zig").row(s.stock_address) orelse return false;
            // Dock-held parts are accounted for separately from the plant.
            for (goods[5..], stock[5..]) |*g, v| g.held += v;
        }
        const lots = take(Lot, &rest, s.lots) orelse return false;
        if (s.services != 0 and s.services != 8) return false;
        const services = take(Service, &rest, s.services) orelse return false;
        for ([_]f64{ s.lab, s.common, s.university, s.office }) |id| if (id != -1 and !valid(id, shops.len)) return false;
        for (goods) |g| if (g.shop != -1 and !valid(g.shop, shops.len)) return false;
        for (shops) |x| {
            a.payroll += x.payroll * p.annual;
            a.commercial += x.profit * p.annual;
        }
        a.cash_pay += s.payroll * p.annual;
        var consumed: Goods = @splat(0);
        var knowledge: f64 = 0;
        var service: f64 = 0;
        const v = &s.sectors;
        v.* = @splat(0);
        for (lots) |l| {
            if (!valid(l.item, 40) or !valid(l.product, 40)) return false;
            const item: usize = @intFromFloat(l.item);
            const product: usize = @intFromFloat(l.product);
            const g = goods[item];
            consumed[item] += l.units;
            v[@intFromFloat(p.sector[product])] -= l.units * g.grade * p.input[item];
            post(shops, goods[product].shop, -l.units * g.price);
        }
        var output = s.housing + s.research - s.clients + s.public_cost + s.office_sales - s.office_purchases;
        for (goods, 0..) |g, i| {
            if (g.made != 0) {
                v[@intFromFloat(p.sector[i])] += g.made * g.quality * p.output[i];
                post(shops, g.shop, (g.made - (if (i == 3) s.home_food else 0)) * g.price);
            }
            const remaining = g.used - consumed[i];
            if (remaining != 0) {
                const education = i == 2 or i == 24;
                const sector: usize = if (education) 8 else 11;
                v[sector] -= remaining * g.grade * p.input[i];
                if (education) knowledge -= remaining * g.price;
                post(shops, if (education) s.lab else s.common, -remaining * g.price);
            }
            a.inventory += (g.held - g.opening) * g.price * p.annual;
            a.loss += g.spoiled * g.price * p.annual;
            a.receivables += g.unpaid * g.price * p.annual;
            output += (g.made - g.used) * g.price;
        }
        for (services, 0..) |m, i| {
            if (m.shop != -1 and !valid(m.shop, shops.len)) return false;
            const sector: usize = @intFromFloat(p.service_sector[i]);
            v[sector] += m.supplied * p.services[i];
            v[3] -= m.received * p.services[i];
            v[sector] += (m.served - m.imported + m.exported) * m.quality * p.services[i];
            const receipts = (m.served - m.imported) * m.price + m.income + m.sales;
            if (sector == 6 or sector == 8 or sector == 9) knowledge += receipts - m.cost else service += receipts - m.cost;
            post(shops, m.shop, receipts);
            output += receipts;
        }
        knowledge += s.research;
        s.knowledge = knowledge * p.annual;
        s.service_value = (service + knowledge + s.housing + s.office_sales - s.office_cost) * p.annual;
        v[8] += p.research * s.research * 100 / s.cpi;
        post(shops, s.lab, s.research - s.tuition);
        post(shops, s.university, s.tuition);
        v[5] += s.office_output * p.trade;
        v[3] -= s.office_input * p.trade;
        for (shops) |*x| x.value -= x.request;
        post(shops, s.office, s.office_sales);
        v[11] += s.public_units * p.infrastructure;
        v[5] += s.units * p.housing;
        a.operating += output * p.annual;
        for (v) |*x| x.* *= p.annual;
        for ([_]*Aggregate{ a, body }) |t| {
            t.knowledge += s.knowledge;
            t.services += s.service_value;
            for (v, 0..) |x, j| t.sectors[j] += x;
        }
        a.procurement += s.public * p.annual;
        a.investment += s.private * p.annual;
        a.investment += s.pending * p.annual;
        if (p.wear != 0) a.wear += (s.legacy + s.depreciation) * p.annual;
    }
    for (totals) |*a| a.surplus = a.operating - a.payroll - a.wear;
    return true;
}
