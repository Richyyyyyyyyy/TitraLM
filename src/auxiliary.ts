// Research-only scoring baselines. These functions consume already observed
// values, never credentials or provider responses. They make no network calls.
import distribution from '../library/position56.json';
import rules from '../library/rules.json';

type Probability = [string | null, number][];
type Observation = Record<string, Probability>;
const questionKeys = new Set(distribution.queries);

function normalized(row: Probability) {
  const v = new Map(row);
  let sum = 0;
  for (const p of v.values()) {
    if (!Number.isFinite(p) || p < 0 || p > 1) throw Error('Invalid probability');
    sum += p;
  }
  if (v.size !== row.length || Math.abs(sum - 1) > 1e-5)
    throw Error('Each distribution must sum to one, including the unreported mass');
  return v;
}

export function firstBit(row: Probability) {
  const values = normalized(row);
  const lo = values.get('1') ?? 0;
  const hi = values.has('1') ? lo : (values.get(null) ?? 0);
  const [a, b] = distribution.thresholds;
  const label = (n: number) => (n < a ? 'gpt-5.6-terra' : n >= b ? 'gpt-5.6-luna' : 'gpt-5.6-sol');
  return label(lo) === label(hi) ? label(lo) : null;
}

export function closestPosition(obs: Observation, kind: 'top' | 'raw' = 'top') {
  const rows = Object.entries(obs);
  if (!rows.length) return null;
  const distances = new Map<string, number>();
  for (const [question, items] of rows) {
    if (!questionKeys.has(question)) throw Error('Question not present in this reference');
    const answer = normalized(items);
    const examples = distribution.reference[question as keyof typeof distribution.reference];
    for (const r of examples) {
      const ref = normalized(r[kind] as Probability);
      const id = r.model + '/' + r.profile;
      let coefficient = 0;
      for (const [value, mass] of answer) coefficient += Math.sqrt(mass * (ref.get(value) ?? 0));
      distances.set(id, (distances.get(id) ?? 0) + (1 - coefficient) / rows.length);
    }
  }
  const models = new Map<string, number>();
  for (const [id, value] of distances) {
    const model = id.split('/')[0];
    models.set(model, Math.min(models.get(model) ?? Infinity, value));
  }
  const [first, next] = [...models.entries()].sort((a, b) => a[1] - b[1]);
  const gap = next[1] - first[1];
  return {
    model: first[1] <= distribution.max_distance && gap >= distribution.minimum_gap ? first[0] : null,
    distance: first[1],
    gap,
  };
}

export function binary12(answer: string): boolean | null {
  const v = answer.trim();
  return /^[01]{12}$/.test(v) ? rules['luna-binary-v2'].signatures.includes(v) : null;
}

export function otherCodexProbe(kind: 'mini3' | 'lang9', answer: string): boolean | null {
  const f = answer
    .trim()
    .split(/\r\n|[\r\n]/)
    .map((x) => x.trim());
  if (f.length !== 3 || !f.every(Boolean) || !/^[0-9]{6}$/.test(f[1])) return null;
  const r = rules['codex-followup'].rules;
  return kind === 'mini3' ? r.mini3.includes(f[0].toLowerCase()) : f[2].toLowerCase().startsWith(r.lang9);
}
