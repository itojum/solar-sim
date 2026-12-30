const std = @import("std");
const clamp = std.math.clamp;
const tau = 2 * std.math.pi;
const year = 365.2425;
// Numeric names are mapped to Japanese only when projecting a base.
// A disturbance name (31) comes from the satellite catalogue.
pub const Inputs = extern struct {
    kind: f64,
    seed: f64,
    lat: f64,
    lon: f64,
    cloud: f64,
    temp: f64,
    daylight: f64,
    habitat: f64,
    cooling: f64,
    period: f64,
    surface: f64,
    frequency: f64,
    loss: f64,
    warming: f64,
    au: f64,
    water: f64,
    oxygen: f64,
    nitrogen: f64,
    control: f64,
    decay: f64,
    exposure: f64,
    repair: f64,
    colony: f64,
    damage: f64,
    energy: f64,
    food: f64,
    production: f64,
    food_limit: f64,
    energy_limit: f64,
};
pub const Weather = extern struct {
    seed: f64,
    cloud: f64,
    temp: f64,
    daylight: f64,
    rain: f64,
    name: f64,
    damage: f64,
    energy: f64,
    food: f64,
    production: f64,
};
fn round(x: f64) f64 {
    return @floor(x + 0.5);
}
pub fn advance(x: Inputs, day: f64, season: f64) ?Weather {
    if (!(x.seed >= 0 and x.seed <= 4294967295 and @floor(x.seed) == x.seed and x.kind >= 0 and x.kind <= 17)) return null;
    var seed: u32 = @intFromFloat(x.seed);
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    const noise = @as(f64, @floatFromInt(seed)) / 4294967296;
    const heat = @as(f64, @floatFromInt(seed & 65535)) / 65536 - 0.5;
    const latitude = @sin(x.lat * std.math.pi / 180);
    const longitude = x.lon * std.math.pi / 180;
    var cloud = x.cloud;
    var temp = x.temp;
    var light: f64 = 1;
    var harvest: f64 = 1;
    var rain: f64 = 0;
    var damage = x.damage;
    var name: f64 = 0;
    var daylight = x.daylight;
    const kind: u32 = @intFromFloat(x.kind);
    switch (kind) {
        0 => { // ring and station
            cloud = 0;
            name = 1;
            temp = round(-25 + heat * 160);
        },
        1 => {
            cloud = clamp(0.74 * cloud + 0.13 + 0.62 * (noise - 0.5), 0, 1);
            temp = round(28 - 25 * (latitude * latitude) - 18 * season * latitude + 9 * heat - 4 * cloud + 0.7 * (x.habitat - 2));
            rain = clamp((cloud - 0.67) * 3, 0, 1);
            const storm = rain > 0.9 and heat > 0.25;
            name = if (storm) (if (temp <= 0) @as(f64, 2) else 3) else if (rain > 0) (if (temp <= 0) @as(f64, 4) else 5) else if (cloud > 0.45) 6 else if (cloud > 0.2) 7 else 8;
            light = 1.06 - 0.17 * cloud - 0.18 * rain;
            harvest = 1.05 - 0.07 * cloud - 0.19 * rain - @as(f64, if (temp > 37 or temp < -5) 0.1 else 0);
            if (storm) damage = @min(1, damage + 0.008);
        },
        2, 3 => {
            const sun = @cos(day * tau / @as(f64, if (kind == 2) 29.53 else 175.94) + longitude);
            cloud = 0;
            daylight = if (sun > 0) 1 else 0;
            name = if (sun > 0) 9 else 10;
            temp = round(if (kind == 2) -25 + 145 * sun else 130 + 300 * sun);
            light = if (sun > 0) 1.45 else 0.38;
        },
        4 => {
            const phase = day * tau / 6.387 + longitude;
            cloud = 0;
            temp = round(-231 + 7 * (@sin(day * tau / 90560 + 1.1) * latitude) + 3 * @cos(phase));
            name = if (temp < -233) 11 else 12;
            light = 0.95 + 0.05 * @cos(phase);
        },
        5 => {
            const summer = @cos(day * tau / 687) * latitude;
            cloud = clamp(cloud * 0.91 + 0.018 + 0.23 * (noise - 0.5) + @as(f64, if (heat > 0.496) 0.53 else 0), 0, 1);
            name = if (cloud > 0.64) 13 else if (cloud > 0.29) 14 else 15;
            temp = round(-61 - 32 * summer + 22 * heat + x.cooling * 3);
            light = 1 - 0.68 * cloud;
            if (cloud > 0.88) damage = @min(1, damage + 0.005);
        },
        6 => {
            cloud = clamp(cloud * 0.72 + 0.21 + 0.38 * (noise - 0.5), 0, 1);
            temp = round(44 + heat * 20 - x.cooling * 2);
            rain = clamp((cloud - 0.8) * 4, 0, 1);
            name = if (rain > 0) 16 else 17;
            light = 1 - 0.32 * cloud;
        },
        else => {
            if (x.period > 0) {
                const phase = day * tau / x.period + longitude;
                const sun = if (kind == 8) @cos(day * tau / 13 + 1.4 * @sin(phase)) else @cos(phase);
                temp = round(x.surface + sun * @as(f64, if (kind == 9) 2 else if (kind == 10) 4 else 12) + heat * 3);
                light = 0.89 + sun * 0.11;
                cloud = 0;
                daylight = if (sun > 0) 1 else 0;
                name = if (sun > 0) 9 else 10;
                if (x.frequency >= 0) {
                    if (noise < x.frequency and (kind != 11 or sun < 0)) {
                        name = 31;
                        light *= 1 - x.loss;
                        if (kind == 12 and noise < 0.004) damage = @min(1, damage + 0.045);
                    }
                } else switch (kind) {
                    9 => {
                        cloud = clamp(0.98 * noise + 0.25, 0, 1);
                        rain = clamp((noise - 0.95) * 18, 0, 1);
                        name = if (rain > 0) 18 else 19;
                        light = 1 - 0.33 * cloud;
                    },
                    10 => name = if (noise > 0.95) 20 else 11,
                    13 => {
                        name = if (noise > 0.94) 21 else 22;
                        if (noise > 0.995) damage = @min(1, damage + 0.06);
                        light = if (noise > 0.94) 0.6 else 1;
                    },
                    14 => if (noise > 0.89) {
                        name = 23;
                        light *= 0.68;
                        if (noise > 0.996) damage = @min(1, damage + 0.04);
                    },
                    15 => if (noise > 0.84) {
                        name = 24;
                        light *= 0.91;
                    },
                    16 => name = if (sun > 0) 26 else 27,
                    else => if (kind == 17 and noise > 0.9) {
                        name = 25;
                    },
                }
            }
        },
    }
    if (x.warming >= 0) {
        const warmth = @min(45, x.warming / @max(0.2, x.au * x.au));
        const vapour = @min(0.25, x.water * 1e-5, @sqrt(x.oxygen + x.nitrogen));
        temp += round(warmth);
        cloud = @min(1, cloud + vapour);
        if (vapour > 0.08 and temp > 0) {
            rain = clamp(vapour * 2, 0, 1);
            name = 28;
        }
        harvest *= 1 + @min(0.2, warmth * 0.004 + vapour * 0.2);
    }
    harvest *= 1 + 0.025 * x.control;
    if (x.decay == 2) {
        const thermal = @max(0, @abs(temp - 15) - 90) * 0.00007;
        damage = @min(1, damage + (x.exposure + thermal) / year);
    } else if (x.decay == 1) {
        damage = @min(1, damage + 1.0 / (40 * year));
    } else if (damage > 0 and x.repair > 0) {
        const work = if (x.colony != 0) 1 + 2 * damage else 1;
        damage = @max(0, damage - 0.001 * work * x.repair);
    }
    const energy = @min(x.energy * (light - 1), x.energy_limit - x.energy);
    const food = @min(x.food * (harvest - 1), x.food_limit - x.food);
    return .{ .seed = @floatFromInt(seed), .cloud = cloud, .temp = temp, .daylight = daylight, .rain = rain, .name = name, .damage = damage, .energy = energy, .food = food, .production = x.production + energy + food };
}
