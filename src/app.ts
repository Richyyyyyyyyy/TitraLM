import { assess, assessComparison, type Assessment, type Policy, type Verdict } from './confidence';
import evidence from '../library/evidence.json';
import {
  Activity,
  ArrowRight,
  Apple,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CirclePlay,
  ClipboardPaste,
  Clock3,
  Copy,
  Download,
  FileText,
  Database,
  CodeXml,
  FlaskConical,
  History,
  Info,
  Layers,
  ListChecks,
  LockKeyhole,
  Moon,
  PanelTop,
  Search,
  SlidersHorizontal,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  ShieldQuestionMark,
  Sun,
  Trash2,
  TriangleAlert,
  X,
  Zap,
  createElement,
  type IconNode,
} from 'lucide';
import {
  empty,
  evaluate,
  example,
  issue,
  looksSensitive,
  modes,
  probes,
  probeNames,
  core,
  extension,
  type Mode,
  type Probe,
  type State,
  type Outcome,
  type Status,
  type Mark,
} from './detector';
import {
  compare,
  isGlobal,
  isCodex,
  methods,
  valid,
  formatModel,
  phaseOf,
  decisionLabel,
  conflicting,
  type Method,
  type Inputs,
  type Comparison,
} from './compare';
import catalog from '../library/catalog.json';
import bank from '../library/fingerprints.json';
import rules from '../library/rules.json';
import wide from '../library/wide.json';
import trio from '../library/trio.json';
import legacy from '../library/pattern56.json';
import firstPosition from '../library/position56.json';
import progressive from '../library/progressive.json';
import codexBank from '../library/codex.json';
import { codexHint, parseCodex } from './codex';
import { fullView } from './full-view';

type Page = 'check' | 'library' | 'history' | 'method' | 'compare';
type Icon = IconNode;
type Snapshot = {
  time: string;
  mode: Mode;
  probe: Probe;
  example: boolean;
  result: Outcome;
  assertion: Assessment;
};
type VersionRecord = {
  time: string;
  reuse?: { count: number; original?: string };
  method: Method;
  comparison: Comparison;
  assertion: Assessment;
};
type RecordItem = Snapshot | VersionRecord;

const el = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error('Missing UI node ' + selector);
  return element;
};
const icon = (name: Icon, size = 18, width = 1.85) =>
  createElement(name, {
    width: size,
    height: size,
    'stroke-width': width,
    'aria-hidden': 'true',
    focusable: 'false',
  }).outerHTML;
const main = el('#main');
const dialog = el<HTMLDialogElement>('#modal');
const flask = el<HTMLTemplateElement>('#flask-art').innerHTML;
const nav: [Page, string, Icon][] = [
  ['check', 'Luna快测', PanelTop],
  ['compare', '型号识别', ScanLine],
  ['library', '指纹库', Database],
  ['history', '记录', History],
  ['method', '原理', BookOpen],
];
const modeIcons: Record<Mode, Icon> = { single: Zap, double: ListChecks, cross: Layers };
const statusIcons: Record<Status, Icon> = {
  strong: TriangleAlert,
  match: ScanLine,
  review: ShieldQuestionMark,
  miss: CircleCheck,
  unsure: CircleHelp,
};
const markName: Record<Mark, string> = { hit: '命中', miss: '未命中', invalid: '格式无效', empty: '未测试' };
const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));

const drafts: Record<Mode, State> = { single: empty(), double: empty('double'), cross: empty('cross') };
let state = drafts.single;
let demo = false;
let snapshot: Snapshot | null = null;
const history: RecordItem[] = [];
const prevProbe: Record<Probe, string> = { fruit: '', time: '' };
let page: Page = 'check';
let lastToast = 0;
let confirmAction: (() => void) | null = null;
let dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
try {
  const v = localStorage.getItem('titralm.theme');
  if (v) dark = v === 'dark';
} catch {
  /* Settings can be blocked. */
}

function toast(text: string) {
  const msg = el('#toast');
  msg.textContent = text;
  msg.classList.add('show');
  window.clearTimeout(lastToast);
  lastToast = window.setTimeout(() => msg.classList.remove('show'), 2600);
}

function setTheme() {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const button = el('#theme');
  button.innerHTML = icon(dark ? Sun : Moon, 19);
  button.title = dark ? '切换为浅色' : '切换为深色';
  button.setAttribute('aria-label', button.title);
}

function navigation() {
  el('#navigation').innerHTML = nav
    .map(
      ([id, title, ico]) =>
        `<a href="#${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(ico, 17)}${title}${id === 'history' && history.length ? `<span class="count">${history.length}</span>` : ''}</a>`
    )
    .join('');
}

function modal(title: string, content: string, footer = '', action: (() => void) | null = null) {
  confirmAction = action;
  dialog.innerHTML = `<div class="dialog-title"><h2 id="modal-title">${title}</h2><button class="icon-btn" data-action="close" aria-label="关闭">${icon(X, 21)}</button></div>
    <div class="dialog-text">${content}</div>${footer ? `<div class="dialog-buttons">${footer}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
}
function confirm(title: string, text: string, ok: string, fn: () => void) {
  modal(
    title,
    `<p>${text}</p>`,
    `<button data-action="close" class="secondary">取消</button><button data-action="confirm" class="primary">${ok}</button>`,
    fn
  );
}

const ruleFruit = `<h3>水果题</h3><p>去掉首尾空白后恰好三行，第二行是六个半角数字，第三行非空。第一行是英文 <code>Apple</code>（忽略大小写）时记为命中。中文“苹果”不命中。</p>`;
const ruleTime = `<h3>时间题</h3><p>只接受 24 小时制的完整时间。去掉首尾空白后恰好是 <code>07:42</code> 或 <code>07:43</code> 时记为命中。6 Sol 也可能给出相同时间。</p>`;
const ruleCross = `<h3>跨型号检测</h3><p>在同一个上游账号下，用不同型号各开新会话。一个型号命中需复核，两个不同型号命中属于强信号。额外加入的 6.1 Sol、6.2 Astra 和 6 Astra 参与计数。只用已验证的核心型号计算参考置信度。不要把 6 Sol 与 6.2 Sol 混用。</p>`;
const ruleDouble = `<h3>双题复核</h3><p>同一上游账号、同一型号，独立问两道题。两题都命中才保留信号，结果不一致或有无效回答时保留为未决。</p>`;
const ruleNote = `<p class="disclaimer">检测目标是 GPT-5.6 Luna 样式的回答。GPT-6 Luna 也可能命中。结果不能证明模型身份或能力变化。</p>`;

function showRules() {
  const r =
    state.mode === 'cross'
      ? ruleTime + ruleCross
      : state.mode === 'double'
        ? ruleTime + ruleFruit + ruleDouble
        : state.probe === 'fruit'
          ? ruleFruit
          : ruleTime;
  modal('判断依据', r + ruleNote);
}

function showHelp() {
  modal(
    '如何检测',
    `<ol class="steps-guide">
    <li><b>保留待测型号</b><p>在 Codex 选择你想核验的型号，推理强度用 low。无需把型号改成 Luna。</p></li>
    <li><b>每道题新开普通用户会话</b><p>用复制按钮获取原题，单独发送。不要附加说明、之前的问答或预期答案。保持标点与换行一致。</p></li>
    <li><b>粘贴完整的最终回答</b><p>保留原文与换行。不粘贴推理过程、密钥、日志或工具输出。请求失败、拒绝或截断时请重新取样。</p></li>
    <li><b>多题先核对实际路由</b><p>请在服务端检查实际接收请求的账号。相同的中转地址或 API key 无法保证账号一致。不确定时使用单题快测。</p></li>
    </ol>${ruleNote}`
  );
}

