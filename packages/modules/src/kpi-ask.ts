// "Ask your numbers": plain questions answered straight from the scorecard, with no outside service.
// It matches the question's words to a fixed set of answers; anything it can't place gets the list of what it can answer.
import type { Row } from '@tb/core'
import { getRows, refLabel, moneyCompact } from '@tb/core'
import { impactOf, readingsOf, trendOf, dueOf, breakdownOf, goalProgress } from './kpi'

export type AnswerItem = { label: string; detail: string; to?: string; tone?: 'good' | 'warn' | 'bad' }
export type Answer = { text: string; items: AnswerItem[]; topic: string }

export const SUGGESTED = [
  'What is off track?',
  'What got worse since last time?',
  'What will miss next month?',
  'What are the misses costing us?',
  'Which numbers are late?',
  'Who has the most misses?',
  'Which part pulled revenue down?',
  'How is gross margin doing?',
]

const fmt = (k: Row, v: number) => (String(k.unit).startsWith('₹') ? `₹${Number(v).toLocaleString('en-IN')}${String(k.unit).slice(1)}` : `${Number(v).toLocaleString('en-IN')}${k.unit ? (k.unit === '%' ? '%' : ' ' + k.unit) : ''}`)
const to = (k: Row) => `/m/kpi/p/explore?k=${k.id}`
const tone = (s: string) => (s === 'On Track' ? 'good' : s === 'At Risk' ? 'warn' : 'bad') as AnswerItem['tone']
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9₹% ]+/g, ' ').replace(/\s+/g, ' ').trim()
const has = (q: string, ...words: string[]) => words.some((w) => q.includes(w))
const list = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Find a metric or a person named in the question: the longest name that matches wins, then the most words in common. */
function named<T extends Row>(q: string, rows: T[], key: string): T | undefined {
  const exact = rows.filter((r) => q.includes(norm(String(r[key])))).sort((a, b) => String(b[key]).length - String(a[key]).length)[0]
  if (exact) return exact
  const words = new Set(q.split(' ').filter((w) => w.length > 3))
  let best: T | undefined, score = 0
  for (const r of rows) {
    const s = norm(String(r[key])).split(' ').filter((w) => w.length > 3 && words.has(w)).length
    if (s > score) { score = s; best = r }
  }
  return best
}

