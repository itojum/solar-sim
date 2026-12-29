// Keep the order of operations shared by facilities, factories and public works.
pub fn workRate(force: f64, unemployment: f64, vacancy: f64, wage: f64, capital: f64, coverage: f64) f64 {
    const scarcity = if (force != 0) @max(0, 1 - unemployment / 0.02) else 0;
    const tightness = scarcity * (0.3 + 0.7 * @min(1, vacancy / 0.15));
    const scale = @max(1, wage * @max(1, force));
    const support = capital / (capital + scale * 0.3);
    return (1 - 0.4 * tightness) * (1 + 0.35 * support) * (0.8 + 0.2 * coverage);
}
