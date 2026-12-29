// The sample dashboard: the mod's own page, drawn from made-up figures.
import { dashboardHtml } from '../../hooks/dashboard'
import type { DashboardSnapshot } from '../../hooks/dashboard'
import { guardReads, others } from './draws'
import type { At } from './draws'
import { Session } from './session'

export function sampleDashboard(at: At, version: string): string {
  const s = new Session(at.now, at.zone)
  const day = (back: number) => new Date((at.now - back * 86400) * 1000).toISOString().slice(0, 10)
  const costs = [6.1, 14.8, 11.2, 0, 1.4, 9.7, 18.3, 12.9, 15.5, 8.2, 0, 0, 10.6, 13.1]
  // Re-reads of an idle conversation of about 200k tokens, at $0.20 a million.
  const warms = [1, 2, 0, 0, 0, 2, 1, 0, 2, 1, 0, 0, 1, 2]
  const snapshot: DashboardSnapshot = {
    nowSeconds: at.now, utcOffsetMinutes: at.zone(at.now), version, payload: s.payload(), showAccount: false,
    sessions: [
      { entry: { id: 'a', at: at.now * 1000, state: 'idle', since: (at.now - 40) * 1000, ctx: 15, cacheUntil: at.now + 3560, model: 'Opus 5.6', effort: 'high' }, mine: true },
      ...others(at).map(entry => ({ entry, mine: false })),
    ],
    ledger: costs.flatMap((cost, back) => (cost ? [{ key: `d:${day(back)}:a`, value: {
      cost, turns: Math.round(cost * 4.6), tools: Math.round(cost * 21), colds: [1, 3, 2, 0, 0, 1, 4, 2, 2, 1, 0, 0, 1, 2][back], agents: Math.round(cost / 3), warms: warms[back]!, warmCost: warms[back]! * 0.04 } }] : [])),
    guard: { rules: guardReads().map(text => ({ text, inForce: false })), why: ['Nothing in force: 69% of the 5-hour window is left.'], on: true, simulated: false, errors: [],
      keepWarm: 'keep-warm: after 45m idle, up to 2 times, 50k+ context, 0 so far' },
  }
  return dashboardHtml(snapshot)
}
