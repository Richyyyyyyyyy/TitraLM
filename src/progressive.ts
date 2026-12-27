import source from '../library/progressive.json';
import type { Comparison, Inputs, Probe } from './compare';

export type Round = {
  key: string;
  used: boolean;
  top?: string;
  peak: number;
  gap: number;
  decisive: boolean;
};
export type Matches = Record<string, number>;
export type Matrix = Record<string, Record<string, string[]>>;
export type Utilities = Record<string, Matches>;
export type Kernel = (a: string, b: string) => number;

const catalog: Record<string, Omit<Probe, 'length'> & { length?: number }> = source.probes;
export const kinds: Record<string, string> = source.kinds;
const reference: Matrix = source.reference;
const utility: Utilities = source.utilities;
const limits = source.limits;
export const globalModels = [...source.models].sort();
export const totalQuestions = Object.keys(catalog).length;
export const maxSteps = source.limit;

export function canonical(key: string, input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const kind = kinds[key];
  if (kind === 'time') return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
  if (kind === 'char') return /^[一-鿿]$/.test(text) ? text : null;
  if (kind === 'word') {
    const word = text.toLowerCase().replace(/\.+$/, '').trim();
    return /^[a-z][a-z -]{0,30}$/.test(word) ? word : null;
  }
  const probe = catalog[key];
  if (!probe || text.length !== probe.length || ![...text].every((ch) => probe.alphabet?.includes(ch)))
    return null;
  return text;
}

export function hint(p: Probe) {
  switch (kinds[p.id]) {
    case 'time':
      return '期望格式为 24 小时时间 HH:MM。';
    case 'char':
      return '只接收一个汉字。';
    case 'word':
      return p.id === 'lex-85' ? '只接收元素符号。' : '只接收英文鸟名。';
    default:
      return `需要 ${p.length} 个字符，范围为 ${p.alphabet}。`;
  }
}

const add = (s: number, x: number) => s + x;
export function make(fn: (m: string) => number): Matches {
  return Object.fromEntries(globalModels.map((m) => [m, fn(m)]));
}
export function normalize(scores: Matches) {
  const best = Math.max(...Object.values(scores));
  const exp = make((m) => Math.exp(scores[m] - best));
  const total = Object.values(exp).reduce(add, 0);
  return make((m) => exp[m] / total);
}

function choose(weights: Matches, used: string[], utilities: Utilities) {
  const timeCount = used.filter((k) => kinds[k] === 'time').length;
  let best = -1,
    chosen = '';
  for (const key of Object.keys(utilities).sort()) {
    if (used.includes(key)) continue;
    let rank = 0;
    for (let i = 0; i < globalModels.length; i++) {
      const a = globalModels[i];
      for (const b of globalModels.slice(i + 1)) {
        rank += weights[a] * weights[b] * utilities[key][a + '|' + b];
      }
    }
    if (kinds[key] === 'time') rank *= limits.clockDiscount ** timeCount;
    // Stable order for equal utility, independent of JSON iteration order.
    rank = Math.round(rank * 1e13) / 1e13;
    if (rank >= best) {
      best = rank;
      chosen = key;
    }
  }
  return chosen;
}

function evidence(key: string, value: string, similar: Kernel, bank: Matrix) {
  return make((m) => {
    const examples = bank[key][m];
    const values = examples.map((v) => (kinds[key] ? Number(value === v) : similar(value, v) ** 4));
    const average = values.reduce(add, 0) / values.length;
    return kinds[key] ? average : 0.6 * average + 0.4 * Math.max(...values);
  });
}

// Replay from the beginning on every edit. Keeping every model in the
// distribution allows an early misclassification to be corrected later.
export function identifyAll(
  answers: Inputs,
  similar: Kernel,
  bank: Matrix = reference,
  utilities: Utilities = utility
): Comparison {
  const used: string[] = [],
    rounds: Round[] = [];
  const scores = make(() => 0);
  let weights = normalize(scores);
  let valid = 0,
    top: string | undefined,
    decision: string | undefined;
  for (let step = 0; step < maxSteps; step++) {
    const key = choose(weights, used, utilities);
    const prompt = { ...catalog[key], length: catalog[key].length ?? 0 };
    if (!Object.hasOwn(answers, key)) {
      return { next: prompt, models: globalModels, used, rounds, top, decision, strengths: weights };
    }
    const v = canonical(key, answers[key]);
    let counted = false;
    if (v !== null) {
      const sim = evidence(key, v, similar, bank);
      const baseline = Object.values(sim).reduce(add, 0) / globalModels.length;
      if (baseline > 0 && (kinds[key] || Math.max(...Object.values(sim)) > 0.005)) {
        valid++;
        counted = true;
        for (const m of globalModels) {
          const update = Math.log(((1 - limits.smoothing) * sim[m]) / baseline + limits.smoothing);
          scores[m] += Math.max(-limits.maxUpdate, Math.min(limits.maxUpdate, update));
        }
        weights = normalize(scores);
      }
    }
    used.push(key);
    const [first, second] = globalModels.slice().sort((x, y) => weights[y] - weights[x]);
    const peak = weights[first],
      gap = peak - weights[second];
    top = gap > 1e-10 ? first : undefined;
    decision = valid >= limits.minInformative && peak >= limits.stop && gap >= limits.gap ? top : undefined;
    rounds.push({ key, used: counted, top, peak, gap, decisive: !!decision });
  }
  return { models: globalModels, used, rounds, top, decision, strengths: weights };
}