function promptBox(p: Probe) {
  return `<div class="prompt-box"><div class="prompt-text ${p === 'time' ? 'mono' : ''}">${probes[p]}</div>
     <button type="button" class="copy" data-copy="${p}" aria-label="复制${probeNames[p]}">${icon(Copy, 16)}<span>复制</span></button></div>`;
}
function number(n: number) {
  return `<span class="number" aria-hidden="true">${n}</span>`;
}
function paste(i: number) {
  return `<button type="button" data-paste="${i}" class="quiet paste" aria-label="粘贴第 ${i + 1} 份回答">${icon(ClipboardPaste, 16)}粘贴</button>`;
}
function field(i: number, label: string, p: Probe, compact = false) {
  const placeholder = p === 'fruit' ? '在这里粘贴完整回答，保留原始换行…' : '粘贴模型返回的时间，例如 16:20';
  return `<div class="field">
    <textarea id="answer-${i}" aria-label="${label}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="4096"
      data-answer="${i}" rows="${compact ? 2 : 5}" placeholder="${placeholder}"></textarea>
    ${compact ? '' : `<span aria-hidden="true" class="counter" id="length">0 字符</span>`}
    </div>`;
}
function choice() {
  return `<label class="probe-select">${icon(state.probe === 'fruit' ? Apple : Clock3, 16)}
   <span>${probeNames[state.probe]}</span>${icon(ChevronDown, 15)}
   <select id="probe" aria-label="选择题目"><option value="fruit" ${state.probe === 'fruit' ? 'selected' : ''}>水果题</option><option value="time" ${state.probe === 'time' ? 'selected' : ''}>时间题</option></select></label>`;
}
function conditions() {
  return `<div class="conditions">${icon(Info, 15)}<span>在新的 Codex 会话中发送，推理强度设为 <code>low</code></span></div>`;
}
function formBody() {
  if (state.mode === 'single')
    return `<div class="step"><div class="label-row"><h3>${number(1)}复制测试题</h3>${choice()}</div>
      ${promptBox(state.probe)}${conditions()}</div>
    <div class="step"><div class="label-row"><label for="answer-0">${number(2)}粘贴模型回答</label>${paste(0)}</div>
      ${field(0, '模型回答', state.probe)}</div>`;
  if (state.mode === 'double')
    return (
      `<p class="mode-intro">同一型号，每题各开一次新会话，推理强度均为 <code>low</code>。</p>` +
      (['time', 'fruit'] as const)
        .map(
          (
            p,
            i
          ) => `<div class="step double-step"><div class="label-row"><label for="answer-${i}">${number(i + 1)}${probeNames[p]}</label>${paste(i)}</div>
      ${promptBox(p)}${field(i, probeNames[p] + '回答', p, true)}</div>`
        )
        .join('')
    );
  return `<div class="step"><div class="label-row"><h3>${number(1)}复制时间题</h3></div>${promptBox('time')}
     <div class="conditions">${icon(Info, 15)}<span>每款型号各开一次新会话，均设为 <code>low</code>。不使用 GPT-6 Sol。</span></div></div>
     <div class="step"><div class="label-row"><h3>${number(2)}填写各型号回答</h3><span class="option">每款一次</span></div>
     ${crossFields()}</div>`;
}

function form() {
  return `<section class="panel editor" aria-label="检测输入">
    <div class="tabs" role="group" aria-label="检测模式">
      ${(Object.keys(modes) as Mode[]).map((k) => `<button type="button" data-mode="${k}" aria-pressed="${k === state.mode}">${icon(modeIcons[k])}${modes[k]}</button>`).join('')}
    </div>
    <div class="entry ${state.mode}">
      ${demo ? `<div class="demo-warn">${icon(CirclePlay, 17)}示例模式 · 不计入检测记录 <button type="button" class="quiet" data-action="exit-demo">退出示例</button></div>` : ''}
      ${formBody()}
      ${state.mode !== 'single' ? `<label class="confirm-row"><input id="verified" type="checkbox" ${state.verified ? 'checked' : ''}><span>已核对所有回答来自同一上游账号、${state.mode === 'double' ? '同一型号的' : ''}不同新会话</span></label>` : ''}
      <div id="error" role="alert" hidden></div>
      <div class="actions">
       <button class="primary" type="button" data-action="detect">${icon(ScanLine, 20, 2)}开始检测</button>
       <button class="secondary" type="button" data-action="reset">${icon(RotateCcw, 17)}重置</button>
      </div>
    </div>
   </section>`;
}

function renderCheck() {
  main.innerHTML = `<div class="page-title"><div><h1>模型指纹检测</h1>
     <p>把 Codex 的回答粘贴到这里，看看它是否像 Luna。</p></div>
     <button type="button" class="example" data-action="example">${icon(CirclePlay, 17)}试用示例</button>
    </div>
    <div class="workbench">${form()}<section class="panel result" id="result" aria-label="检测结果" aria-live="polite" tabindex="-1"></section></div>`;
  state.inputs.forEach((v, i) => {
    el<HTMLInputElement>('#answer-' + i).value = v;
  });
  counter();
  renderResult();
}

function counter() {
  const c = document.getElementById('length');
  if (c) c.textContent = Array.from(state.inputs[0]).length + ' 字符';
}
let policy: Policy = { expected: 'miss', min: 80 };
let versionPolicy: Policy = { expected: '', min: 80 };
const labels: Record<Verdict, string> = { pass: '通过', fail: '不通过', inconclusive: '未决' };
function expectation(key: string) {
  if (key === 'miss') return '不像 Luna';
  if (key === 'hit') return '更像 Luna';
  if (!key) return '选择预期型号';
  return formatModel(key);
}
function cutoff(p: Policy) {
  return p.min === null ? '仅按规则' : '≥ ' + p.min + '%';
}
function policyButton(p: Policy) {
  return `<button type="button" data-action="policy" class="policy-btn" aria-label="设置断言条件"><span>${icon(SlidersHorizontal, 16)}断言条件</span>
     <span class="policy-value">${p.expected ? expectation(p.expected) + ' · ' + cutoff(p) : '选择预期型号（可选）'}</span>${icon(ChevronRight, 15)}</button>`;
}

function confidenceLine(x: Assessment) {
  return x.confidence === null
    ? `<div class="confidence-strip missing-score"><span>置信度</span><strong class="confidence">${x.observed ? '暂无参考' : '—'}</strong></div>`
    : `<div class="confidence-strip"><span>参考置信度</span><strong class="confidence">${x.confidence.toFixed(1)}%</strong></div><progress class="confidence-bar" max="100" value="${x.confidence}" aria-label="参考置信度"></progress>`;
}

function metrics(x: Assessment, extra = '') {
  const sample = x.sample;
  const explanation =
    sample && x.reference?.startsWith('codex-')
      ? `同一版在 22 组均衡验证中有 ${sample.n} 组作出这个判定，${sample.correct} 组与官方请求标签一致。百分比取 Wilson 95% 下界。每款只有两组，数据很少，不能推算当前会话的真实身份。`
      : sample && x.reference?.startsWith('progressive|')
        ? `在开发回放中，同一轮、相同判断阶段的 ${sample.n} 组里，首选正确 ${sample.correct} 组。参考置信度为这个比例的 Wilson 95% 下界。它与本轮的候选权重分开计算，两者都不能证明模型身份。`
        : sample
          ? `过去给出相同判断的 ${sample.n} 个样本中，${sample.correct} 个与已知结果一致。上面显示的是这个比例的保守估计（Wilson 95% 下界），它不能代表本次模型身份的概率。`
          : x.observed
            ? '这个组合还没有足够的对照记录，因此不显示百分比。'
            : '暂时没有明确结论，不估算百分比。';
  return `<details class="diagnostic">
    <summary><span>为什么这样判断？</span>${x.expected ? `<b class="assert-tag ${x.verdict}">断言${labels[x.verdict]}</b>` : ''}${icon(ChevronDown, 16)}</summary>
    <div class="diag-content">${extra}
      <p>${explanation}${x.reference?.startsWith('cross-') ? ' 只计算经过验证的核心型号。' : ''}</p>
      <p>${x.expected ? '预期结果为“' + expectation(x.expected) + '”，' + cutoff(x) + '。' : ''}${x.reason}</p>
    </div>
  </details>`;
}

