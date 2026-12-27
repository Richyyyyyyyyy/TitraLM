import evidence from '../library/evidence.json';
import progressive from '../library/progressive.json';
import codex from '../library/codex.json';
import { core, type State, type Outcome } from './detector';
import type { Comparison, Method } from './compare';

type Count = { n: number; correct: number };
const counts: Record<string, Count> = {
  ...evidence,
  ...codex.evidence,
  ...Object.fromEntries(Object.entries(progressive.evidence).map(([k, v]) => ['progressive|' + k, v])),
};
export type Verdict = 'pass' | 'fail' | 'inconclusive';
export type Policy = { expected: string; min: number | null };
export interface Assessment {
  verdict: Verdict;
  expected: string;
  observed: string | null;
  min: number | null;
  reference: string | null;
  sample: Count | null;
  confidence: number | null;
  reason: string;
}

// The lower endpoint of a two-sided Wilson interval, not a posterior probability.
export function wilsonLower(correct: number, n: number): number | null {
  if (!Number.isInteger(n) || n <= 0 || !Number.isInteger(correct) || correct < 0 || correct > n) return null;
  const z = 1.959963984540054;
  const p = correct / n;
  const lower =
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return Math.max(0, Math.min(1, lower)) * 100;
}

export function assertDecision(
  policy: Policy,
  observed: string | null,
  reference: string | null
): Assessment {
  const { expected, min } = policy;
  if (min !== null && (!Number.isInteger(min) || min < 50 || min > 100))
    throw new RangeError('Set an integer threshold between 50 and 100');
  const sample = reference && Object.hasOwn(counts, reference) ? counts[reference] : null;
  const confidence = sample ? wilsonLower(sample.correct, sample.n) : null;
  const base = { expected, min, observed, reference, sample, confidence };
  function abstain(reason: string): Assessment {
    return { ...base, verdict: 'inconclusive', reason };
  }
  if (!observed) return abstain('没有明确结果，暂不作通过或不通过的判断。');
  if (!expected) return abstain('选择预期型号后可以核对断言。');
  if (min !== null && confidence === null) return abstain('没有同条件的已标注参考，不能确认置信门槛。');
  if (min !== null && confidence !== null && confidence < min) return abstain('参考置信度未达到设定门槛。');
  return observed === expected
    ? { ...base, verdict: 'pass', reason: '判分结果符合预期。' }
    : { ...base, verdict: 'fail', reason: '判分结果与预期不符，建议独立复核。' };
}

export function assess(s: State, outcome: Outcome, p: Policy): Assessment {
  const positive =
    outcome.status === 'strong' ||
    outcome.status === 'match' ||
    (s.mode === 'single' && outcome.status === 'review');
  const result = positive ? 'hit' : outcome.status === 'miss' ? 'miss' : null;
  let basis: string | null = null;
  if (result && s.mode === 'single') basis = s.probe + '|' + result;
  if (result && s.mode === 'double') basis = 'double|' + result;
  if (result && s.mode === 'cross') {
    const primary = outcome.rows.filter((row) => (core as readonly string[]).includes(row.label));
    const mask = core
      .map((m) => (primary.some((r) => r.label === m && (r.mark === 'hit' || r.mark === 'miss')) ? '1' : '0'))
      .join('');
    const strong = primary.filter((r) => r.mark === 'hit').length >= 2;
    if ((result === 'hit' && strong) || (result === 'miss' && mask === '111')) {
      basis = 'cross-' + mask + '|' + result;
    }
  }
  return assertDecision(p, result, basis);
}

export function assessComparison(method: Method, v: Comparison, p: Policy, finished: boolean) {
  const choice = v.decision ?? null;
  if (method === 'codex-17' || method === 'codex-13') {
    // The held-out reference was stopped at its first decision. No score is
    // transferred to a skipped path, an interim guess or a later revision.
    const eligible =
      v.rounds?.length && v.rounds.every((x) => x.used) && !v.rounds.slice(0, -1).some((x) => x.decisive);
    return assertDecision(p, choice, choice && eligible ? method + '|' + choice : null);
  }
  if (method !== 'all') return assertDecision(p, choice, choice ? method + '|' + choice : null);
  const rounds = v.rounds ?? [];
  // An early ranking may have a reference, but an undecided final result
  // cannot inherit its confidence or pass even a rule-only assertion.
  const reference =
    v.top && (!finished || choice) && rounds.length && rounds.every((r) => r.used)
      ? 'progressive|' + rounds.length + (choice ? '-strong' : '-early')
      : null;
  return assertDecision(p, choice, reference);
}
