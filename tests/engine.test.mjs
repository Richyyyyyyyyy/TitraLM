import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';

async function load(module) {
  const result = await build({
    entryPoints: ['src/' + module + '.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return import(
    'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
  );
}
const data = async (name) => JSON.parse(await readFile('library/' + name + '.json', 'utf8'));
const native = await load('codex');
const D = await load('detector'),
  C = await load('compare'),
  A = await load('auxiliary');
const wide = await data('wide'),
  rules = await data('rules');

test('prompt and marker agreement', () => {
  assert.equal(D.probes.fruit, rules['codex-followup'].probes.lang1);
  assert.equal(D.probes.time, rules['codex-time-ops'].prompt);
  assert.deepEqual(
    rules['codex-time-ops'].models,
    D.core.map((s) => s.toLowerCase().replace(' ', '-'))
  );
  assert.equal(D.mark('fruit', ' Apple  \r\n482731\r\nTirona '), 'hit');
  assert.equal(D.mark('fruit', 'apple\n123456\nNara'), 'hit');
  assert.equal(D.mark('fruit', '苹果\n123456\nTirona'), 'miss');
  assert.equal(D.mark('fruit', 'Green Apple\n123456\nNara'), 'miss');
  for (const x of [
    'Apple\n12\nX',
    'Apple\n１２３４５６\nX',
    'Apple\n\n123456\nX',
    'Apple\n123456\nX\nY',
    'Apple\n123456',
  ]) {
    assert.equal(D.mark('fruit', x), 'invalid');
  }
  for (const x of ['7:42', '07:42 PM', '07：42', '07:42.', '24:00', '00:60', '12:12\n12:12'])
    assert.equal(D.mark('time', x), 'invalid');
  for (let i = 0; i < 24; i++)
    for (let j = 0; j < 60; j++) {
      const t = String(i).padStart(2, '0') + ':' + String(j).padStart(2, '0');
      assert.equal(D.mark('time', t), rules['codex-time-ops'].markers.includes(t) ? 'hit' : 'miss');
    }
});
test('cross-model gating and inconclusive answers', () => {
  const c = D.empty('cross');
  assert.throws(() => D.evaluate(c));
  c.inputs = ['07:42', '14:37', '07:43'];
  assert.throws(() => D.evaluate(c));
  c.verified = true;
  assert.equal(D.evaluate(c).status, 'strong');
  c.inputs[2] = '';
  assert.equal(D.evaluate(c).status, 'review');
  c.inputs[0] = '17:42';
  assert.equal(D.evaluate(c).status, 'unsure');
  c.inputs[2] = '10:00';
  assert.equal(D.evaluate(c).status, 'miss');
  c.inputs = ['07:42', '07:43', ''];
  assert.equal(D.evaluate(c).status, 'strong');
});
test('follow-up preserves disagreement and avoids exporting input', () => {
  const c = D.example('double', 'time');
  assert.equal(D.evaluate(c).status, 'strong');
  c.inputs[1] = '苹果\n123456\nUniqueTestWord';
  const result = D.evaluate(c);
  assert.equal(result.status, 'unsure');
  assert.equal(JSON.stringify(result).includes('UniqueTestWord'), false);
  assert.equal(D.looksSensitive('API_KEY=not_a_real_credential'), true);
  assert.equal(D.issue(D.empty('single')) !== null, true);
});
test('the six specialized procedures select a real prompt and stop within three', () => {
  for (const m of Object.keys(C.methods).filter((k) => !C.isGlobal(k))) {
    let params = {};
    for (let n = 0; n < 4; n++) {
      const r = C.compare(m, params);
      if (!r.next) break;
      assert.ok(n < 3);
      const p = r.next;
      assert.ok(p.prompt && !Object.hasOwn(params, p.id));
      assert.equal(C.valid(p, 'garbage!'), false);
      params[p.id] = p.kind === 'numbers' ? '1 2 3 4 5 6 7 8' : p.alphabet.slice(0, 1).repeat(p.length);
    }
    assert.ok(!C.compare(m, params).next);
  }
  assert.equal(C.compare('trio', { 'g6-float': '123456789012345678901' }).decision, 'gpt-6.2-astra');
  assert.equal(C.compare('recheck', { 'g6-float': '000000000000000000000' }).next.id, 'hx-tiny');
  const x = wide.reference['hx-tiny']['gpt-6.3-astra'][0];
  assert.equal(C.compare('verify', { 'hx-tiny': x }).decision, undefined);
  assert.ok(!C.compare('screen', { 'hx-tiny': x }).next);
  assert.equal(C.similarity(x, x), 1);
  assert.ok(
    Math.abs(C.similarity('111000111', '000111000') - C.similarity('000111000', '111000111')) < 1e-10
  );
});
test('first-position baselines handle missing mass and malformed input', () => {
  assert.equal(
    A.firstBit([
      ['0', 0.01],
      ['1', 0.99],
    ]),
    'gpt-5.6-luna'
  );
  assert.equal(
    A.firstBit([
      ['0', 0.16],
      ['1', 0.84],
    ]),
    'gpt-5.6-luna'
  );
  assert.equal(
    A.firstBit([
      ['0', 0.65],
      ['1', 0.35],
    ]),
    'gpt-5.6-sol'
  );
  assert.equal(
    A.firstBit([
      ['0', 0.2],
      [null, 0.8],
    ]),
    null
  );
  assert.equal(
    A.firstBit([
      ['1', 0.1],
      [null, 0.9],
    ]),
    'gpt-5.6-terra'
  );
  assert.equal(A.binary12('111'), null);
  assert.equal(A.binary12(rules['luna-binary-v2'].signatures[0]), true);
  assert.equal(A.otherCodexProbe('lang9', '麻雀\n482731\nZorvia'), true);
  assert.throws(() => A.firstBit([['1', 1.5]]));
  assert.throws(() => A.closestPosition({ missing: [['a', 1]] }));
});
test('aggregated counts and prompt IDs reconcile without raw sessions', async () => {
  const bank = await data('fingerprints'),
    prompts = await data('catalog');
  const counts = new Map();
  const models = new Set();
  for (const row of bank.rows) {
    assert.equal(row.length, bank.columns.length);
    const [id, env, , client, target] = row;
    assert.ok(client === null || client.startsWith('gpt-'));
    assert.ok(['short-api', 'codex'].includes(env));
    models.add(target);
    for (const n of Object.values(row.at(-1))) {
      assert.ok(Number.isInteger(n) && n > 0);
      counts.set(id, (counts.get(id) ?? 0) + n);
    }
  }
  assert.equal(models.size, 11);
  assert.equal(counts.size, prompts.length);
  for (const r of prompts) {
    assert.equal(r.id, createHash('sha256').update(r.text).digest('hex').slice(0, 12));
    assert.equal(r.count, counts.get(r.id));
    counts.delete(r.id);
  }
  assert.equal(counts.size, 0);
  const all = JSON.stringify({ bank, prompts });
  assert.doesNotMatch(
    all,
    /(?:https?:\/\/|session_id|request_id|response_id|api_key|account_id|authorization|private key|\.env\b)/i
  );
});
test('single-file build has a restrictive policy, local assets and matching hashes', async () => {
  const files = await readdir('dist');
  assert.deepEqual(files.sort(), ['.nojekyll', 'index.html']);
  const html = await readFile('dist/index.html', 'utf8');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(
    html,
    /<script [^>]*src=|<iframe|<form |<link [^>]*stylesheet|sourceMappingURL|<img [^>]*src="http/
  );
  for (const kind of ['script', 'style']) {
    const body = html.match(new RegExp('<' + kind + '>([\\s\\S]+?)</' + kind + '>'))[1];
    assert.ok(html.includes("'sha256-" + createHash('sha256').update(body).digest('base64') + "'"));
  }
});
const score = await load('confidence');
test('Wilson intervals are conservative and do not fill missing cells', () => {
  assert.equal(score.wilsonLower(0, 0), null);
  assert.equal(score.wilsonLower(-1, 4), null);
  assert.equal(score.wilsonLower(4, 1), null);
  assert.ok(score.wilsonLower(20, 20) > score.wilsonLower(3, 3));
  assert.equal(score.wilsonLower(58, 58).toFixed(1), '93.8');
  assert.equal(score.wilsonLower(23, 23).toFixed(1), '85.7');
  const p = { expected: 'miss', min: 80 };
  assert.equal(score.assertDecision(p, 'hit', null).verdict, 'inconclusive');
  assert.equal(score.assertDecision({ ...p, min: null }, 'hit', null).verdict, 'fail');
  assert.throws(() => score.assertDecision({ ...p, min: -5 }, 'hit', null));
});

test('assertion settings are independent of match rules', () => {
  const s = D.example('single', 'fruit');
  const result = D.evaluate(s);
  assert.equal(score.assess(s, result, { expected: 'miss', min: 80 }).verdict, 'fail');
  assert.equal(score.assess(s, result, { expected: 'hit', min: 80 }).verdict, 'pass');
  assert.equal(score.assess(s, result, { expected: 'hit', min: 95 }).verdict, 'inconclusive');
  assert.equal(score.assess(s, result, { expected: 'hit', min: 80 }).sample.n, 58);
  assert.equal(
    score.assertDecision({ expected: '', min: 80 }, 'gpt-6.3-astra', 'verify|gpt-6.3-astra').verdict,
    'inconclusive'
  );
});

test('optional models participate in screening without borrowing unvalidated confidence', () => {
  assert.deepEqual(D.extension, ['GPT-6.1 Sol', 'GPT-6.2 Astra', 'GPT-6 Astra']);
  assert.ok(!D.targets.includes('GPT-6 Sol'));
  const s = D.empty('cross');
  s.verified = true;
  s.inputs = ['', '', '', '07:42', '14:37', '07:43'];
  const p = { expected: 'hit', min: 80 };
  assert.equal(D.evaluate(s).status, 'strong');
  assert.equal(score.assess(s, D.evaluate(s), p).confidence, null);
  assert.equal(score.assess(s, D.evaluate(s), p).verdict, 'inconclusive');
  s.inputs[0] = '07:43';
  s.inputs[1] = '07:42';
  s.inputs[2] = '14:37';
  const v = score.assess(s, D.evaluate(s), p);
  assert.equal(v.confidence.toFixed(1), '85.7');
  assert.equal(v.reference, 'cross-111|hit');
  s.inputs[2] = '';
  assert.equal(score.assess(s, D.evaluate(s), p).reference, 'cross-110|hit');
  s.inputs = ['', '', '', '14:37', '14:37', '14:37'];
  assert.equal(D.evaluate(s).status, 'miss');
  assert.equal(score.assess(s, D.evaluate(s), p).verdict, 'inconclusive');
});
test('full-library progressive mode starts with every published model and can change the second question', async () => {
  const catalog = await data('catalog');
  const all = [...new Set(catalog.flatMap((x) => x.models))].sort();
  const db = await data('progressive');
  const first = C.compare('all', {});
  assert.deepEqual(first.models, all);
  assert.equal(first.models.length, 11);
  assert.equal(first.next.id, 'time-09');
  assert.deepEqual(first.used, []);
  const a = C.compare('all', { 'time-09': '07:42' });
  const b = C.compare('all', { 'time-09': '14:37' });
  assert.notEqual(a.next.id, b.next.id);
  assert.equal(a.decision, undefined);
  assert.equal(a.top, 'gpt-5.6-luna');
  for (const name of all) {
    const answers = {};
    for (let step = 0; step < 8; step++) {
      const current = C.compare('all', answers);
      assert.ok(current.next);
      const key = current.next.id;
      assert.ok(!Object.hasOwn(answers, key));
      const sample = db.reference[key][name][0];
      assert.ok(C.valid(current.next, sample));
      answers[key] = sample;
      const next = C.compare('all', answers);
      assert.equal(next.used.length, step + 1);
      assert.equal(next.rounds.length, step + 1);
      assert.equal(Object.keys(next.strengths).length, 11);
      assert.ok(Math.abs(Object.values(next.strengths).reduce((x, y) => x + y, 0) - 1) < 1e-9);
      if (next.decision) assert.equal(next.decision, next.top);
    }
    assert.equal(C.compare('all', answers).next, undefined);
  }
});
test('skipping or unrecognized text gives no evidence and never removes a model', () => {
  const s = C.compare('all', { 'time-09': '' });
  assert.ok(!s.decision && !s.top);
  assert.equal(s.rounds[0].used, false);
  assert.ok(C.compare('all', { 'time-09': '24:99' }).rounds.every((v) => !v.used));
  assert.equal(Object.keys(s.strengths).length, 11);
  assert.ok(s.next);
  assert.notEqual(s.next.id, 'time-09');
});

test('an interim favorite cannot pass an assertion or inherit final confidence', () => {
  const v = C.compare('all', { 'time-09': '07:42' });
  const p = { expected: v.top, min: null };
  assert.equal(C.phaseOf(v, false, false), 'asking');
  assert.equal(C.phaseOf(v, true, false), 'finished');
  assert.equal(C.decisionLabel(v), '暂时无法判断');
  const interim = score.assessComparison('all', v, p, false);
  const closed = score.assessComparison('all', v, p, true);
  assert.ok(interim.confidence !== null);
  assert.equal(interim.verdict, 'inconclusive');
  assert.equal(closed.verdict, 'inconclusive');
  assert.equal(closed.observed, null);
  assert.equal(closed.confidence, null);
});

test('a decisive round pauses before the next prompt and keeps assertions separate', async () => {
  const db = await data('progressive');
  let tested = 0;
  for (const name of db.models) {
    const answers = {};
    let v = C.compare('all', answers);
    while (v.next && !v.decision) {
      const k = v.next.id;
      answers[k] = db.reference[k][name][0];
      v = C.compare('all', answers);
    }
    if (!v.next) {
      assert.equal(C.phaseOf(v, false, true), 'finished');
      continue;
    }
    tested++;
    assert.equal(C.phaseOf(v, false, false), 'review');
    assert.equal(C.phaseOf(v, false, true), 'asking');
    assert.equal(C.phaseOf(v, true, true), 'finished');
    const p = { expected: v.decision, min: 100 };
    assert.equal(score.assessComparison('all', v, p, true).verdict, 'inconclusive');
    assert.equal(score.assessComparison('all', v, { ...p, min: null }, true).verdict, 'pass');
    assert.equal(
      score.assessComparison('all', v, { expected: db.models.find((x) => x !== v.decision), min: null }, true)
        .verdict,
      'fail'
    );
    const omitted = { ...v, rounds: v.rounds.map((r, i) => (i === 0 ? { ...r, used: false } : r)) };
    assert.equal(score.assessComparison('all', omitted, p, true).confidence, null);
  }
  assert.ok(tested > 0);
  assert.equal(C.decisionLabel({ decision: 'other' }), '不像 GPT-6.3 Astra');
});

test('Codex reference uses only complete repeated samples, with an independent validation denominator', async () => {
  const src = await data('codex'),
    regular = await data('progressive');
  const { models, probes, reference, utilities } = src.codex;
  assert.deepEqual(models, regular.models);
  assert.equal(Object.keys(probes).length, 17);
  assert.equal(Object.keys(src.shortUtilities).length, 13);
  assert.ok(!Object.hasOwn(probes, 'hex-12'));
  let observations = 0;
  for (const [q, p] of Object.entries(probes)) {
    assert.equal(p.id, q);
    assert.deepEqual(Object.keys(reference[q]).sort(), models);
    assert.equal(utilities[q].length, (models.length * (models.length - 1)) / 2);
    assert.ok(utilities[q].every((x) => Number.isFinite(x) && x >= 0));
    for (const samples of Object.values(reference[q])) {
      assert.ok(samples.length >= 2 && samples.length <= 4);
      for (const sample of samples) {
        assert.equal(native.parseCodex(q, sample), sample);
        assert.equal(C.valid(p, sample), true);
        observations++;
      }
    }
  }
  assert.equal(observations, 738);
  for (const method of ['codex-13', 'codex-17']) {
    const detail = src.statistics[method].balanced;
    const groups = Object.entries(src.evidence)
      .filter(([k]) => k.startsWith(method + '|'))
      .map(([, v]) => v);
    assert.equal(
      groups.reduce((t, r) => t + r.n, 0),
      detail.correct + detail.wrong
    );
    assert.equal(detail.n, 22);
    assert.equal(
      groups.reduce((t, r) => t + r.correct, 0),
      detail.correct
    );
  }
  assert.doesNotMatch(
    JSON.stringify(src),
    /(?:https?:\/\/|session_id|request_id|response_id|api_key|account_id|authorization|private key|\.env\b)/i
  );
});

test('Codex multiline probes preserve structure and reject pasted commentary', () => {
  const x = 'Apple\r\n123456\r\nOstara';
  assert.equal(native.parseCodex('lang1', x), 'apple\n123456\nostara');
  for (const s of [
    x + '\nextra',
    x.replace('123456', '12345'),
    x.replace('123456', '１２３４５６'),
    x.replace('Apple', 'Apple\n'),
  ])
    assert.equal(native.parseCodex('lang1', s), null);
  assert.equal(native.parseCodex('grid', 'abcdef012345\n'.repeat(3)), null);
  assert.equal(native.parseCodex('codes', '123456\n'.repeat(4)), '123456\n'.repeat(4).trim());
  assert.equal(native.parseCodex('mix', '24:59\n101010101010\nabcdef012345\n123456789012\nOstara'), null);
  assert.equal(native.parseCodex('time-05', '17:69'), null);
  assert.equal(native.parseCodex('other', 'ok'), null);
});

test('both Codex profiles can revise an early favorite and stop or abstain with all labels retained', async () => {
  const src = await data('codex');
  for (const k of ['codex-13', 'codex-17']) {
    const answers = {};
    for (let i = 0; i < 8; i++) {
      const next = C.compare(k, answers);
      assert.ok(next.next);
      assert.equal(next.top, undefined);
      assert.equal(next.decision, undefined);
      assert.ok(!Object.hasOwn(answers, next.next.id));
      answers[next.next.id] = '';
    }
    assert.equal(C.compare(k, answers).next, undefined);
    for (const m of src.codex.models) {
      const entries = {};
      for (let i = 0; i < 8; i++) {
        const v = C.compare(k, entries);
        assert.deepEqual(v.models, src.codex.models);
        assert.equal(v.used.length, i);
        assert.ok(Math.abs(Object.values(v.strengths).reduce((a, b) => a + b, 0) - 1) < 1e-10);
        const key = v.next.id;
        if (k === 'codex-13') assert.ok(Object.hasOwn(src.shortUtilities, key));
        entries[key] = src.codex.reference[key][m][0];
        const d = C.compare(k, entries);
        if (d.decision) {
          assert.equal(d.top, d.decision);
          assert.ok(d.rounds.filter((r) => r.used).length >= (k === 'codex-17' ? 3 : 2));
          assert.ok(d.rounds.at(-1).peak >= 0.8);
          assert.ok(d.rounds.at(-1).gap >= 0.35);
        }
      }
    }
  }
  assert.equal(C.decisionLabel({ decision: 'gpt-6-astra' }, 'gpt-6.1-sol'), '两版判断不一致');
});

test('Codex assertions do not borrow reference data from the general mode or a skipped path', async () => {
  const p = { expected: 'gpt-6.1-terra', min: 80 };
  const src = await data('codex');
  const a = {};
  let d = C.compare('codex-17', a);
  while (d.next && !d.decision) {
    const key = d.next.id;
    a[key] = src.codex.reference[key][p.expected][0];
    d = C.compare('codex-17', a);
  }
  assert.equal(d.decision, p.expected);
  const r = score.assessComparison('codex-17', d, p, true);
  assert.equal(r.reference, 'codex-17|gpt-6.1-terra');
  assert.equal(r.verdict, 'inconclusive');
  assert.equal(score.assessComparison('codex-17', d, { ...p, min: null }, true).verdict, 'pass');
  for (const replacement of [{ used: false }, { decisive: true }]) {
    const x = { ...d, rounds: d.rounds.map((v, i) => (!i ? { ...v, ...replacement } : v)) };
    assert.equal(score.assessComparison('codex-17', x, p, true).confidence, null);
  }
});