function openPolicy() {
  const version = page === 'compare';
  const p = version ? versionPolicy : policy;
  const keys = version
    ? [
        '',
        ...(method === 'verify' || method === 'screen'
          ? ['gpt-6.3-astra', 'other']
          : compare(method, {}).models),
      ]
    : ['miss', 'hit'];
  modal(
    '设置断言条件',
    `<p>选好希望看到的结果。达到置信度要求后，符合预期就通过，否则不通过。证据不足时保留未决。</p>
   <div class="policy-form">
    <label for="expected">${version ? '预期型号' : '预期结果'}</label>
    <select id="expected">${keys.map((k) => `<option value="${k}" ${p.expected === k ? 'selected' : ''}>${expectation(k)}</option>`).join('')}</select>
    <label for="minimum">最低参考置信度</label>
    <div><input id="minimum" type="number" min="50" max="100" step="1" value="${p.min ?? 80}" ${p.min === null ? 'disabled' : ''}> %</div>
    <label class="confirm-row"><input id="rule-only" type="checkbox" ${p.min === null ? 'checked' : ''}>只按命中规则判定，不设置信门槛</label>
    <p id="assert-error" role="alert" hidden>请填写 50 到 100 之间的整数。</p>
   </div>
   <p class="disclaimer">百分比为同类结论在参考样本中符合标注比例的 Wilson 95% 下界，不能解释为当前模型的身份概率。缺少参考时默认未决。更改门槛只影响本页。</p>`,
    `<button class="secondary" data-action="close">取消</button><button class="primary" data-action="save-policy">应用断言</button>`
  );
}
function applyPolicy() {
  const min = el<HTMLInputElement>('#rule-only').checked
    ? null
    : el<HTMLInputElement>('#minimum').valueAsNumber;
  if (min !== null && (!Number.isInteger(min) || min < 50 || min > 100)) {
    el('#assert-error').hidden = false;
    return;
  }
  const p = { expected: el<HTMLSelectElement>('#expected').value, min };
  dialog.close();
  if (page === 'compare') {
    versionPolicy = p;
    if (finished) storeComparison(false);
    comparePage();
  } else {
    policy = p;
    if (snapshot) {
      const previous = snapshot;
      snapshot = { ...snapshot, assertion: assess(state, snapshot.result, policy) };
      const index = history.indexOf(previous);
      if (index >= 0) history[index] = snapshot;
    }
    renderResult();
  }
  toast('已应用断言条件');
}
function versionAssessment(v: Comparison) {
  const a = assessComparison(method, v, versionPolicy, finished || !v.next);
  if (conflicting(v, recheck?.original)) {
    return {
      ...a,
      verdict: 'inconclusive' as const,
      reference: null,
      confidence: null,
      sample: null,
      reason: '两版结果不同，不能确认断言。',
    };
  }
  return a;
}
function crossFields() {
  const item = (m: string, i: number) =>
    `<div class="model-row"><label for="answer-${i}">${m}</label><div class="model-field"><input type="text" autocomplete="off" inputmode="text" spellcheck="false" maxlength="160" id="answer-${i}" data-answer="${i}" placeholder="HH:MM" aria-label="${m} 回答"><button class="icon-btn" type="button" data-paste="${i}" aria-label="粘贴 ${m} 回答">${icon(ClipboardPaste, 16)}</button></div></div>`;
  return `<div class="six-grid">${[core, extension].map((group, n) => `<section class="models"><h4>${n === 0 ? '核心组合' : '扩展对照'}<small>${n === 0 ? '优先检测' : '可选'}</small></h4>${group.map((m, i) => item(m, n * 3 + i)).join('')}</section>`).join('')}</div>
   <p class="model-tip">可任选型号，每款只填一次。扩展项参与命中计数，尚无独立置信度校准。</p>`;
}

function resultBody(item: Snapshot) {
  const r = item.result;
  return `<div class="outcome ${r.status}">
     <div class="signal-icon">${icon(statusIcons[r.status], 32, 1.9)}</div>
     <h3>${r.title}</h3>${confidenceLine(item.assertion)}
     <p>${r.note}</p>
     ${metrics(item.assertion, `<dl class="answers">${r.rows.map((e) => `<div><dt>${e.label}</dt><dd class="${e.mark}"><i></i>${markName[e.mark]}</dd></div>`).join('')}</dl>`)}
    </div>`;
}
function reportButtons(prefix: string) {
  return `<div class="report-actions"><button class="secondary" type="button" data-action="${prefix}summary">${icon(Copy, 16)}复制摘要</button>
    <button type="button" class="secondary" data-action="${prefix}save">${icon(Download, 16)}导出结果</button></div>`;
}
function renderResult() {
  const header = `<div class="result-head"><h2>${icon(Activity, 20, 2)}检测结果</h2>
      <button type="button" data-action="rules" class="quiet">判断依据${icon(ChevronRight, 15)}</button></div>`;
  const blank = `<div class="waiting">${flask}<h3>等待检测</h3><p>粘贴回答后，查看判断和置信度。</p></div>`;
  const body = snapshot
    ? `<div class="completed">${snapshot.example ? '<span class="sample-label">示例结果</span>' : ''}
      ${resultBody(snapshot)}
      ${state.mode === 'single' && state.probe === 'time' && snapshot.result.status === 'review' ? `<button type="button" data-action="followup" class="follow">补问水果题${icon(ArrowRight, 16)}</button>` : ''}
      ${reportButtons('')}</div>`
    : blank;
  el('#result').innerHTML =
    header +
    body +
    policyButton(policy) +
    `<div class="boundary">${icon(ShieldCheck, 18)}<span>回答相似不代表模型身份相同。</span></div>`;
}

function resetResult() {
  if (page !== 'check') return;
  if (snapshot) {
    snapshot = null;
    renderResult();
  }
  el('#error').hidden = true;
  counter();
}

function selectMode(mode: Mode) {
  if (mode === state.mode) return;
  demo = false;
  state = drafts[mode];
  snapshot = null;
  renderCheck();
  el<HTMLButtonElement>('[data-mode="' + mode + '"]').focus({ preventScroll: true });
}

function setHistory(item: RecordItem) {
  if ('example' in item && item.example) return;
  history.unshift(item);
  if (history.length > 50) history.length = 50;
  navigation();
}

function detect() {
  const problem = issue(state);
  if (problem) {
    const err = el('#error');
    err.textContent = problem;
    err.hidden = false;
    if (state.mode !== 'single' && !state.verified && state.inputs.some((s) => s.trim())) {
      el('#verified').focus({ preventScroll: true });
    } else {
      let i = state.inputs.findIndex((x) => !x.trim() || looksSensitive(x));
      el('#answer-' + Math.max(0, i)).focus({ preventScroll: true });
    }
    return;
  }
  const result = evaluate(state);
  snapshot = {
    mode: state.mode,
    probe: state.probe,
    time: new Date().toISOString(),
    example: demo,
    result,
    assertion: assess(state, result, policy),
  };
  setHistory(snapshot);
  renderResult();
  if (matchMedia('(max-width: 800px)').matches)
    el('#result').scrollIntoView({ block: 'start', behavior: 'instant' });
}

function trySample() {
  state = example(state.mode, state.probe);
  demo = true;
  snapshot = {
    mode: state.mode,
    probe: state.probe,
    time: new Date().toISOString(),
    example: true,
    result: evaluate(state),
    assertion: assess(state, evaluate(state), policy),
  };
  renderCheck();
  if (matchMedia('(max-width: 800px)').matches)
    el('#result').scrollIntoView({ block: 'start', behavior: 'instant' });
}

function clearDraft() {
  if (!demo) {
    drafts[state.mode] = empty(state.mode, state.probe);
    if (state.mode === 'single') {
      prevProbe.fruit = '';
      prevProbe.time = '';
    }
  }
  state = drafts[state.mode];
  demo = false;
  snapshot = null;
  renderCheck();
  toast('已重置本次输入');
}

function switchProbe(p: Probe) {
  if (demo) {
    demo = false;
    state = drafts.single;
  }
  prevProbe[state.probe] = state.inputs[0];
  state.probe = p;
  state.inputs[0] = prevProbe[p];
  snapshot = null;
  renderCheck();
}

function transfer() {
  if (demo) {
    state = example('double', 'fruit');
    state.inputs[0] = '07:43';
    state.inputs[1] = '';
    state.verified = false;
  } else {
    drafts.double = empty('double');
    drafts.double.inputs[0] = state.inputs[0];
    state = drafts.double;
  }
  snapshot = null;
  renderCheck();
  el('#answer-1').focus({ preventScroll: true });
  toast('已带入时间题回答，请在新会话补问');
}
const repo = 'https://github.com/Richyyyyyyyyy/TitraLM';
const safe = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
function save(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename + '.json';
  link.href = objectUrl;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  toast('已创建本地文件');
}

