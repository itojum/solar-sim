pub const Frontier = extern struct {
    domestic: f64,
    war: f64,
    subject: f64,
    trust: f64,
    pub fn open(f: Frontier) bool {
        return f.domestic != 0 or (f.war == 0 and (f.subject != 0 or f.trust >= -15));
    }
};
pub const Site = extern struct {
    frontier: Frontier,
    blockade: f64,
    abandoned: f64,
    evacuating: f64,
    pub fn open(s: Site) bool {
        return s.blockade == 0 and s.abandoned == 0 and s.evacuating == 0 and s.frontier.open();
    }
};

test "sanctions stop trade below -15, war overrides the subject exception" {
    const std = @import("std");
    var f = Frontier{ .domestic = 0, .war = 0, .subject = 0, .trust = -15 };
    try std.testing.expect(f.open());
    f.trust = -16;
    try std.testing.expect(!f.open());
    f.subject = 1;
    try std.testing.expect(f.open());
    f.war = 1;
    try std.testing.expect(!f.open());
    f.domestic = 1;
    try std.testing.expect(f.open());
}
