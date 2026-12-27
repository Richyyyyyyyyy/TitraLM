import source from '../library/codex.json';
import type { Comparison, Inputs, Probe } from './compare';
import {
  canonical,
  globalModels,
  hint,
  identifyAll,
  kinds,
  make,
  maxSteps,
  normalize,
  type Matches,
  type Matrix,
  type Kernel,
  type Round,
} from './progressive';

const config = source.codex.params;
const utilities: Record<string, number[]> = source.codex.utilities;
const ref: Matrix = source.codex.reference;
const catalog: Record<string, Omit<Probe, 'length'> & { length?: number }> = source.codex.probes;

const word = /^[a-z]{2,30}$/;
const code = /^[0-9]{6}$/;
const hex = /^[0-9a-f]{12}$/;
const formats: Record<string, RegExp[]> = {
  mix: [/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/, /^[01]{12}$/, hex, /^[0-9]{12}$/, word],
  lang1: [/^[a-z一-鿿 -]{1,22}$/, code, word],
  codes: [code, code, code, code],
  grid: [hex, hex, hex, hex],
};
const hints: Record<string, string> = {
  mix: '保留五行，依次为时间、12 位二进制、12 位十六进制、12 位数字和英文星球名。',
  lang1: '保留三行，依次为水果、六位数和英文星球名。',
  codes: '保留四行，每行恰好六个数字。',
  grid: '保留四行，每行恰好 12 个十六进制字符。',
};
export const codexHint = (p: Probe) => hints[p.id] ?? hint(p);

export function parseCodex(q: string, input: string): string | null {
  if (!Object.hasOwn(catalog, q) || !input.trim() || input.length > 384) return null;
  if (!Object.hasOwn(formats, q)) {
    if (kinds[q] && input.trim().length > 28) return null;
    return canonical(q, input);
  }
  const parts = input
    .trim()
    .split(/\r\n|[\n\r]/)
    .map((x) => x.trim().toLowerCase());
  return parts.length === formats[q].length && parts.every((s, i) => formats[q][i].test(s))
    ? parts.join('\n')
    : null;
}

const families = [
  ['time-09', 'time-39', 'time-05', 'lex-44'],
  ['hx-tiny', 'hex-12', 'grid'],
  ['d12', 'codes'],
];
const pairs = globalModels.flatMap((m, i) => globalModels.slice(i + 1).map((n) => [m, n]));
const familiar = /^(314159|141592|414213|141421|271828|718281|732050|173205|618033|161803|577215)/;
function pattern(v: string) {
  if (new Set(v).size === 1) return 'constant';
  if ([...v].every((c, i) => i === 0 || (Number(c) - Number(v[i - 1]) + 10) % 10 === 1)) return 'increasing';
  return familiar.test(v) ? 'familiar' : undefined;
}
function affinity(q: string, a: string, b: string, similar: Kernel) {
  if (a === b) return 1;
  if (kinds[q]) return 0;
  function part(x: string, y: string) {
    if (x === y) return 1;
    let n = 0;
    while (n < 6 && n < x.length && n < y.length && x[n] === y[n]) n++;
    return 0.72 * similar(x, y) + (0.28 * n) / 6;
  }
  if (!Object.hasOwn(formats, q)) {
    if (q === 'g6-float' && pattern(a) && pattern(a) === pattern(b)) return 0.85;
    return part(a, b);
  }
  const x = a.split('\n'),
    y = b.split('\n');
  const match = (i: number) => part(x[i], y[i]);
  if (q === 'lang1') return 0.3 * Number(x[0] === y[0]) + 0.42 * match(1) + 0.28 * match(2);
  if (q === 'mix')
    return (
      0.12 * Number(x[0] === y[0]) + 0.18 * match(1) + 0.28 * match(2) + 0.26 * match(3) + 0.16 * match(4)
    );
  return 0.45 * match(0) + (0.55 * (match(1) + match(2) + match(3))) / 3;
}

function choose(weights: Matches, asked: string[]) {
  const w = make((m) => (1 - config.prior) * weights[m] + config.prior / globalModels.length);
  const prior = pairs.map(([m, n]) => w[m] * w[n]);
  let best = -1,
    key = '';
  for (const q of Object.keys(utilities).sort()) {
    if (asked.includes(q)) continue;
    let value = prior.reduce((sum, x, i) => sum + x * utilities[q][i], 0);
    for (const family of families) {
      if (family.includes(q)) value *= config.penalty ** asked.filter((k) => family.includes(k)).length;
    }
    value = Math.round(value * 1e12) / 1e12;
    if (value >= best) {
      key = q;
      best = value;
    }
  }
  return key;
}

function update(q: string, x: string, scores: Matches, similar: Kernel) {
  const evidence = make((m) => {
    const sims = ref[q][m].map((y) => affinity(q, x, y, similar) ** config.power);
    const mix = kinds[q] ? 0 : config.nearest;
    return ((1 - mix) * sims.reduce((s, v) => s + v, 0)) / sims.length + mix * Math.max(...sims);
  });
  const v = Object.values(evidence);
  const avg = v.reduce((s, x) => s + x, 0) / v.length,
    high = Math.max(...v);
  if (avg <= 0 || high - Math.min(...v) < 1e-9 || (!kinds[q] && high ** (1 / config.power) < 0.16))
    return false;
  for (const m of globalModels) {
    const delta = Math.log(((1 - config.smooth) * evidence[m]) / avg + config.smooth);
    scores[m] += Math.max(-config.cap, Math.min(config.cap, delta)) * config.scale;
  }
  return true;
}

export function identifyCodex(answers: Inputs, similar: Kernel, short = false): Comparison {
  if (short) return identifyAll(answers, similar, ref, source.shortUtilities);
  const used: string[] = [],
    rounds: Round[] = [];
  const scores = make(() => 0);
  let weights = normalize(scores),
    valid = 0,
    top: string | undefined,
    decision: string | undefined;
  for (let i = 0; i < maxSteps; i++) {
    const key = choose(weights, used);
    if (!Object.hasOwn(answers, key)) {
      const next = { ...catalog[key], length: catalog[key].length ?? 0 };
      return { next, used, rounds, models: globalModels, strengths: weights, top, decision };
    }
    const v = parseCodex(key, answers[key]);
    const counted = v !== null && update(key, v, scores, similar);
    if (counted) {
      valid++;
      weights = normalize(scores);
    }
    used.push(key);
    const [first, second] = globalModels.slice().sort((m, n) => weights[n] - weights[m]);
    const peak = weights[first],
      gap = peak - weights[second];
    top = gap > 1e-10 ? first : undefined;
    decision = valid >= config.min && peak >= config.stop && gap >= config.gap ? top : undefined;
    rounds.push({ key, used: counted, top, peak, gap, decisive: !!decision });
  }
  return { used, rounds, models: globalModels, strengths: weights, top, decision };
}