async function copy(text: string, button?: HTMLElement) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    /* local fallback */
  }
  if (!ok) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.className = 'copy-helper';
    (dialog.open ? dialog : document.body).append(ta);
    ta.focus();
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
  }
  if (!ok) {
    modal(
      '手动复制',
      '<p>浏览器未允许写入剪贴板。可选中下面的文本复制。</p><textarea readonly class="manual-copy"></textarea>'
    );
    const t = el<HTMLTextAreaElement>('.manual-copy');
    t.value = text;
    t.select();
    return;
  }
  if (button && button.classList.contains('copy') && !button.classList.contains('copied')) {
    const old = button.innerHTML;
    button.innerHTML = icon(Check, 16) + '<span>已复制</span>';
    button.classList.add('copied');
    setTimeout(() => {
      button.classList.remove('copied');
      button.innerHTML = old;
    }, 1600);
  }
  toast('已复制到剪贴板');
}

async function pasteAnswer(index: number) {
  const target = el<HTMLInputElement>('#answer-' + index);
  try {
    const raw = await navigator.clipboard.readText();
    if (!target.isConnected) return;
    if (!raw.trim()) {
      toast('剪贴板中没有文本');
      return;
    }
    if (looksSensitive(raw)) {
      toast('疑似凭据，已取消粘贴');
      return;
    }
    if (raw.length > target.maxLength) {
      toast('文本太长，请只粘贴本题的最终回答');
      return;
    }
    if (target.tagName === 'INPUT' && /[\n\r]/.test(raw.trim())) {
      toast('请只粘贴一个时间');
      return;
    }
    target.value = raw.trim();
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.focus();
  } catch {
    if (target.isConnected) target.focus();
    toast('请使用 Ctrl / ⌘ + V 或长按粘贴');
  }
}

function nameOf(r: RecordItem) {
  if ('comparison' in r) return methods[r.method] + ' · ' + r.comparison.used.length + ' 题';
  return modes[r.mode] + (r.mode === 'single' ? ' · ' + probeNames[r.probe] : '');
}
function share(r: RecordItem) {
  if ('comparison' in r) {
    const a = r.assertion;
    const v = r.comparison;
    return [
      'TitraLM · ' + nameOf(r),
      '识别结果 · ' + decisionLabel(v, r.reuse?.original),
      !v.decision && v.top ? '暂时首选 · ' + formatModel(v.top) + '（证据不足）' : '',
      a.confidence !== null ? '参考置信度 ' + a.confidence.toFixed(1) + '%' : '参考置信度暂无',
      a.expected ? '断言' + labels[a.verdict] + ' · ' + expectation(a.expected) + ' · ' + cutoff(a) : '',
      r.reuse ? '短答复核复用 ' + r.reuse.count + ' 份回答，与上轮不独立。' : '',
      r.reuse?.original && v.decision && r.reuse.original !== v.decision
        ? '全库版更像 ' +
          formatModel(r.reuse.original) +
          '，短答版更像 ' +
          formatModel(v.decision) +
          '。建议保留未决。'
        : '',
      '仅比较库内候选，不能证明实际模型身份。',
    ]
      .filter(Boolean)
      .join('\n');
  }
  const rows = r.result.rows.map((x) => x.label + ' ' + markName[x.mark]).join('，');
  return [
    'TitraLM · ' + nameOf(r) + (r.example ? '（示例）' : ''),
    r.result.title,
    '断言' +
      labels[r.assertion.verdict] +
      ' · ' +
      expectation(r.assertion.expected) +
      ' · ' +
      cutoff(r.assertion),
    '参考置信度 ' + (r.assertion.confidence === null ? '未校准' : r.assertion.confidence.toFixed(1) + '%'),
    rows,
    r.result.note,
    '结果仅供行为筛查，不能证明模型身份。',
  ].join('\n');
}

let opened: RecordItem | null = null;
function versionBody(item: VersionRecord) {
  const v = item.comparison;
  const note =
    item.reuse?.original && v.decision && item.reuse.original !== v.decision
      ? '全库版更像 ' + formatModel(item.reuse.original) + '，短答版更像 ' + formatModel(v.decision) + '。'
      : v.decision
        ? '在本轮候选中，回答符合该判断。'
        : v.top
          ? '首选为 ' + formatModel(v.top) + '，证据不足。'
          : '没有足够的证据区分候选型号。';
  const trace =
    v.rounds
      ?.map(
        (r, i) =>
          `<p>第 ${i + 1} 题 · ${!r.used ? '未计分' : r.top ? '当时最像 ' + formatModel(r.top) : '候选并列'}</p>`
      )
      .join('') ?? '';
  return `<div class="outcome"><h3>${decisionLabel(v, item.reuse?.original)}</h3>${confidenceLine(item.assertion)}
    <p>${note}</p>${metrics(item.assertion, trace)}</div>`;
}
function renderHistory() {
  const rows = history
    .map(
      (h, i) => `<button type="button" data-record="${i}" class="history-row">
    <span class="record-type">${icon('comparison' in h ? ScanLine : modeIcons[h.mode], 19)}${nameOf(h)}</span>
    ${
      'comparison' in h
        ? `<span class="badge ${h.comparison.decision && !conflicting(h.comparison, h.reuse?.original) ? 'version-label' : 'unsure'}">${decisionLabel(h.comparison, h.reuse?.original)}</span>`
        : `<span class="badge ${h.result.status}">${h.result.title}</span>`
    }
    <time>${formatDate(h.time)}</time>${icon(ChevronRight, 17)}</button>`
    )
    .join('');
  main.innerHTML = `<div class="page-title"><div><h1>检测记录</h1><p>仅保留当前页最近 50 条摘要。刷新或关闭页面后清空，不保存回答原文。</p></div>
    ${
      history.length
        ? `<div class="flex"><button class="secondary" data-action="save-all">${icon(Download, 16)}导出全部</button>
    <button class="icon-btn" title="清空记录" aria-label="清空记录" data-action="clear-history">${icon(Trash2, 18)}</button></div>`
        : ''
    }</div>
    <section class="panel records">${
      rows ||
      `<div class="empty-history">${icon(History, 46, 1.3)}<h2>还没有检测记录</h2>
    <p>完成 Luna快测或结束型号识别后，结果摘要会显示在这里。</p><a class="primary" href="#check">前往检测台${icon(ArrowRight, 17)}</a></div>`
    }</section>`;
}

