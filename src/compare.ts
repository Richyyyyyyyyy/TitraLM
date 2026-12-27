import wide from '../library/wide.json';
import trio from '../library/trio.json';
import legacy from '../library/pattern56.json';
import rules from '../library/rules.json';
import { identifyAll, canonical, type Round } from './progressive';
import { identifyCodex, parseCodex } from './codex';

export type Method =
  | 'all'
  | 'codex-17'
  | 'codex-13'
  | 'verify'
  | 'screen'
  | 'trio'
  | 'recheck'
  | 'wide'
  | 'legacy';
export const isCodex = (k: Method) => k === 'codex-17' || k === 'codex-13';
export const isGlobal = (k: Method) => k === 'all' || isCodex(k);
export const methods: Record<Method, string> = {
  all: '通用全库 · 11 款',
  'codex-17': 'Codex 全库 · 11 款',
  'codex-13': 'Codex 短答 · 11 款',
  verify: '6.3 Astra 专项',
  screen: '6.3 Astra 单问',
  trio: '6.2 与 6.3 三款比对',
  recheck: '6.2 与 6.3 模板复核',
  wide: 'GPT-6 八款比对',
  legacy: 'GPT-5.6 三款比对',
};
type Scores = Record<string, number>;
export type Probe = { id: string; prompt: string; length: number; alphabet?: string; kind?: string };
type Lookup = {
  models: string[];
  probes: Record<string, Probe>;
  costs: Scores;
  utilities: Record<string, Scores>;
  reliability: Scores;
  scale: number;
  reference: Record<string, Record<string, string[]>>;
  cutoff: number;
  min_support: number;
};
type Tree = string | { if: string; yes: Tree; no: Tree };
type Table = { tree: Tree; cost: number; frequencies: [string, string, Scores][] };
export type Comparison = {
  rounds?: Round[];
  next?: Probe;
  top?: string;
  decision?: string;
  models: string[];
  used: string[];
  strengths?: Scores;
};
export type Inputs = Record<string, string>;
export type Phase = 'asking' | 'review' | 'finished';

// Pause before revealing an optional question. Opening it is a separate
// action so a user can stop as soon as the published rule is satisfied.
export function phaseOf(v: Comparison, done: boolean, continuing: boolean): Phase {
  if (done || !v.next) return 'finished';
  return v.decision && !continuing ? 'review' : 'asking';
}

export function conflicting(v: Comparison, prior?: string): boolean {
  return !!prior && !!v.decision && prior !== v.decision;
}
export function decisionLabel(v: Comparison, prior?: string) {
  if (conflicting(v, prior)) return '两版判断不一致';
  if (!v.decision) return '暂时无法判断';
  return v.decision === 'other' ? '不像 GPT-6.3 Astra' : formatModel(v.decision);
}

const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
const mean = (v: number[]) => sum(v) / v.length;
const entropy = (p: Scores) =>
  -sum(
    Object.values(p)
      .filter((x) => x > 0)
      .map((x) => x * Math.log2(x))
  );
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const sdict = (ids: string[], f: (m: string) => number): Scores =>
  Object.fromEntries(ids.map((id) => [id, f(id)]));
const order = (v: Scores) => Object.keys(v).sort((a, b) => v[b] - v[a]);
export function formatModel(m: string) {
  return m === 'other'
    ? '其余七款候选'
    : m.replace(/^gpt-/, 'GPT-').replace(/-([a-z])/, (_, c: string) => ' ' + c.toUpperCase());
}
function periodic(s: string) {
  return s.length >= 9 && range(Math.floor(s.length / 2)).some((i) => s.slice(i + 1) === s.slice(0, -i - 1));
}

function vector(s: string) {
  const weights = new Map<string, number>();
  const add = (key: string, n: number) => weights.set(key, (weights.get(key) ?? 0) + n);
  for (let j = 0; j < s.length; j++) add('p' + j + '/' + s[j], 1.5);
  for (const [n, w] of [
    [2, 0.3],
    [3, 0.55],
    [4, 0.35],
  ]) {
    for (let j = 0; j <= s.length - n; j++) {
      const part = s.slice(j, j + n);
      add('g/' + part, w);
      if (n === 3 && j % 3 === 0) add('b' + j + '/' + part, 1.5);
    }
  }
  if (/^\d{6,}$/.test(s)) {
    const kind =
      new Set(s).size === 1
        ? 'constant'
        : [...s].every((c, i) => !i || (Number(c) + 10 - Number(s[i - 1])) % 10 === 1)
          ? 'increasing'
          : /^(314159|141592|414213|141421|271828|718281|732050|173205|618033|161803|577215)/.test(s)
            ? 'familiar'
            : null;
    if (kind) add('shape/' + kind, s.length * 2);
  }
  if (periodic(s)) add('periodic', 0.3 * s.length);
  return { weights, total: sum([...weights.values()]) };
}
export function similarity(a: string, b: string) {
  if (a === b) return 1;
  const left = vector(a),
    right = vector(b);
  let common = 0;
  for (const [k, w] of left.weights) common += Math.min(w, right.weights.get(k) ?? 0);
  return (0.88 * 2 * common) / (left.total + right.total);
}
function vote(x: string, examples: string[]) {
  const v = examples.map((y) => similarity(x, y)).sort((a, b) => b - a);
  return 0.25 * v[0] + 0.4 * mean(v.slice(0, 3)) + 0.35 * mean(v);
}
export function valid(q: Probe, x: string) {
  if (q.kind === 'fields') return parseCodex(q.id, x) !== null;
  if (q.kind === 'short-text') return canonical(q.id, x) !== null;
  const text = x.trim();
  if (q.kind === 'numbers') {
    const n = text.match(/\d+/g) ?? [];
    return (
      /^\[?[0-9\s,，、]+\]?$/.test(text) &&
      n.length === q.length &&
      n.every((i) => i.length < 4 && Number(i) >= 1 && Number(i) <= 355)
    );
  }
  return text.length === q.length && [...text].every((c) => q.alphabet?.includes(c));
}

