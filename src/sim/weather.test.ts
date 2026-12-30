import { expect, it, vi } from "vitest";
import { START_DAY, YEAR } from "./core";
import type { Base } from "./types";
import { localWeather, weather } from "./weather";

function site(bodyId: string, lat: number) {
  return {
    bodyId,
    kind: "city",
    weather: localWeather("city", 0, [lat, 20]),
    climateSeed: 1729,
    damage: 0,
    cooling: 0,
    normalFood: 1,
    normalEnergy: 1,
    normalProduction: 2,
    stock: { energy: 0 },
  } as Base;
}

it("retains exact local temperatures when coordinates share a slot and dates repeat", () => {
  const tau = Math.PI * 2;
  const earth = site("earth", 0),
    mars = site("mars", 0);
  for (const day of [START_DAY, START_DAY + 171, START_DAY]) {
    for (const lat of [37.501, 37.599, 37.501, -90, 0, 90]) {
      earth.weather.lat = mars.weather.lat = lat;
      weather(earth, day);
      weather(mars, day);
      const latitude = Math.sin((lat * Math.PI) / 180);
      const season = Math.cos(((day - START_DAY - 14) * tau) / YEAR);
      const heat = (earth.climateSeed & 65535) / 65536 - 0.5;
      expect(mars.climateSeed).toBe(earth.climateSeed);
      expect(earth.weather.temp).toBe(
        Math.round(
          28 -
            25 * latitude ** 2 -
            18 * season * latitude +
            9 * heat -
            4 * earth.weather.cloud +
            0.7 * -2,
        ),
      );
      expect(mars.weather.temp).toBe(
        Math.round(
          -61 - 32 * (Math.cos((day * tau) / 687) * latitude) + 22 * heat,
        ),
      );
    }
  }
});

it("shares the Mars season within a day and reuses unchanged latitudes across days", () => {
  const a = site("mars", 17.123456),
    b = site("mars", -39.876543);
  weather(site("mars", 0), START_DAY + 109);
  const sin = vi.spyOn(Math, "sin");
  const cos = vi.spyOn(Math, "cos");
  try {
    for (const day of [START_DAY + 110, START_DAY + 111]) {
      weather(a, day);
      weather(b, day);
    }
    expect(sin.mock.calls.length).toBeLessThanOrEqual(2);
    expect(cos).toHaveBeenCalledTimes(2);
  } finally {
    sin.mockRestore();
    cos.mockRestore();
  }
});