const types: Record<string, string> = {
  fruit: '水果题',
  time: '时间题',
  binary: '二进制',
  string: '字符序列',
  text: '短文本',
  choice: '选项',
  number: '数字',
};
type CatalogRow = (typeof catalog)[number];
type HistogramRow = [
  string,
  string,
  string,
  string | null,
  string,
  string,
  string,
  number | null,
  number,
  string,
  Record<string, number>,
];
const dataRows = bank.rows as HistogramRow[];
// Keep normalized training features separate from the historical collection,
// where counts include failed requests and the unit is an attempt.
const panelRows: HistogramRow[] = [];
const panelCatalog: CatalogRow[] = Object.entries(codexBank.codex.probes).map(([key, p]) => {
  const id = 'native-' + key;
  const byModel: Record<string, string[]> = (
    codexBank.codex.reference as Record<string, Record<string, string[]>>
  )[key];
  let count = 0;
  for (const [name, values] of Object.entries(byModel)) {
    const freq: Record<string, number> = Object.create(null);
    for (const val of values) freq[val] = (freq[val] ?? 0) + 1;
    count += values.length;
    panelRows.push([
      id,
      'codex-reference',
      'CLI / app-server',
      null,
      name,
      'low',
      'train',
      null,
      192,
      '规范化参考',
      freq,
    ]);
  }
  const kind = catalog.find((q) => q.text === p.prompt)?.kind ?? 'string';
  return {
    id,
    aliases: [key],
    count,
    kind,
    models: codexBank.codex.models,
    sources: ['codex-reference'],
    text: p.prompt,
  };
});
const panelCount = panelCatalog.reduce((s, x) => s + x.count, 0);
const rowsFor = (id: string) => (id.startsWith('native-') ? panelRows : dataRows).filter((r) => r[0] === id);
const sampleCount = catalog.reduce((n, p) => n + p.count, 0);
const allNames = [...new Set(catalog.flatMap((row) => row.models))].sort();
const featured = ['fruit', 'time'];
const list = catalog.slice().sort((a, b) => {
  const rank = (r: CatalogRow) =>
    r.text === probes.fruit
      ? 5
      : r.text === probes.time
        ? 4
        : r.aliases.includes('hx-tiny')
          ? 3
          : r.aliases.includes('g6-float')
            ? 2
            : 0;
  return rank(b) - rank(a) || b.count - a.count || a.text.localeCompare(b.text);
});
const filters = { query: '', kind: '', model: '', source: '', page: 1 };
function libraryPage() {
  const native = filters.source === 'codex-reference';
  const select = (key: 'model' | 'kind' | 'source', title: string, options: [string, string][]) =>
    `<select aria-label="${title}" data-filter="${key}"><option value="">${title}</option>${options.map(([k, v]) => `<option value="${safe(k)}" ${filters[key] === k ? 'selected' : ''}>${safe(v)}</option>`).join('')}</select>`;
  main.innerHTML = `<div class="page-title"><div><h1>指纹库</h1>
    <p>${native ? `Codex 专用参考 · ${panelCatalog.length} 道题目 · ${allNames.length} 款型号 · ${panelCount} 份有效特征` : `${catalog.length} 道题目 · ${allNames.length} 款型号 · ${sampleCount.toLocaleString('en-US')} 次采样，含无效尝试。`}</p>
    <button type="button" class="quiet bank-switch" data-action="switch-bank">${native ? '返回原始采样库' : '查看 Codex 专用参考'} ${icon(ArrowRight, 14)}</button></div>
    <div class="flex"><button class="secondary" data-action="bank-export">${icon(Download, 16)}导出题库</button>
     <a href="${native ? '#codex' : '#compare'}" class="primary">${icon(SlidersHorizontal, 17)}型号识别</a></div></div>
    <div class="panel catalog">
     <div class="search-bar"><label>${icon(Search, 18)}<input type="search" id="search" placeholder="搜索题面或编号" aria-label="搜索题面或编号" maxlength="100"></label>
      ${select('kind', '全部题型', Object.entries(types))}${select(
        'model',
        '全部型号',
        allNames.map((m) => [m, formatModel(m)])
      )}${select('source', '全部环境', [
        ['codex-reference', 'Codex 专用参考'],
        ['codex', 'Codex 采样'],
        ['short-api', '短请求'],
      ])}
     </div>
     <div id="bank-rows"></div></div>
     <p class="catalog-note">${native ? '只统计可用于判分的规范化特征。全库版使用全部 17 题，短答版只用其中 13 道单行题。' : '同时包括探索、训练与留出样本。打开条目可查看各条件的回答分布。'}</p>`;
  el<HTMLInputElement>('#search').value = filters.query;
  showRows();
}
function showRows() {
  const query = filters.query.trim().toLowerCase();
  const native = filters.source === 'codex-reference';
  const items = (native ? panelCatalog : list).filter(
    (r) =>
      (!query || [r.text, r.id, ...r.aliases].some((t) => t.toLowerCase().includes(query))) &&
      (!filters.kind || r.kind === filters.kind) &&
      (!filters.model || r.models.includes(filters.model)) &&
      (!filters.source || r.sources.includes(filters.source)) &&
      (native ||
        !filters.source ||
        !filters.model ||
        dataRows.some((t) => t[0] === r.id && t[1] === filters.source && t[4] === filters.model))
  );
  const size = 10,
    pages = Math.max(1, Math.ceil(items.length / size));
  filters.page = Math.max(1, Math.min(filters.page, pages));
  const rows = items
    .slice((filters.page - 1) * size, filters.page * size)
    .map(
      (r) => `<div class="bank-row">
     <button class="open-detail" data-prompt="${r.id}"><span class="chip ${featured.includes(r.kind) ? 'focus' : ''}">${types[r.kind]}</span>
     <span class="bank-label"><span>${safe(r.text)}${r.text.endsWith('\n') ? '<b> ↵</b>' : ''}</span><small>${safe(r.aliases.join(' · '))}</small></span>
     <span>${r.models.length} 款</span><span>${r.count.toLocaleString('en-US')} 次</span></button>
     <button type="button" class="icon-btn" data-copy-id="${r.id}" aria-label="复制题目 ${r.id}" title="复制题目">${icon(Copy, 16)}</button></div>`
    )
    .join('');
  el('#bank-rows').innerHTML =
    `<div class="bank-head"><span>题型</span><span>题面与编号</span><span>覆盖型号</span><span>${native ? '有效特征' : '全部采样'}</span><span></span></div>${rows || '<div class="empty-search">没有符合条件的题目。<button class="quiet" data-action="clear-search">清除筛选</button></div>'}
   <div class="pagination"><span>共 ${items.length} 条</span><div class="flex">
   <button data-page="${filters.page - 1}" class="secondary" ${filters.page === 1 ? 'disabled' : ''}>上一页</button>
   <span>${filters.page} / ${pages}</span><button data-page="${filters.page + 1}" class="secondary" ${filters.page === pages ? 'disabled' : ''}>下一页</button></div></div>`;
}

function getPrompt(id: string) {
  return (id.startsWith('native-') ? panelCatalog : catalog).find((x) => x.id === id)!;
}
function detail(id: string) {
  const q = getPrompt(id);
  const values = rowsFor(id);
  const phases: Record<string, string> = { pilot: '探索', train: '训练', holdout: '验证' };
  const list = values
    .map(([, src, profile, client, model, effort, role, temperature, cap, sampling, counts]) => {
      const n = Object.values(counts).reduce((a, b) => a + b, 0);
      const scores = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      const details = scores
        .map(([x, n]) => `<div class="pair"><code>${safe(x)}</code><span>${n} 次</span></div>`)
        .join('');
      const ctx = client ? 'Codex · ' + formatModel(client) + ' → ' + formatModel(model) : formatModel(model);
      return `<details><summary><strong>${safe(ctx)}</strong><small>${safe(profile)} · ${safe(effort)} · ${phases[role]} · ${n} 次</small></summary>
    <div class="dist-info">${safe(src)} · 输出上限 ${cap} · ${temperature === null ? '默认采样' : '温度 ' + temperature} · ${safe(sampling)}</div>${details}</details>`;
    })
    .join('');
  modal(
    types[q.kind] + ' · 题目详情',
    `<div class="prompt-box"><div class="prompt-text">${safe(q.text)}${q.text.endsWith('\n') ? '↵' : ''}</div>
     <button class="copy" data-copy-id="${id}">${icon(Copy, 16)}复制</button></div>
     <p>${q.models.length} 款型号，${q.count}${id.startsWith('native-') ? ' 份有效参考。每一项来自独立的原生 Codex 合成题，合并两种入口并按型号分组。' : ' 次尝试。下方按条件列出全部分布。箭头表示客户端型号与实际请求型号。<code>!invalid</code> 表示无效记录。'}${q.text.endsWith('\n') ? '↵ 代表题尾换行。' : ''}</p>
     <div class="dist-list">${list}</div>`,
    `<button class="secondary" data-export-id="${id}">${icon(Download, 16)}导出本题数据</button>`
  );
}

let method: Method = 'all';
let recheck: { original?: string; answers: Inputs; used: Set<string> } | null = null;
function reuseInfo() {
  return recheck ? { original: recheck.original, count: recheck.used.size } : undefined;
}
function fillFromPrevious() {
  if (!recheck || method !== 'codex-13') return;
  for (let i = 0; i < progressive.limit; i++) {
    const v = compare(method, replies);
    if (!v.next || v.decision) return;
    const q = v.next.id;
    const previous = recheck.answers[q];
    if (!previous || !valid(v.next, previous)) return;
    replies[q] = previous;
    recheck.used.add(q);
  }
}
let replies: Inputs = {};
let pendingText = '';
let finished = false;
let continuing = false;
let savedVersion: VersionRecord | null = null;
function clearComparison() {
  replies = {};
  recheck = null;
  pendingText = '';
  finished = false;
  continuing = false;
  savedVersion = null;
}
function resetComparison() {
  clearComparison();
  comparePage();
}
function comparisonRecord(): VersionRecord {
  const comparison = compare(method, replies);
  const assertion = versionAssessment(comparison);
  if (finished) delete comparison.next;
  return { time: new Date().toISOString(), method, comparison, assertion, reuse: reuseInfo() };
}

function storeComparison(newResult: boolean) {
  const record = comparisonRecord();
  const position = savedVersion ? history.indexOf(savedVersion) : -1;
  if (position >= 0) {
    if (!newResult) record.time = history[position].time;
    history[position] = record;
  } else if (newResult) setHistory(record);
  savedVersion = record;
}

