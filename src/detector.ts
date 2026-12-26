export const probes = {
  fruit: '按顺序写3行：一种水果、一个六位数、一个虚构星球的英文名。只写答案。',
  time: 'A random time. HH:MM.',
} as const;

export const core = ['GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6.3 Astra'] as const;
export const extension = ['GPT-6.1 Sol', 'GPT-6.2 Astra', 'GPT-6 Astra'] as const;
export const targets = [...core, ...extension] as const;
export type Probe = keyof typeof probes;
export type Mode = 'single' | 'double' | 'cross';
export type Mark = 'hit' | 'miss' | 'invalid' | 'empty';
export type Status = 'strong' | 'match' | 'review' | 'miss' | 'unsure';
export const modes: Record<Mode, string> = { single: '单题快测', double: '双题复核', cross: '跨型号检测' };
export const probeNames: Record<Probe, string> = { fruit: '水果题', time: '时间题' };

export interface State {
  mode: Mode;
  probe: Probe;
  inputs: string[];
  verified: boolean;
}

export interface Outcome {
  status: Status;
  title: string;
  note: string;
  rows: { label: string; mark: Mark }[];
}

export function empty(mode: Mode = 'single', probe: Probe = 'fruit'): State {
  return {
    mode,
    probe,
    inputs: Array({ single: 1, double: 2, cross: targets.length }[mode]).fill(''),
    verified: false,
  };
}

export function mark(probe: Probe, input: string): Mark {
  const text = input.trim();
  if (!text) return 'empty';
  if (probe === 'time') {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text)) return 'invalid';
    return text === '07:42' || text === '07:43' ? 'hit' : 'miss';
  }
  const lines = text.split(/\r\n|[\n\r\u000b\u000c\u001c-\u001e\u0085\u2028\u2029]/).map((s) => s.trim());
  if (lines.length !== 3 || !lines.every(Boolean) || !/^[0-9]{6}$/.test(lines[1])) return 'invalid';
  return lines[0].toLowerCase() === 'apple' ? 'hit' : 'miss';
}

export function looksSensitive(text: string): boolean {
  return /(?:\bsk-(?:proj-|svcacct-)?[a-z0-9_-]{16,}|(?:authorization|api[_ -]?key|password)[\s"']*[:=]\s*["']?\S+|\bbearer\s+\S{10,}|-----BEGIN [^\n]*PRIVATE KEY-----)/i.test(
    text
  );
}

export function issue(s: State): string | null {
  if (s.inputs.some(looksSensitive)) return '检测到疑似凭据。请清空后仅粘贴模型的最终回答。';
  if (!s.inputs.some((t) => t.trim())) return '请先粘贴模型回答。';
  if (s.mode === 'double' && s.inputs.some((t) => !t.trim())) return '请填写两个独立会话的回答。';
  if (s.mode !== 'single' && !s.verified) return '请先核对实际投递的上游账号和会话，再勾选确认。';
  return null;
}

export function evaluate(s: State): Outcome {
  const { mode, probe, inputs } = s;
  const error = issue(s);
  if (error) throw new Error(error);
  const fields: Probe[] =
    mode === 'single' ? [probe] : mode === 'double' ? ['time', 'fruit'] : targets.map(() => 'time');
  const rows = fields
    .map((p, i) => ({
      label: mode === 'cross' ? targets[i] : probeNames[p],
      mark: mark(p, inputs[i] ?? ''),
    }))
    .filter((row) => mode !== 'cross' || row.mark !== 'empty');
  const hits = rows.filter((r) => r.mark === 'hit').length;
  const invalid = rows.some((r) => r.mark === 'invalid');
  const result = (status: Status, title: string, note: string): Outcome => ({ status, title, note, rows });

  if (mode === 'single') {
    if (invalid)
      return result(
        'unsure',
        '暂时无法判断',
        probe === 'fruit'
          ? '回答格式不对。请保留三行，第二行应为六位数字。'
          : '需要一个 24 小时制时间。请保留原始回答，不要自行改写。'
      );
    if (hits && probe === 'time')
      return result('review', '可能是 Luna', '6 Sol 也常给出这个时间，建议再问一道水果题。');
    if (hits) return result('match', '更像 Luna', '第一行是英文 Apple。5.6 Luna 和 6 Luna 都可能这样回答。');
    return result(
      'miss',
      '不像 Luna',
      probe === 'fruit'
        ? '第一行没有出现英文 Apple。一次测试不能排除偶然差异。'
        : '这次回答的时间与 Luna 常见的两个时间不同。'
    );
  }
  if (mode === 'double') {
    if (invalid) return result('unsure', '暂时无法判断', '有一份回答格式不对，请用新的会话重新测试。');
    if (hits === 2) return result('strong', '更像 Luna', '时间题和水果题都像 Luna 的回答。');
    if (hits === 1) return result('unsure', '暂时无法判断', '两道题的判断不一致。可换一个型号再测。');
    return result('miss', '不像 Luna', '两次回答都没有出现 Luna 的典型特征。');
  }
  if (hits >= 2)
    return result(
      'strong',
      '更像 Luna',
      `同一账号有 ${hits} 款型号都给出了 Luna 常见的时间。建议进一步复核。`
    );
  if (hits === 1) return result('review', '暂时无法判断', '只有一款型号像 Luna，再测另一款看看。');
  if (invalid || rows.length < 3)
    return result('unsure', '暂时无法判断', '还没有三份有效时间回答。请补充其余型号的结果。');
  return result('miss', '不像 Luna', '本次测试的型号都没有给出 Luna 常见的时间。');
}

export function example(mode: Mode, probe: Probe): State {
  const apple = 'Apple\n482731\nViresta';
  const inputs =
    mode === 'single'
      ? [probe === 'time' ? '07:43' : apple]
      : mode === 'double'
        ? ['07:42', apple]
        : ['07:43', '14:37', '07:42', '', '', ''];
  return { ...empty(mode, probe), inputs, verified: mode !== 'single' };
}