export function ask(question: string): Answer {
  const q = norm(question)
  const ks = getRows('kpis'), rd = getRows('kpiReadings'), sp = getRows('kpiSplits'), gs = getRows('kpiGoals'), emps = getRows('employees')
  const off = ks.filter((k) => k.status !== 'On Track').sort((a, b) => +a.attainment - +b.attainment)
  const row = (k: Row, detail?: string): AnswerItem => ({ label: k.name, detail: detail ?? `${fmt(k, +k.actual)} against ${fmt(k, +k.target)}, ${k.attainment}% of goal`, to: to(k), tone: tone(k.status) })

  if (!q) return help()

  // a part (region, line, branch) that moved a metric
  const split = ks.filter((x) => sp.some((s) => s.kpi === x.id))
  const splitWord = /\b(regions?|branch(es)?|lines?|parts?|pulled|dragged|segments?|areas?|split)\b/.test(q)
  if (splitWord || /\bby\b/.test(q)) {
    const k = named(q, split, 'name') ?? (splitWord ? split[0] : undefined)
    const bd = k ? breakdownOf(k, sp) : null
    if (k && bd) {
      const w = bd.worst, b = bd.best
      return {
        topic: 'breakdown',
        text: w ? `${w.segment} moved ${k.name} the wrong way most, ${w.change! > 0 ? 'up' : 'down'} ${fmt(k, Math.abs(w.change!))} since last month.${b ? ` ${b.segment} improved most.` : ''}` : `No ${bd.by.toLowerCase()} moved ${k.name} the wrong way since last month.`,
        items: bd.rows.map((x) => ({ label: x.segment, detail: `${fmt(k, x.value)}${x.change !== null ? `, ${x.change > 0 ? '+' : ''}${x.change} since last month` : ''}`, to: to(k), tone: x === w ? 'bad' : x === b ? 'good' : undefined })),
      }
    }
  }
  // late numbers
  if (has(q, 'late', 'due', 'not entered', 'missing number', 'update')) {
    const late = ks.map((k) => ({ k, d: dueOf(k, rd) })).filter((x) => x.d && x.d.late > 0).sort((a, b) => b.d!.late - a.d!.late)
    return { topic: 'late', text: late.length ? `${list(late.length, 'number')} ${late.length === 1 ? 'is' : 'are'} late.` : 'Every number is up to date.', items: late.map(({ k, d }) => ({ label: k.name, detail: `${list(d!.late, 'day')} late, owned by ${refLabel('employees', k.owner)}`, to: '/m/kpi?enter=1', tone: 'warn' })) }
  }
  // money
  if (has(q, 'cost', 'money', 'rupee', 'losing', 'lose', 'lakh', 'worth')) {
    const ms = ks.map((k) => ({ k, i: impactOf(k, ks) })).filter((x) => x.i && x.i.amount > 0).sort((a, b) => b.i!.amount - a.i!.amount)
    const total = ms.reduce((a, x) => a + x.i!.amount, 0)
    return { topic: 'cost', text: ms.length ? `The misses cost about ${moneyCompact(total)} a month, mostly ${ms[0].k.name}.` : 'No miss is costing money right now.', items: ms.map(({ k, i }) => ({ label: k.name, detail: `${moneyCompact(i!.amount)} ${i!.text}`, to: to(k), tone: 'bad' })) }
  }
  // next month
  if (has(q, 'next month', 'will miss', 'forecast', 'going to', 'predict', 'slip')) {
    const risk = ks.map((k) => ({ k, t: trendOf(k, readingsOf(k.id, rd)) })).filter((x) => x.t && !x.t.hitsNext).sort((a, b) => +a.k.attainment - +b.k.attainment)
    const fresh = risk.filter((x) => x.k.status === 'On Track')
    return { topic: 'forecast', text: risk.length ? `At the current pace ${list(risk.length, 'metric')} will be short of goal next month${fresh.length ? `, including ${fresh.length} on track today` : ''}.` : 'At the current pace every metric is on goal next month.', items: risk.map(({ k, t }) => row(k, `about ${fmt(k, Math.round(t!.next[0] * 10) / 10)} next month against ${fmt(k, +k.target)}${k.status === 'On Track' ? ', on track today' : ''}`)) }
  }
  // worse
  if (has(q, 'worse', 'dropped', 'drop', 'fell', 'declin', 'down')) {
    const worse = ks.filter((k) => (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) < 0).sort((a, b) => +a.attainment - +b.attainment)
    return { topic: 'worse', text: worse.length ? `${list(worse.length, 'metric')} got worse since the last number.` : 'Nothing got worse since the last number.', items: worse.map((k) => row(k, `${fmt(k, +k.previous)} to ${fmt(k, +k.actual)}`)) }
  }
  if (has(q, 'better', 'improv', 'up ', 'grew', 'good news', 'win')) {
    const up = ks.filter((k) => (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) > 0)
    return { topic: 'better', text: up.length ? `${list(up.length, 'metric')} improved since the last number.` : 'Nothing improved since the last number.', items: up.map((k) => row(k, `${fmt(k, +k.previous)} to ${fmt(k, +k.actual)}`)) }
  }
  // people
  if (has(q, 'who', 'owner', 'person', 'people', 'team ', 'most misses', 'behind')) {
    const by = [...new Set(ks.map((k) => k.owner))].map((o) => ({ o, n: ks.filter((k) => k.owner === o).length, bad: ks.filter((k) => k.owner === o && k.status !== 'On Track') })).filter((x) => x.bad.length).sort((a, b) => b.bad.length - a.bad.length)
    return { topic: 'people', text: by.length ? `${refLabel('employees', by[0].o)} owns the most metrics off goal, ${by[0].bad.length} of ${by[0].n}.` : 'Everyone\'s metrics are on goal.', items: by.map((x) => ({ label: refLabel('employees', x.o), detail: x.bad.map((k) => k.name).join(', '), to: '/m/kpi/p/team', tone: 'warn' })) }
  }
  // goals
  if (has(q, 'goal', 'target', 'cascade') && gs.length && !named(q, ks, 'name')) {
    const tops = gs.filter((g) => !g.parent).map((g) => ({ g, p: goalProgress(g, ks) }))
    const ok = tops.filter((x) => x.p.status === 'On Track').length
    return { topic: 'goals', text: `${ok} of ${tops.length} company goals are on track.`, items: tops.map(({ g, p }) => ({ label: g.name, detail: `${p.attainment}% of goal${g.owner ? `, ${refLabel('employees', g.owner)}` : ''}`, to: '/m/kpi/p/cascade', tone: tone(p.status) })) }
  }
  // one person
  const person = emps.find((e) => q.includes(norm(String(e.name)).split(' ')[0]) && ks.some((k) => k.owner === e.id))
  if (person && !named(q, ks, 'name')) {
    const m = ks.filter((k) => k.owner === person.id), bad = m.filter((k) => k.status !== 'On Track')
    return { topic: 'person', text: `${person.name} owns ${list(m.length, 'metric')}, ${bad.length ? `${bad.length} off goal` : 'all on goal'}.`, items: m.map((k) => row(k)) }
  }
  // one metric
  const k = named(q, ks, 'name')
  if (k) {
    const t = trendOf(k, readingsOf(k.id, rd)), imp = impactOf(k, ks)
    const pace = t ? (t.verdict === 'Holding steady' ? ' It is holding steady.' : ` It is ${t.verdict.toLowerCase()}.`) : ''
    const ahead = t ? (t.onGoal ? (t.hitsNext ? ' At this pace it stays on goal.' : ' At this pace it may slip next month.') : t.monthsToGoal ? ` At this pace it reaches the goal in about ${list(t.monthsToGoal, 'month')}.` : ' At this pace it will not reach the goal.') : ''
    return { topic: 'metric', text: `${k.name} is ${fmt(k, +k.actual)} against a goal of ${fmt(k, +k.target)}, ${k.status.toLowerCase()}.${pace}${ahead}${imp ? ` The gap costs about ${moneyCompact(imp.amount)} a month.` : ''}`, items: [row(k, `owned by ${refLabel('employees', k.owner)}, last number ${fmt(k, +k.previous)} before this`)] }
  }
  // off track / overall
  if (has(q, 'off track', 'risk', 'problem', 'attention', 'red', 'bad', 'miss', 'worry', 'wrong', 'how are we', 'health', 'summary', 'overall')) {
    const on = ks.length - off.length
    return { topic: 'off', text: off.length ? `${on} of ${ks.length} metrics are on goal. ${list(off.length, 'metric')} ${off.length === 1 ? 'needs' : 'need'} a look, worst first.` : `All ${ks.length} metrics are on goal.`, items: off.map((x) => row(x)) }
  }
  return help()
}

function help(): Answer {
  return { topic: 'help', text: 'I answer from your scorecard: what is off track, what got worse or better, what will miss next month, what the misses cost, late numbers, who owns the misses, company goals, which part moved a metric, or how one metric or person is doing.', items: [] }
}