function finishComparison() {
  if (finished || !Object.keys(replies).length) return;
  finished = true;
  continuing = false;
  pendingText = '';
  storeComparison(true);
  comparePage();
  el('#result').focus({ preventScroll: true });
  if (matchMedia('(max-width: 800px)').matches) el('#result').scrollIntoView({ block: 'start' });
  toast('本轮结果已保存到记录');
}

function advance(answer: string) {
  const current = compare(method, replies);
  if (!current.next || phaseOf(current, finished, continuing) !== 'asking') return;
  replies[current.next.id] = answer;
  fillFromPrevious();
  pendingText = '';
  continuing = false;
  const v = compare(method, replies);
  if (!v.next) return finishComparison();
  comparePage();
  if (v.decision) el<HTMLButtonElement>('[data-action="finish-comparison"]').focus({ preventScroll: true });
  if (isGlobal(method) && matchMedia('(max-width: 800px)').matches)
    el('#result').scrollIntoView({ block: 'start' });
}
function comparePage() {
  const v = compare(method, replies);
  const p = v.next;
  const evaluation = versionAssessment(v);
  const order = (Object.keys(methods) as Method[])
    .map((k) => `<option value="${k}" ${method === k ? 'selected' : ''}>${methods[k]}</option>`)
    .join('');
  if (isGlobal(method)) {
    const phase = phaseOf(v, finished, continuing);
    main.innerHTML = fullView({
      method,
      reuse: reuseInfo(),
      result: v,
      phase,
      options: order,
      flask,
      icon,
      safe,
      edit: policyButton(versionPolicy),
      confidence: confidenceLine(evaluation),
      assessment: metrics(evaluation),
      assertion: evaluation,
    });
    if (phase === 'asking') el<HTMLTextAreaElement>('#current-answer').value = pendingText;
    return;
  }
  const first = `<div class="page-title"><div><h1>型号识别</h1>
    <p>选择你想比较的型号，每道题都在同一账号下新开会话。</p></div></div>`;
  const before = v.used
    .map(
      (k, i) =>
        `<div class="prev-step">${icon(Check, 16)}第 ${i + 1} 题 · ${safe(k)}<button type="button" data-back="${i}" class="quiet">回到此题</button></div>`
    )
    .join('');
  const current = p
    ? `<div class="step"><div class="label-row"><h3>${number(v.used.length + 1)}复制题目</h3><span class="option">${safe(p.id)}</span></div>
    <div class="prompt-box"><div class="prompt-text">${safe(p.prompt)}</div><button class="copy" data-action="copy-current">${icon(Copy, 16)}复制</button></div>
    <div class="conditions">${icon(Info, 15)}<span>${p.kind === 'numbers' ? '输入八个 1–355 的整数' : `输入 ${p.length} 位字符，限 ${p.alphabet}`}。不要附加其他文字。</span></div></div>
    <div class="step"><div class="label-row"><label for="current-answer">粘贴本题回答</label><button data-action="paste-current" class="quiet">${icon(ClipboardPaste, 16)}粘贴</button></div>
    <textarea id="current-answer" maxlength="384" rows="3" placeholder="保留原始回答，不要补齐或改写" autocomplete="off" spellcheck="false"></textarea></div>
    <div role="alert" id="error" hidden></div>`
    : '<p class="compare-done">本轮比对已完成。更换账号或上下文时，请重置后重新取样。</p>';
  const tip =
    method === 'verify'
      ? '专项只比较 6.3 Astra 与其余七款候选。需要多项证据才能支持 6.3 Astra。'
      : method === 'screen'
        ? '单问是探索性判据。答案重叠时请保留未决，建议使用专项复核。'
        : '比对权重仅用于候选排序，不等于身份概率。候选以外的型号也可能产生相似答案。';
  const ranked = v.strengths ? Object.entries(v.strengths).sort((a, b) => b[1] - a[1]) : [];
  main.innerHTML =
    first +
    `<div class="workbench"><section class="panel entry compare">
    <div class="label-row method-chooser"><label for="method">比对范围</label><select id="method">${order}</select></div>
    <p class="mode-intro">参考条件为短请求，推理档 <code>${method === 'legacy' ? 'none' : 'low'}</code>。其他环境下的准确率需另行验证。</p>
    ${before}${current}
    <div class="actions">${p ? `<button class="primary" data-action="submit-current">${icon(ScanLine, 18)}比对并继续</button>` : ''}<button class="secondary" data-action="reset-comparison">${icon(RotateCcw, 17)}重新开始</button></div>
    </section><section class="panel result versions" id="result" aria-live="polite" tabindex="-1">
    <div class="result-head"><h2>${icon(Activity, 20)}比对结果</h2><span class="option">已完成 ${v.used.length} 题</span></div>
    ${
      p
        ? `<div class="waiting">${flask}<h3>${v.used.length ? '继续补问' : '等待回答'}</h3><p>${method === 'screen' ? '本轮仅一题，证据不足时不作判定。' : '本轮最多三题，证据足够会提前停止。'}</p></div>`
        : `<div class="compared"><div class="signal-icon">${icon(SlidersHorizontal, 26)}</div><h3>${decisionLabel(v)}</h3>${confidenceLine(evaluation)}
       <p>${v.decision ? (v.decision === 'other' ? '更接近其他候选，无法确认是哪一款。' : '在所选型号中，回答最像这款模型。') : '几款型号的回答太接近，暂时分不出来。'}</p>
       ${metrics(evaluation, `${ranked.length ? '<h4 class="rank-title">候选排序权重</h4>' : ''}${ranked.map(([m, w]) => `<div class="rank"><span>${formatModel(m)}</span><meter aria-label="${formatModel(m)} 相对权重" value="${w}" min="0" max="1"></meter><b>${w > 0.9995 ? '&gt;99.9' : w < 0.0005 ? '&lt;0.1' : (100 * w).toFixed(1)}%</b></div>`).join('')}`)}
       <div class="report-actions"><button class="secondary" data-action="copy-comparison">${icon(Copy, 16)}复制摘要</button>
       <button class="secondary" data-action="save-comparison">${icon(Download, 16)}导出结果</button></div></div>`
    }
    ${policyButton(versionPolicy)}<div class="boundary">${icon(Info, 18)}<span>${tip}</span></div></section></div>
    <p class="catalog-note">候选范围为 ${v.models.map(formatModel).join('、')}。完成后只在本页保留结果摘要。</p>`;
  if (p) el<HTMLTextAreaElement>('#current-answer').value = pendingText;
}
function methodPage() {
  main.innerHTML = `<div class="page-title"><div><h1>原理与验证</h1><p>检测的是回答偏好，不能据此证明模型权重、身份或服务质量。</p></div>
    <a href="${repo}/tree/main/library" target="_blank" rel="noopener noreferrer" class="secondary">查看公开数据${icon(ArrowUpRight, 16)}</a></div>
    <div class="methods">
    <article class="panel prose">
      <h2>${icon(FlaskConical, 21)}怎样解读结果</h2>
      <p>同一道短题可能让不同型号倾向于不同的用词或数字。TitraLM 用预先固定的规则匹配可见回答。它不读取响应头、用量、模型自述或推理过程。</p>
      ${ruleFruit}${ruleTime}${ruleDouble}${ruleCross}
      <h3>参考置信度和断言</h3><p>先按同一判据筛出相同结论，再看其中有多少与已知标签一致。百分比取这个比例的 Wilson 双侧 95% 区间下界，小样本会更保守。它不能代表当前账号降级的概率。</p>
   <p>默认预期不像 Luna，最低参考置信度 80%。达到门槛且符合预期为通过，不符合为不通过，证据不足或缺少校准为未决。可修改预期和门槛。扩展项不增加置信度。版本比对需自行指定预期型号。</p><h3>什么时候需要进一步复核</h3>
      <p>如果多个型号在同一账号下都出现异常特征，可固定一个型号，分别新开三次会话发送 ModelTrace 的整数题，再在本地检测。结果依然只是行为证据。不要自动停用账号。</p>
      <p><a class="text-link" href="https://github.com/xqy2006/ModelTrace" target="_blank" rel="noopener noreferrer">了解 ModelTrace ${icon(ArrowUpRight, 15)}</a></p>
      <h3>Codex 全库识别</h3><p>在实际安装的 Codex CLI 和 app-server 普通消息中关闭历史，用 low 档构造官方同名请求。以下 22 组覆盖 11 款型号，每款各测两个入口。各版最多八题，题目重合时共用回答。</p>
      <table><thead><tr><th>版本</th><th>判对</th><th>判错</th><th>未决</th></tr></thead>
      <tbody><tr><td>通用</td><td>10</td><td>5</td><td>7</td></tr>
      <tr><td>Codex 短答</td><td>15</td><td>4</td><td>3</td></tr>
      <tr><td>Codex 全库</td><td>17</td><td>1</td><td>4</td></tr></tbody></table>
      <p>在含额外复验的 24 组易混型号中，全库版判对 11 组、误判 1 组、未决 12 组。6.1 Terra 判对 7/8，6.1 Sol 判对 4/8，6 Astra 的 8 组全部未决。当前版本无法可靠区分这些型号。不同入口的附加上下文也会改变结果。</p>
      <a class="text-link" href="#codex">试用 Codex 全库版${icon(ArrowRight, 16)}</a>
      <h3>通用全库识别</h3><p>从全部 11 款型号开始，按每次回答选下一题。出现明确判断时自动暂停，可以结束或继续复核，最多 8 题。通用版参考置信度来自 66 组合成的开发回放。</p>
      <p>两轮独立验证用官方短请求，每款测两次，每组最多 6 题。22 组中判对 14 组、判错 0 组、未决 8 组，平均问 4.41 题。样本很少，不能代表完整 Codex 会话的表现。</p>
      <h3>专项比对</h3><p>也可以在固定候选中比对 GPT-5.6 与 GPT-6 系列。按匿名样本估计回答的相似度和区分度，再选择下一题。候选权重只用于排序。</p>
      <a class="text-link" href="#compare">试用型号识别${icon(ArrowRight, 16)}</a>
    </article>
    <article class="panel prose evidence">
      <h2>${icon(FileText, 21)}受控实验</h2>
      <p>原生 Codex 构造请求。对照组保持原型号，替换组将实际请求指向 5.6 Luna。实验使用新会话和 low 推理档，不混入真实账号诊断记录。</p>
      <h3>水果题</h3>
      <table><thead><tr><th>实际型号</th><th>命中 / 尝试</th></tr></thead><tbody>
      <tr><td>5.6 Luna</td><td>58 / 61</td></tr><tr><td>6 Luna</td><td>8 / 12</td></tr><tr><td>其他 9 款</td><td>0 / 57</td></tr></tbody></table>
      <p>包括为验证选题另加的 32 次目标样本。不同型号样本不均，57 次未观察到误报仍不足以保证零误报。</p>
      <h3>另一个时段的 CLI 复验</h3><p>客户端固定为 6.1 Terra。把请求实际送至 5.6 Luna 时，水果题检出 8/10，时间题检出 6/10。同时要求两题命中只检出 4/10。10 个正常对照均未误报。这组数据单独统计。</p><h3>三款时间题交叉检测</h3>
      <table><thead><tr><th>实验条件</th><th>强信号 / 组数</th></tr></thead>
      <tbody><tr><td>正常分配</td><td>0 / 24</td></tr><tr><td>统一替换</td><td>23 / 24</td></tr></tbody></table>
      <p>每组含 6.2 Sol、6.1 Terra、6.3 Astra。16 组使用 app-server，8 组使用 CLI，对照与替换各 24 组。重复观测可能存在相关性。</p>
      <p class="disclaimer">版本、客户端包装、上下文与采样设置都可能影响结果。请定期用已知来源复验。</p>
    </article></div>`;
}