function compareSix(cfg: Lookup, a: Inputs): Comparison {
  const models = cfg.models.slice().sort();
  const used: string[] = [];
  const logits = sdict(models, () => 0),
    support = sdict(models, () => 0);
  let scores = sdict(models, () => 1 / models.length);
  let planned = 0;
  while (used.length < 3) {
    let choice = '',
      best = 1e-14;
    for (const q of Object.keys(cfg.probes).sort()) {
      if (used.includes(q) || planned + cfg.costs[q] > 256) continue;
      let u = 0;
      for (let i = 0; i < models.length; i++)
        for (const b of models.slice(i + 1)) {
          const k = models[i];
          u += scores[k] * scores[b] * cfg.utilities[q][k + '|' + b];
        }
      if (u > 1e-14 && u / cfg.costs[q] >= best) {
        choice = q;
        best = u / cfg.costs[q];
      }
    }
    if (!choice) break;
    const q = cfg.probes[choice];
    if (!valid(q, a[choice] ?? '')) return { next: q, models, used };
    used.push(choice);
    planned += cfg.costs[choice];
    for (const m of models) {
      const value = vote(a[choice].trim(), cfg.reference[choice][m]);
      logits[m] += cfg.reliability[choice] * value;
      support[m] += value;
    }
    const max = Math.max(...Object.values(logits));
    const w = sdict(models, (m) => Math.exp((logits[m] - max) * cfg.scale));
    const total = sum(Object.values(w));
    scores = sdict(models, (m) => w[m] / total);
    const [winner, second] = order(scores);
    if (
      scores[winner] >= cfg.cutoff &&
      support[winner] / used.length >= cfg.min_support &&
      scores[winner] - scores[second] > 1e-10
    )
      return { top: winner, decision: winner, models, used, strengths: scores };
  }
  const [first, second] = order(scores);
  return { top: scores[first] - scores[second] > 1e-10 ? first : undefined, models, used, strengths: scores };
}

function verify(a: Inputs, single = false): Comparison {
  const cfg: Lookup = wide;
  const policy = rules['verify-63'];
  const models = cfg.models,
    used: string[] = [];
  const evidence: { gap: number; backed: boolean }[] = [];
  for (const key of policy.questions) {
    const p = cfg.probes[key];
    if (!valid(p, a[key] ?? '')) return { next: p, models, used };
    used.push(key);
    const s = sdict(models, (m) => vote(a[key].trim(), cfg.reference[key][m]));
    const gap = s[policy.target] - Math.max(...policy.alternatives.map((m) => s[m]));
    const backed = Math.max(...Object.values(s)) >= policy.individual_support;
    evidence.push({ gap, backed });
    if (single) {
      const policy = rules['screen-63'];
      const decision = !backed
        ? undefined
        : gap >= policy.positive_margin
          ? 'gpt-6.3-astra'
          : gap <= policy.negative_margin
            ? 'other'
            : undefined;
      return { models, used, decision };
    }
    if (used.length === 1 && backed && gap <= policy.negative_stop)
      return { models, used, decision: 'other' };
    for (const side of [1, -1]) {
      const agree = evidence.filter((x) => side * x.gap > 0);
      if (
        agree.length >= 2 &&
        agree.some((x) => x.backed) &&
        side * mean(evidence.map((x) => x.gap)) >= policy.confirm_margin
      )
        return { models, used, decision: side === 1 ? policy.target : 'other' };
    }
  }
  return { models, used };
}

function leaf(q: Probe, tree: Tree, text: string): string {
  const x = text.trim();
  const values = q.kind === 'numbers' ? (x.match(/\d+/g) ?? []).map(Number) : [...x].map(Number);
  while (typeof tree !== 'string') {
    const [f, b, c] = tree.if.split('/');
    const i = Number(b);
    let yes = false;
    switch (f) {
      case 'periodic':
        yes = periodic(x);
        break;
      case 'prefix':
        yes = x.startsWith(b);
        break;
      case 'suffix':
        yes = x.endsWith(b);
        break;
      case 'bin10':
      case 'bin50':
        yes = Math.floor((values[i] - 1) / (f === 'bin10' ? 10 : 50)) === Number(c);
        break;
      case 'at':
        yes = values[i] === Number(c);
        break;
      case 'contains':
        yes = values.includes(i);
        break;
      default:
        throw Error('Unsupported tree node');
    }
    tree = yes ? tree.yes : tree.no;
  }
  return tree;
}

