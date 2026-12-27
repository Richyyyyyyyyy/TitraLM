import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Download,
  FlaskConical,
  Info,
  RotateCcw,
  ScanLine,
  SkipForward,
  type IconNode,
} from 'lucide';
import { type Comparison, type Method, type Phase, decisionLabel, formatModel, isCodex } from './compare';
import type { Assessment } from './confidence';
import { maxSteps, totalQuestions, hint } from './progressive';
import catalog from '../library/progressive.json';
import codex from '../library/codex.json';
import { codexHint } from './codex';

type Fields = {
  method: Method;
  reuse?: { count: number; original?: string };
  result: Comparison;
  phase: Phase;
  assertion: Assessment;
  options: string;
  flask: string;
  assessment: string;
  confidence: string;
  edit: string;
  icon: (name: IconNode, size?: number) => string;
  safe: (s: string) => string;
};
const title = (m: string) => formatModel(m);
const questions: Record<string, { prompt: string }> = { ...catalog.probes, ...codex.codex.probes };
function percent(v: number) {
  if (v < 0.0005) return '&lt;0.1%';
  if (v > 0.9995) return '&gt;99.9%';
  return (v * 100).toFixed(1) + '%';
}

export function fullView({
  method,
  reuse,
  result: v,
  phase,
  assertion,
  options,
  flask,
  assessment,
  confidence,
  edit,
  icon,
  safe,
}: Fields) {
  const steps = v.rounds ?? [];
  const native = isCodex(method);
  const fast = method === 'codex-13';
  const bankSize = native
    ? Object.keys(fast ? codex.shortUtilities : codex.codex.probes).length
    : totalQuestions;
  const profile = native ? (fast ? 'Codex 短答版' : 'Codex 全库版') : '通用版';
  const reviewing = phase === 'review';
  const finished = phase === 'finished';
  const p = phase === 'asking' ? v.next : undefined;
  const played = steps.length;
  const used = steps.filter((r) => r.used).length;
  const names = v.models;
  const order = Object.entries(v.strengths ?? {}).sort((a, b) => b[1] - a[1]);
  const questionNo = p ? played + 1 : played;
  const position = Array.from(
    { length: maxSteps },
    (_, i) => `<i class="${i < played ? 'done' : p && i === played ? 'current' : ''}"></i>`
  ).join('');
  const previous = steps
    .map(
      (step, i) => `<div class="round-summary">
    <span class="round-id">${i + 1}</span>
    <div><span>${safe(questions[step.key].prompt)}</span>
    <small>${step.used ? (step.top ? '当时最像 ' + title(step.top) : '仍有并列') : '未计分'}</small></div>
    <button type="button" class="quiet" data-back="${i}" aria-label="回到第 ${i + 1} 题">重答</button></div>`
    )
    .join('');
  const now = p
    ? `<div class="active-question">
    <div class="label-row"><h3>第 ${questionNo} 题</h3>
     <span class="option">${v.decision ? '可选复核题' : played ? '根据之前的回答选题' : '所有型号等权开始'}</span></div>
    <div class="round-rail" aria-hidden="true">${position}</div>
    <div class="prompt-box"><div class="prompt-text" id="global-prompt">${safe(p.prompt)}</div>
       <button type="button" class="copy" data-action="copy-current" aria-label="复制本题">${icon(Copy, 16)}<span>复制</span></button></div>
    <div class="conditions">${icon(Info, 15)}<span>${native ? codexHint(p) : hint(p)} 请直接粘贴原文。</span></div>
    <div class="label-row global-label"><label for="current-answer">模型回答</label>
      <button type="button" class="quiet paste" data-action="paste-current">${icon(ClipboardPaste, 16)}粘贴</button></div>
    <textarea id="current-answer" rows="${p.kind === 'fields' ? 5 : 3}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="384" placeholder="在同一型号下新开会话，粘贴最终回答…"></textarea>
    <div role="alert" id="error" hidden></div>
    <div class="actions"><button type="button" class="primary" data-action="submit-current">${icon(played ? ArrowRight : ScanLine, 19)}${played ? '提交并更新判断' : '开始识别'}</button>
       <button class="secondary" data-action="skip-current" type="button" title="跳过这道题，不更新模型权重">${icon(SkipForward, 16)}跳过</button></div></div>`
    : `<div class="round-rail" aria-hidden="true">${position}</div>
      <div class="finished"><div class="signal-icon">${icon(v.decision ? BadgeCheck : Info, 30)}</div>
      <h3>${reviewing ? '已有识别结果' : '本轮检测结束'}</h3>
      <p>共 ${played} 题，${used} 题提供了区分信息。</p>
      ${
        reviewing
          ? '<p>可以停在这里。继续答题可能改变判断。</p>'
          : `<button type="button" data-action="reset-comparison" class="secondary">${icon(RotateCcw, 17)}重新开始</button>`
      }
      </div>`;
  const titleResult =
    v.decision || finished
      ? decisionLabel(v, reuse?.original)
      : v.top
        ? title(v.top)
        : used
          ? '暂时分不出来'
          : '暂时无法判断';
  const hasMatch = !!v.top && !!used;
  const explanation =
    reuse?.original && v.decision && reuse.original !== v.decision
      ? `全库版更像 ${title(reuse.original)}，短答版更像 ${title(v.decision)}。本轮断言未决。`
      : v.decision && assertion.expected && assertion.verdict === 'inconclusive'
        ? assertion.confidence === null
          ? '缺少同条件的参考数据，断言仍为未决。'
          : `参考置信度未达到 ${assertion.min}%，断言仍为未决。`
        : finished
          ? v.decision
            ? '本轮已结束，可复制摘要或导出结果。'
            : v.top
              ? '目前最像 ' + title(v.top) + '，但证据不足。'
              : '有效信息不足或多款型号表现相近。'
          : played && !steps[played - 1].used
            ? '本题没有可用特征，候选排序保持不变。'
            : v.decision
              ? '本轮首选已领先，可以结束。'
              : v.top
                ? '这只是当前首选，再答一题可以继续区分。'
                : '有多个型号答得相近，请继续下一题。';
  const rankRows = order.map(
    ([m, x]) => `<div class="rank"><span>${title(m)}</span>
    <meter aria-label="${title(m)} 相对权重" max="1" min="0" value="${x}"></meter><b>${percent(x)}</b></div>`
  );
  const result = played
    ? `<div class="global-result">
      <div class="reading">${finished || v.decision ? '识别结果' : hasMatch ? '目前最像' : '还需更多信息'}</div>
      <h3>${titleResult}</h3>${confidence}
      ${native && assertion.sample ? `<small class="sample-support">同类判断 ${assertion.sample.n} 组，判对 ${assertion.sample.correct} 组。样本有限。</small>` : ''}
      <p>${explanation}</p>
      ${native && (v.top === 'gpt-6-astra' || v.top === 'gpt-6.1-sol' || v.top === 'gpt-6.3-astra') ? '<p class="model-caution">6 Astra 容易与 6.1 Sol 或 6.3 Astra 混淆，建议复核。</p>' : ''}
      ${
        reviewing
          ? `<div class="report-actions decision-actions">
        <button type="button" class="primary" data-action="finish-comparison">${icon(Check, 16)}结束本轮</button>
        <button type="button" class="secondary" data-action="review-more">继续复核 ${icon(ArrowRight, 15)}</button></div>`
          : p
            ? `<button class="mobile-next primary" data-action="continue-question">继续第 ${questionNo} 题 ${icon(ArrowRight, 15)}</button>`
            : ''
      }
      <div class="ranking">
      <div class="ranking-label">候选排序 <small>按相对权重排序</small></div>
      ${used ? rankRows.slice(0, 3).join('') : ''}
      <details class="more-ranks"><summary>查看全部 ${names.length} 款${icon(ChevronDown, 14)}</summary>
        ${used ? rankRows.slice(3).join('') : rankRows.join('')}</details></div>
      ${assessment}
      ${finished && method === 'codex-17' && used ? `<button type="button" data-action="codex-recheck" class="secondary recheck">用已答题做短答复核 ${icon(ArrowRight, 15)}</button>` : ''}
      <div class="report-actions">
      ${p ? `<button class="secondary" data-action="finish-comparison">${v.decision ? '结束本轮' : '以未决结束'}</button>` : `<button class="secondary" data-action="copy-comparison">${icon(Copy, 16)}复制摘要</button>`}
      <button class="secondary" data-action="save-comparison">${icon(Download, 16)}导出结果</button></div>
      </div>`
    : `<div class="waiting">${flask}<h3>等待第一份回答</h3><p>每答一题都会更新排序，<br>选出下一道更有用的问题。</p></div>`;
  return `<div class="page-title"><div><h1>型号识别</h1>
    <p>${native ? '在 Codex 里逐题测试，比较全部 11 款型号。' : '不用预选型号。先问一题，再根据回答一步步缩小范围。'}</p></div>
    ${
      played
        ? `<button class="secondary" type="button" data-action="reset-comparison">${icon(RotateCcw, 16)}重置本轮</button>`
        : `<button class="example" type="button" data-action="about-all">${icon(FlaskConical, 16)}如何选题</button>`
    }
    </div>
    <div class="workbench global-workbench">
     <section class="panel entry compare full-compare">
      <div class="label-row method-chooser"><label for="method">识别范围</label><select id="method">${options}</select></div>
      <p class="mode-intro">每题新开普通会话，保持同一账号、型号和 <code>low</code> 推理强度。</p>
      ${!played && !native ? '<div class="entry-pick">在 Codex 里测？<a class="text-link" href="#codex">切换到 Codex 全库版</a></div>' : ''}
      ${native && !played && !reuse ? `<div class="entry-pick"><span>实验版</span>${fast ? '只问单行短题，适合快速对照。' : '按 Codex 回答选题，部分题需粘贴多行。'}</div>` : ''}
      ${reuse ? `<div class="entry-pick">上轮${reuse.original ? '判为 ' + formatModel(reuse.original) : '未决'}。已复用 ${reuse.count} 份回答，复核不独立。</div>` : ''}
      ${now}
      ${played ? `<details class="path"><summary>${icon(Check, 15)}已记录 ${played} 题 · 可返回修改 ${icon(ChevronDown, 15)}</summary>${previous}</details>` : ''}
     </section>
     <section class="panel result global-side" id="result" aria-live="polite" tabindex="-1">
       <div class="result-head"><h2>${icon(Activity, 20)}${finished ? '本轮结果' : '当前判断'}</h2><button class="quiet" data-action="about-all">${names.length} 款候选 · ${finished ? '已记录 ' + played : '最多 ' + maxSteps} 题</button></div>
       ${result}${edit}
       <div class="boundary">${icon(Info, 16)}<span>${native ? '仅供行为筛查。客户端上下文和路由变化会影响判断。' : '只能比对已收录的型号，库外模型可能被误认。'}</span></div>
     </section>
    </div>
    <div class="catalog-note option-list"><b>全库范围</b> ${names.map(title).join('、')}。</div>
    <p class="catalog-note">${profile}从 ${bankSize} 道共同题里按需选题。<button class="quiet" data-action="about-all">查看识别方法</button></p>`;
}