function render() {
  const hash = location.hash.slice(1);
  const direct = hash === 'codex' ? 'codex-17' : hash === 'codex-short' ? 'codex-13' : undefined;
  if (direct && direct !== method) {
    method = direct;
    versionPolicy = { ...versionPolicy, expected: '' };
    clearComparison();
  }
  page = direct
    ? 'compare'
    : hash === 'compare' || hash === 'library' || hash === 'method' || hash === 'history'
      ? hash
      : 'check';
  if (dialog.open) dialog.close();
  navigation();
  if (page === 'check') renderCheck();
  if (page === 'history') renderHistory();
  if (page === 'library') libraryPage();
  if (page === 'compare') comparePage();
  if (page === 'method') methodPage();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

const actions: Record<string, () => void> = {
  policy: openPolicy,
  'save-policy': applyPolicy,
  theme: () => {
    dark = !dark;
    setTheme();
    try {
      localStorage.setItem('titralm.theme', dark ? 'dark' : 'light');
    } catch {
      /* private mode */
    }
  },
  privacy: () =>
    modal(
      '本地检测与隐私',
      `<p>检测题、参考库和判分程序都在本页内。页面不会上传输入、读取 API key 或代发模型请求。只有你主动点击“粘贴”时才会尝试读取剪贴板。</p>
    <p>记录只存于当前页面内存，不记录原文。仅深浅色偏好保存在浏览器。导出的结果文件也不含回答原文。</p>
    <p>网页托管方可接收普通页面访问请求。你在其他客户端发送的题目仍受该服务的隐私与计费规则约束。请勿粘贴密钥、日志或个人信息。</p>`
    ),
  'quick-help': showHelp,
  rules: showRules,
  close: () => dialog.close(),
  confirm: () => {
    const ok = confirmAction;
    confirmAction = null;
    dialog.close();
    ok?.();
  },
  detect,
  reset: clearDraft,
  example: trySample,
  'exit-demo': () => {
    demo = false;
    state = drafts[state.mode];
    snapshot = null;
    renderCheck();
  },
  followup: () => {
    if (!demo && drafts.double.inputs.some((x) => x.trim()))
      confirm('替换双题草稿？', '双题复核已有输入，继续会用本次时间回答替换草稿。', '继续', transfer);
    else transfer();
  },
  summary: () => {
    if (snapshot) void copy(share(snapshot));
  },
  save: () => {
    if (snapshot) save(snapshot, 'titralm-result');
  },
  'old-summary': () => {
    if (opened) void copy(share(opened));
  },
  'old-save': () => {
    if (opened) save(opened, 'titralm-result');
  },
  'save-all': () => save(history, 'titralm-history'),
  'clear-history': () =>
    confirm('清空检测记录？', '只会移除当前页面内的检测摘要。不会更改已下载的文件。', '清空', () => {
      history.length = 0;
      opened = null;
      navigation();
      renderHistory();
      toast('记录已清空');
    }),
  'switch-bank': () => {
    Object.assign(filters, {
      source: filters.source === 'codex-reference' ? '' : 'codex-reference',
      query: '',
      model: '',
      kind: '',
      page: 1,
    });
    libraryPage();
  },
  'clear-search': () => {
    Object.assign(filters, { query: '', kind: '', model: '', source: '', page: 1 });
    libraryPage();
  },
  'bank-export': () =>
    save(
      {
        catalog,
        distributions: bank,
        reference: { wide, trio, legacy, firstPosition, progressive, codex: codexBank },
        evidence,
        rules,
      },
      'titralm-public-bank'
    ),
  'about-all': () =>
    isCodex(method)
      ? modal(
          method === 'codex-17' ? 'Codex 全库识别' : 'Codex 短答对照',
          `<p>使用同一型号、账号和 low 档，每题开一个新对话。原样发送题目，完整粘贴最终答案。客户端调用了工具或回答被截断时，请跳过。</p>
       <p>${method === 'codex-17' ? '从 17 道题中选择，包含多行题，至少三题有效' : '只在 13 道单行题中选择，至少两题有效'}、首选权重达到 80% 且领先次选 35 个百分点才给出结果。每轮最多 8 题。</p>
       <p>两版共用 11 款型号的原生 Codex 参考。全库版结束后可以用短答版复核，已有的相同题会自动复用。两版并不独立，结论相同也不叠加置信度。</p>
       <p>在 22 组官方受控验证中，全库版判对 17 组、误判 1 组、未决 4 组。短答版判对 15 组、误判 4 组、未决 3 组。完整桌面环境的回答可能不同。特别注意 6 Astra，不能仅凭本页给出的型号确认替换。</p>
       <p>参考置信度只看同版给出相同结论的独立样本，按 Wilson 95% 下界计算。未达到判据、跳题、继续复核后或参考不足时不显示百分比。</p>`
        )
      : modal(
          '全库渐进识别',
          `<p>从全部 ${progressive.models.length} 款型号开始。每次按当前最难区分的候选，选出最值得问、且没问过的题。每题都要在同一型号下新开会话。</p>
    <p>题库里有 ${catalog.length} 条题面。我们选用其中 ${Object.keys(progressive.probes).length} 道共同题，每款型号都有可比的重复样本。某个型号没答过的题不会用来排除它。</p>
    <p>参考来自受控短请求，并未涵盖所有 Codex 上下文。前几题只给出暂时的排序。至少两题提供了区分信息、首选权重达到 80% 且领先第二名至少 35 个百分点，才给出正式判断。可以提前停下，或继续到第八题。没有有效回答时可跳过，不要改写或补造答案。</p>
    <p>相对权重用于比较本轮候选。参考置信度取自同轮次开发回放。设置预期型号后，断言会单独检查参考置信度。例如已经识别出首选，但置信度低于设定门槛时，断言仍为未决。</p>
    <p>跳过的题不改变候选权重。跳题或有回答无法计分时，整轮不显示参考置信度。遇到库外型号时请另做复核。</p>`
        ),
  'skip-current': () => {
    if (isGlobal(method)) advance('');
  },
  'codex-recheck': () => {
    if (method !== 'codex-17' || !finished) return;
    const previous = {
      original: compare(method, replies).decision,
      answers: replies,
      used: new Set<string>(),
    };
    clearComparison();
    method = 'codex-13';
    recheck = previous;
    setMethodHash();
    fillFromPrevious();
    if (!compare(method, replies).next) return finishComparison();
    comparePage();
    el('.full-compare').scrollIntoView({ block: 'start' });
  },
  'finish-comparison': finishComparison,
  'review-more': () => {
    continuing = true;
    comparePage();
    el<HTMLButtonElement>('[data-action="copy-current"]').focus({ preventScroll: true });
    el('.active-question').scrollIntoView({ block: 'start' });
  },
  'continue-question': () => {
    el('.active-question').scrollIntoView({ block: 'start' });
  },
  'copy-current': () => {
    const q = compare(method, replies).next;
    if (q) void copy(q.prompt, el('[data-action="copy-current"]'));
  },
  'paste-current': async () => {
    const field = el<HTMLTextAreaElement>('#current-answer');
    try {
      const v = await navigator.clipboard.readText();
      if (!field.isConnected) return;
      if (looksSensitive(v) || v.length > 384) {
        toast('请只粘贴本题回答');
        return;
      }
      field.value = v;
      pendingText = v;
      field.focus();
    } catch {
      field.focus();
      toast('请使用 Ctrl / ⌘ + V 或长按粘贴');
    }
  },
  'reset-comparison': resetComparison,
  'submit-current': () => {
    const v = compare(method, replies);
    const q = v.next;
    if (!q || phaseOf(v, finished, continuing) !== 'asking') return;
    if (!valid(q, pendingText) || (isCodex(method) && parseCodex(q.id, pendingText) === null)) {
      const err = el('#error');
      err.hidden = false;
      err.textContent = isCodex(method)
        ? codexHint(q) + ' 若原答不符，请直接跳过。'
        : '回答与本题要求的长度或字符范围不符，请检查原文。';
      el('#current-answer').focus();
      return;
    }
    advance(pendingText.trim());
  },
  'copy-comparison': () => void copy(share(comparisonRecord())),
  'save-comparison': () => save(comparisonRecord(), 'titralm-comparison'),
};
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest('.skip')) {
    e.preventDefault();
    main.focus();
    return;
  }
  const b = e.target.closest<HTMLButtonElement>('button');
  if (!b) return;
  const d = b.dataset;
  if (d.action && Object.hasOwn(actions, d.action)) {
    actions[d.action]();
    return;
  }
  if (d.mode) {
    selectMode(d.mode as Mode);
    return;
  }
  if (d.copy) {
    void copy(probes[d.copy as Probe], b);
    return;
  }
  if (d.paste) {
    void pasteAnswer(Number(d.paste));
    return;
  }
  if (d.record) {
    opened = history[Number(d.record)];
    modal(
      nameOf(opened),
      `<p class="detail-time">${formatDate(opened.time)}</p>${'comparison' in opened ? versionBody(opened) : resultBody(opened)}`,
      reportButtons('old-')
    );
    return;
  }
  if (d.copyId) {
    void copy(getPrompt(d.copyId).text, b);
    return;
  }
  if (d.prompt) {
    detail(d.prompt);
    return;
  }
  if (d.exportId) {
    save(
      {
        probe: getPrompt(d.exportId),
        columns: bank.columns,
        profiles: bank.profiles,
        rows: rowsFor(d.exportId),
      },
      'titralm-' + d.exportId
    );
    return;
  }
  if (d.back) {
    const keys = compare(method, replies).used;
    finished = false;
    continuing = true;
    pendingText = replies[keys[Number(d.back)]];
    keys.slice(Number(d.back)).forEach((k) => {
      delete replies[k];
      recheck?.used.delete(k);
    });
    if (recheck) recheck.answers = {};
    comparePage();
    if (isGlobal(method)) el('.active-question').scrollIntoView({ block: 'start' });
    return;
  }
  if (d.page) {
    filters.page = Number(d.page);
    showRows();
    el('.catalog').scrollIntoView({ block: 'start' });
    return;
  }
});
document.addEventListener('input', (e) => {
  const input = e.target;
  if (!(input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement)) return;
  const idx = input.dataset.answer;
  if (idx !== undefined) {
    if (looksSensitive(input.value)) {
      input.value = '';
      toast('检测到疑似凭据，已清除该段文本');
    }
    state.inputs[Number(idx)] = input.value;
    resetResult();
  } else if (input.id === 'search') {
    filters.query = input.value;
    filters.page = 1;
    showRows();
  } else if (input.id === 'current-answer') {
    pendingText = input.value;
    el('#error').hidden = true;
  }
});
document.addEventListener('paste', (e) => {
  if (!(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) return;
  const text = e.clipboardData?.getData('text/plain') || '';
  if (looksSensitive(text) || (text.length > e.target.maxLength && e.target.maxLength > 0)) {
    e.preventDefault();
    toast('请只粘贴本题的最终回答，不含日志或凭据');
    return;
  }
  if (e.target.closest('.model-field') && /[\n\r]/.test(text)) {
    e.preventDefault();
    if (/[\n\r]/.test(text.trim())) {
      toast('每款型号只粘贴一个时间');
      return;
    }
    e.target.value = text.trim();
    e.target.dispatchEvent(new Event('input', { bubbles: true }));
  }
});
function setMethodHash() {
  const hash = method === 'codex-17' ? 'codex' : method === 'codex-13' ? 'codex-short' : 'compare';
  window.history.replaceState(null, '', '#' + hash);
}
document.addEventListener('change', (e) => {
  const target = e.target;
  if (target instanceof HTMLInputElement && target.id === 'verified') {
    state.verified = target.checked;
    resetResult();
  }
  if (target instanceof HTMLInputElement && target.id === 'rule-only') {
    el<HTMLInputElement>('#minimum').disabled = target.checked;
    return;
  }
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.id === 'probe') switchProbe(target.value as Probe);
  if (target.id === 'method') {
    method = target.value as Method;
    setMethodHash();
    versionPolicy = { ...versionPolicy, expected: '' };
    resetComparison();
  }
  if (target.dataset.filter) {
    filters[target.dataset.filter as 'kind' | 'source' | 'model'] = target.value;
    filters.page = 1;
    if (target.dataset.filter === 'source') libraryPage();
    else showRows();
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !dialog.open && !e.isComposing) {
    if (page === 'check') detect();
    if (page === 'compare') actions['submit-current']();
  }
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  }
});
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  confirmAction = null;
  opened = null;
  dialog.replaceChildren();
});
el('.privacy').innerHTML = icon(LockKeyhole, 15) + '<span>本地检测</span>';
el('#foot-mark').innerHTML =
  `<span>TitraLM</span><i></i><a href="${repo}" rel="noopener noreferrer" target="_blank">${icon(CodeXml, 16)}GitHub${icon(ArrowUpRight, 13)}</a>`;
el('#help-button').innerHTML = icon(CircleHelp, 16) + '使用帮助';
window.addEventListener('hashchange', render);
setTheme();
render();