function compareLegacy(a: Inputs): Comparison {
  const models = legacy.models.slice().sort(),
    used: string[] = [];
  const states = models.flatMap((model) =>
    legacy.profiles
      .slice()
      .sort()
      .map((profile) => ({ model, profile }))
  );
  const probes: Record<string, Probe> = legacy.probes;
  const tables = legacy.tables as unknown as Record<string, Table>;
  const weights = states.map(() => 1 / states.length);
  let planned = 0;
  const pool = (w: number[]) => sdict(models, (m) => sum(states.map((s, i) => (s.model === m ? w[i] : 0))));
  const dist = (q: string) => {
    const h = states.map((s) => tables[q].frequencies.find(([m, p]) => m === s.model && p === s.profile)![2]);
    const names = [...new Set(h.flatMap((row) => Object.keys(row)))].sort();
    return Object.fromEntries(
      names.map((n) => [
        n,
        h.map(
          (row, i) => (weights[i] * ((row[n] ?? 0) + 0.5)) / (sum(Object.values(row)) + 0.5 * names.length)
        ),
      ])
    );
  };
  while (used.length < 3) {
    let best = 0,
      choice = '';
    for (const id of Object.keys(tables).sort()) {
      if (used.includes(id) || planned + tables[id].cost > 128) continue;
      let gain = entropy(pool(weights));
      for (const split of Object.values(dist(id))) {
        const mass = sum(split);
        gain -= mass * entropy(pool(split.map((v) => v / mass)));
      }
      const value = gain / tables[id].cost;
      if (gain > 1e-12 && value >= best) {
        best = value;
        choice = id;
      }
    }
    if (!choice) break;
    const p = probes[choice];
    if (!valid(p, a[choice] ?? '')) return { next: p, models, used };
    const h = dist(choice)[leaf(p, tables[choice].tree, a[choice])];
    used.push(choice);
    planned += tables[choice].cost;
    if (h) {
      const mass = sum(h);
      h.forEach((v, i) => (weights[i] = v / mass));
    }
    const scores = pool(weights);
    if (Math.max(...Object.values(scores)) >= legacy.cutoff) break;
  }
  const s = pool(weights),
    [first, second] = order(s);
  const top = s[first] - s[second] > 1e-12 ? first : undefined;
  return { models, used, top, decision: s[first] >= legacy.cutoff ? top : undefined, strengths: s };
}

function recheck(a: Inputs): Comparison {
  const cfg: Lookup = trio,
    r = rules['recheck-v2'];
  const newer = 'gpt-6.3-astra',
    older = 'gpt-6.2-astra',
    sol = 'gpt-6.2-sol';
  const models = cfg.models,
    used: string[] = [];
  const first = cfg.probes[r.first];
  const text = a[first.id]?.trim() ?? '';
  if (!valid(first, text)) return { models, used, next: first };
  used.push(r.first);
  if (text === r.sol) {
    const key = r.zero_check,
      q = cfg.probes[key];
    if (!valid(q, a[key] ?? '')) return { models, used, next: q };
    used.push(key);
    const s = sdict(models, (m) => vote(a[key].trim(), cfg.reference[key][m]));
    const gap = s[newer] - Math.max(s[older], s[sol]);
    return { models, used, decision: s[newer] >= r.min_support && gap >= r.decision_margin ? newer : sol };
  }
  if (text === r.astra_62) return { models, used, decision: older };
  if (r.astra_63_prefixes.some((p) => text.startsWith(p))) return { models, used, decision: newer };
  let one = 0,
    two = 0,
    margin = 0,
    support = 0;
  for (const key of [r.second, r.third]) {
    const q = cfg.probes[key];
    if (!valid(q, a[key] ?? '')) return { models, used, next: q };
    used.push(key);
    one += vote(a[key].trim(), cfg.reference[key][newer]);
    two += vote(a[key].trim(), cfg.reference[key][older]);
    margin = Math.abs(one - two) / (used.length - 1);
    support = Math.max(one, two) / (used.length - 1);
    if (support >= r.min_support && margin >= r.stop_margin) break;
  }
  const decision =
    support >= r.min_support && margin >= r.decision_margin ? (one > two ? newer : older) : undefined;
  return { models, used, decision };
}

export function compare(k: Method, a: Inputs): Comparison {
  if (k === 'all') return identifyAll(a, similarity);
  if (isCodex(k)) return identifyCodex(a, similarity, k === 'codex-13');
  if (k === 'verify' || k === 'screen') return verify(a, k === 'screen');
  if (k === 'recheck') return recheck(a);
  if (k === 'legacy') return compareLegacy(a);
  return compareSix(k === 'trio' ? trio : wide, a);
}
