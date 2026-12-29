// One daily pass over inhabited settlements after the consumption of
// emergency rations. No other settlement can change this day's losses.
const std = @import("std");
const Row = extern struct {
    city: f64,
    colony: f64,
    coverage: f64,
    water: f64,
    power: f64,
    food: f64,
    oxygen: f64,
    water_need: f64,
    power_need: f64,
    food_need: f64,
    industrial: f64,
    population: f64,
    growth: f64,
    births: f64,
    deaths: f64,
    war: f64,
};
fn shortage(deficit: f64, demand: f64) f64 {
    return if (deficit > 0) @min(1, deficit / @max(1e-9, demand)) else 0;
}
fn update(row: Row) [10]f64 {
    const water = shortage(row.water, row.water_need);
    const power = shortage(row.power, row.power_need);
    const food = shortage(row.food, row.food_need);
    const oxygen = 0.25 * (1 - row.oxygen);
    const hungry = water + power + food + oxygen;
    const provision = std.math.clamp(if (row.coverage < 0) 1 else row.coverage, 0, 1);
    const exposure = if (row.city != 0) 1 - 0.5 * provision else 1;
    const total = water + exposure * (power + food) + oxygen;
    const worst = @max(water, exposure * power, exposure * food, oxygen);
    const rate: f64 = if (row.colony != 0) 0.00047 else 0.00016;
    const emergency = if (hungry > 0) rate * (worst + 0.5 * (total - worst)) else 0;
    const today = @max(0, 1 - hungry / 3);
    const coverage = if (row.coverage < 0) today else row.coverage + (today - row.coverage) / 30;
    const population = @max(0, row.population + row.growth - emergency * row.population);
    const loss = @max(0, row.population + row.births - population);
    const ordinary = @min(loss, row.deaths);
    const war = @min(loss - ordinary, row.war);
    return .{ population, coverage, hungry + row.industrial, ordinary, war, loss - ordinary - war, water, exposure * power, exposure * food, oxygen };
}
var rows: [256]Row = undefined;
var results: [256][10]f64 = undefined;
export fn censusRows() *[256]Row {
    return &rows;
}
export fn census(count: usize) ?*[256][10]f64 {
    if (count > rows.len) return null;
    for (rows[0..count], 0..) |row, i| {
        results[i] = update(row);
        for (results[i]) |value| if (!std.math.isFinite(value)) return null;
    }
    return &results;
}
test "one shortage cannot double count overlapping causes of death" {
    var row = std.mem.zeroes(Row);
    row.population = 100000;
    row.oxygen = 1;
    row.coverage = 1;
    row.water = 1;
    row.food = 1;
    row.city = 1;
    const r = update(row);
    try std.testing.expectEqual(@as(f64, 99980), r[0]);
    try std.testing.expectEqual(@as(f64, 20), r[5]);
    try std.testing.expect(census(257) == null);
}
