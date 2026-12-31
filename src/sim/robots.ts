import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { maxEfficiency } from '../data/efficiency'
import { betweenRatio } from './automation'
import { methodAutomation } from './methods'
import type { Base, Business } from './types'

// One unit of product 26 is a work cell of about three arms, some 350,000 Cr
// at the reference price. Running two shifts it covers five full-time posts.
export const postsPerRobot = 5
// Wear per closing, about eight years of service.
export const robotWear = 0.01
// Owners want the purchase price back in wages within four years.
const payback = 48
// Fraction of the unfilled posts equipped per closing. A line is refitted one
// section at a time, and a brief gap in recruitment is not worth a robot.
const pace = 1 / 24

// More cells of the installed generation take over further routine tasks, but
// not those that need the abilities of the next one. The limit is therefore
// halfway to the staffing of the next generation.
const limits = new Map<string, number[]>()
export function robotLimit(name: string, level: number) {
  if (level < 2 || level >= maxEfficiency) return 0
  let row = limits.get(name)
  if (!row) limits.set(name, (row = []))
  let limit = row[level]
  if (limit === undefined) {
    limit = 1 - betweenRatio(name, level + 0.5) / betweenRatio(name, level)
    row[level] = limit
  }
  return limit
}

// Robots keep their own hours, so they stand in for more people when shifts
// are short.
export const robotStaff = (hours?: number) => (postsPerRobot * 40) / (hours || 40)
const staffPerRobot = (x: Business) => robotStaff(jobFields.hours(x))

// Fraction of the posts of a workplace covered by its robots.
export function robotShare(
  b: Base,
  name: string,
  x: Business,
  posts: number,
): number {
  if (!x.robots || !(posts > 0)) return 0
  return Math.min(
    robotLimit(name, methodAutomation(b, name, 1)),
    (x.robots.units * staffPerRobot(x)) / posts,
  )
}

// Units a workplace would install this period at a price it can earn back.
export function robotOrder(b: Base, name: string, x: Business) {
  const posts = jobFields.openings(x), staff = jobFields.workers(x)
  if (!posts || staff === undefined || x.arrears || !jobFields.wage(x)) return 0
  // No vacancy and no existing cells to replace.
  if (!x.robots && staff >= posts) return 0
  return robotDemand(robotLimit(name, methodAutomation(b, name, 1)), posts, staff, staffPerRobot(x),
    x.robots?.units ?? 0, x.robots?.share ?? 0)
}

export function robotDemand(
  limit: number, openings: number, workers: number,
  staff: number, units: number, share: number,
) {
  if (!limit) return 0
  const posts = openings / (1 - share)
  const room = (posts * limit) / staff - units
  const missing = Math.max(0, openings - workers) / staff
  return Math.max(0, Math.min(room, missing * pace) + units * robotWear)
}
// An empty post costs the firm what its staff earn for it beyond supplies,
// which exceeds the wage in a business that turns customers away.
export function robotWorth(x: Business) {
  return robotValue(staffPerRobot(x), jobFields.workers(x) ?? 0, jobFields.wage(x) ?? 0,
    jobFields.payroll(x) ?? 0, branchFacts.profit(x))
}

export function robotValue(
  staff: number, workers: number, wage: number, payroll: number, profit: number,
) {
  const earned = workers ? (profit + payroll) / workers : 0
  return staff * Math.max(wage, earned) * payback
}

export function installRobots(x: Business, units: number, value: number) {
  if (!(units > 0)) return
  const r = (x.robots ??= { units: 0, value: 0, share: 0 })
  r.units += units
  r.value += value
}

// Returns the book value lost to age, poor upkeep, damage or closure.
export function wearRobots(x: Business, wear: number, shock: number) {
  const r = x.robots
  if (!r) return 0
  const left = jobFields.state(x) === '閉鎖' ? 0 : (1 - shock) * (1 - robotWear * wear)
  const lost = r.value * (1 - left)
  r.units *= left
  r.value *= left
  if (r.units < 1e-6) x.robots = undefined
  return lost
}
