// Standalone diagnostic pass. It must never share a process with the
// paired performance benchmark. Measure only work inside closeMonth,
// plus the separate advance calculation on intervening days.
import { build } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const catalog = {
  index: {
    other: 'closeMonth'
  },
  market: {
    opening: 'openProductionMonth'
  },
  accounts: {
    accounts: 'closeAccounts',
    production: 'productionMonth'
  },
  products: {
    orders: 'forecast',
    production: 'manufacture'
  },
  planning: {
    trend: 'forecastUse'
  },
  demandHistory: {
    advance: 'planDemand'
  },
  labor: {
    employment: 'renewShifts recruit'
  },
  credit: {
    credit: 'creditMonth',
    funding: 'fundUntilPayment coverInventoryPayroll advanceCargo financePurchase',
    rating: 'turnoverLimit',
    investment: 'proposal commitExpansion'
  },
  industrialPolicy: {
    factory: 'reviewFactories',
    investment: 'developFactories reinvestRegion reinvest'
  },
  sales: {
    factory: 'sellOutput'
  },
  business: {
    wages: 'settleCash'
  },
  subsidies: {
    subsidy: 'allocateSubsidies'
  },
  services: {
    services: 'networkServices reviewServices'
  },
  invoices: {
    services: 'settleMerchants remit'
  },
  households: {
    demand: 'prepareHouseholds ordersFor',
    households: 'settleHouseholds'
  },
  housing: {
    households: 'settleHousing'
  },
  institutions: {
    institutions: 'institutions'
  },
  commerce: {
    trade: 'commerce',
    shipping: 'shipOrder planLoads makeContract'
  },
  lines: {
    contracts: 'reviewLines'
  },
  exports: {
    exports: 'surveyExports'
  },
  warehouse: {
    exports: 'buyForExport'
  },
  sovereignty: {
    accounts: 'updateBilateralTrade',
    politics: 'reviewSovereignty dissolveStates'
  },
  salvage: {
    investment: 'reviewSalvage'
  },
  budget: {
    fiscal: 'closeBudget'
  },
  nationalAccounts: {
    fiscal: 'auditBudgets'
  },
  closeAllPlots: {
    firms: 'closeAllPlots'
  },
  companies: {
    firms: 'closeCompanies'
  },
  cycle: {
    firms: 'closeCycles'
  },
  companyContracts: {
    contracts: 'reviewContracts'
  },
  incomeAssets: {
    firms: 'closeIncomeAccounts'
  },
  migration: {
    migration: 'migrate'
  },
  station: {
    migration: 'serveStations'
  },
  orbitalColony: {
    colonies: 'planColonies'
  },
  demography: {
    population: 'closeDemography'
  },
  observation: {
    policy: 'observeEconomy'
  },
  tariff: {
    policy: 'reviewPolicies'
  },
  politics: {
    politics: 'conflicts generations'
  }
}

function instrument(code, file, groups) {
  for (const [group, names] of Object.entries(groups)) {
    for (const name of names.split(' ')) {
      const at = code.indexOf('function ' + name + '(')
      if (at < 0) throw Error(file + ': missing ' + name)
      const start = code.indexOf(' {\n', at) + 3
      const end = code.indexOf('\n}', start)
      if (start < 3 || end < start || code.slice(at, start).includes('\n}'))
        throw Error(file + ': invalid boundary ' + name)
      code = code.slice(0, start) +
        "  globalThis.enterMonthPart('" + group + "', '" + name + "')\n  try {\n" +
        code.slice(start, end) +
        '\n  } finally { globalThis.exitMonthPart() }' + code.slice(end)
    }
  }
  return code
}

const outDir = await mkdtemp(resolve('node_modules/.month-'))
try {
  const seen = new Set()
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    plugins: [{
      name: 'monthly-work',
      enforce: 'pre',
      transform(code, id) {
        const file = id.match(/\/src\/sim\/(\w+)\.ts$/)?.[1]
        if (!Object.hasOwn(catalog, file)) return
        seen.add(file)
        return instrument(code, file, catalog[file])
      },
    }],
    build: {
      ssr: 'src/sim/index.ts',
      outDir,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
    },
  })
  for (const key of Object.keys(catalog))
    if (!seen.has(key)) throw Error('missing module ' + key)

  const stack = []
  const totals = new Map()
  let enabled = false, skipped = 0
  globalThis.enterMonthPart = (group, name) => {
    if (!enabled || (!stack.length && name !== 'closeMonth' && name !== 'planDemand')) {
      skipped++
      return
    }
    let row = totals.get(name)
    if (!row) {
      row = { group, name, calls: 0, ownUs: 0 }
      totals.set(name, row)
    }
    row.calls++
    stack.push({ row, nested: 0, start: process.cpuUsage() })
  }
  globalThis.exitMonthPart = () => {
    if (skipped) { skipped--; return }
    const { row, nested, start } = stack.pop()
    const { user, system } = process.cpuUsage(start)
    const us = user + system
    row.ownUs += us - nested
    if (stack.length) stack.at(-1).nested += us
  }
  const { createWorld, step } = await import(pathToFileURL(resolve(outDir, 'sim.mjs')).href)
  for (const seed of [2026, 0, 1, 3]) {
    const world = createWorld(seed)
    for (let i = 0; i < 360; i++) step(world)
    totals.clear()
    enabled = true
    for (let i = 0; i < 1080; i++) step(world)
    enabled = false
    if (stack.length || skipped || totals.get('closeMonth')?.calls !== 36)
      throw Error('bad interval accounting')
    console.log('work', JSON.stringify({ seed, rows: [...totals.values()] }))
  }
} finally {
  await rm(outDir, { recursive: true, force: true })
}
