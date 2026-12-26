import * as api from './api.js';
import {getQuestion, pickQuestions} from './questions.js';

const $ = id => document.getElementById(id);
const app = $('app');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const icon = id => `<svg class="icon i-${id}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const questionText = q => esc(q.prompt).replace(/“[^“”]{1,7}”[，。？！]?/gu, '<span class="quote">$&</span>');
const topics = {
  daily: ['日常', '轻松破冰', 'daily'],
  flirt: ['暧昧', '偷偷试探', 'flirt'],
  heart: ['心动', '靠近一点', 'pair']
};
const names = ['半糖小熊','卷耳兔','小桃酥','糯米团子','柠檬汽水','春日来信','小纸船','奶油泡芙','云朵','南风','橘子海','晚风'];
let room = null;
let request = 0, polling = false, submitting = false, pollTimer, toastTimer;
let selected = 'daily', myName = '', errorCount = 0, inRoom = false;
let focusBeforeDialog;
const artwork = `<img class="art" src="./hero.webp" width="990" height="600" alt="小熊和兔子一起坐在樱花树下看日落">`;

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2700);
}

function paint(html, fresh = true) {
  app.innerHTML = html;
  if (fresh) {
    window.scrollTo(0, 0);
    if ($('overlay').hidden) app.focus({preventScroll:true});
  }
}

function home(guest = false) {
  const fallback = guest ? '小兔' : '小熊';
  const title = guest ? '有人给你寄来了一封双人问答邀请' : '我们会不会，刚好想到一块儿？';
  const topicsUI = Object.entries(topics).map(([id, [name, hint, stamp]]) => `
    <label class="theme">
      <input type="radio" name="theme" value="${id}" ${selected === id ? 'checked' : ''}>
      <span class="tile">
        ${icon(stamp)}<strong>${name}</strong><small>${hint}</small>
        <b>${icon('check')}</b>
      </span>
    </label>`).join('');
  paint(`<div class="home fade">
    <section class="hero">
      <h1>${icon('spark')}<span>心动研究所</span>${icon('spark')}</h1>
      <p>${title}</p>
      <div class="photo">${artwork}<span aria-hidden="true" class="stamp">${icon('heart')}</span></div>
    </section>
    <form id="start" class="paper start" data-guest="${guest}">
      <div class="form-head"><h2>${guest ? '加入双人房间' : '选个主题'}</h2>
        <small>6 道二选一 · 约 3 分钟</small></div>
      ${guest ? `<p class="inviting">${icon('flirt')} 你们都选好后，答案才会一起揭晓。</p>` :
        `<div class="themes" role="radiogroup" aria-label="选择主题">${topicsUI}</div>`}
      <div class="name-field"><label for="name">我的昵称</label>
        <input id="name" name="nickname" autocomplete="off" enterkeyhint="go" maxlength="24"
         aria-label="我的昵称，一至十二个字" value="${esc(myName || fallback)}" placeholder="${fallback}">
        <button type="button" data-action="random" aria-label="随机换一个昵称">${icon('dice')}</button>
      </div>
      <button type="submit" class="primary">${guest ? '加入双人房间' : '创建双人房间'}${icon('arrow')}</button>
      ${guest ? '<button type="button" class="link" data-action="home">我也想开一局</button>' :
        '<p class="footnote">创建后，把邀请链接发给对方</p>'}
    </form>
  </div>`);
}

function players(r) {
  const player = (mine, status) => {
    const animal = r.host === mine ? 'bear' : 'bunny';
    const nick = mine ? r.me : r.other || '等你加入';
    return `<div class="player${!mine && !r.other ? ' vacant' : ''}">
      ${icon(animal)}<div><strong dir="auto">${esc(nick)}</strong>
      <small>${mine ? '我 · ' : ''}${status}</small></div></div>`;
  };
  const condition = mine => {
    if (r.state === 'waiting') return mine ? '已就位' : '等待中';
    if (r.state === 'reveal') return (mine ? r.ready : r.otherReady) ? '已准备' : '已揭晓';
    return (mine ? r.choice != null : r.answered) ? '已选好' : '选择中';
  };
  return `<div class="players" aria-live="polite">${player(true,condition(true))}
    <span class="tie">${icon('heart')}</span>${player(false,condition(false))}</div>`;
}

function waiting(r) {
  const link = api.inviteLink();
  return `<div class="single waiting fade">
    <div class="paper centered">
      <div class="eyebrow">${topics[r.theme][0]} · 双人邀请函</div>
      <h1>等另一位加入<span class="dots">…</span></h1>
      ${artwork}${players(r)}
      ${link ? `<p class="hint">把专属链接私发给对方，加入后自动开始</p>
        <input id="invite" aria-label="邀请链接" readonly value="${esc(link)}">
        <div class="actions"><button class="primary" data-action="copy">${icon('copy')}复制邀请链接</button>
        ${navigator.share ? `<button class="secondary" data-action="share">${icon('share')}分享</button>` : ''}</div>`
       : '<p class="hint">请房主重新创建房间并分享链接</p>'}
      <p class="footnote">仅限两人 · 房间创建后 24 小时内有效</p>
    </div></div>`;
}

function play(r, q) {
  const locked = r.choice != null;
  const options = q.options.map((text, i) => `<button class="answer ${r.choice === i ? 'picked' : ''}"
     data-action="answer" data-choice="${i}" ${locked ? 'disabled' : ''}>
    <b>${'AB'[i]}</b><span>${esc(text)}</span>${r.choice === i ? icon('check') : ''}</button>`).join('');
  return `<div class="options">${options}</div>
    ${locked ? `<p class="locked" role="status">${icon('heart')}
      ${r.choice === 2 ? '已跳过' : '已选好'}，等对方选完<span class="dots">…</span></p>` :
      `<div class="skip"><span>选好就锁定，双方选完一起揭晓</span>
        <button class="link" data-action="answer" data-choice="2">跳过这题</button></div>`}`;
}

// Only server-confirmed pairs can be revealed. Never show a partner's
// answer on a skipped round, even if an older response included it.
function pair(h) {
  return !!h && [h.choice, h.otherChoice].every(c => c === 0 || c === 1);
}

function reveal(r, q) {
  const h = r.history.find(row => row.round === r.round);
  const show = pair(h);
  const match = show && h.choice === h.otherChoice;
  const face = (nick, choice, mine) => `<div class="flip">
    <div class="back" aria-hidden="true">${icon('flirt')}</div>
    <div class="front"><small dir="auto">${esc(nick)}${mine ? '（我）' : ''}</small>
      <b>${'AB'[choice]}</b><span>${esc(q.options[choice])}</span></div></div>`;
  return `<h2 class="outcome" role="status">${show ? (match ? '想到一块儿了！' : '你们选了不同的答案') : '这张卡，留个小秘密'}</h2>
    ${show ? `<div class="flips">${face(r.me,h.choice,true)}${face(r.other,h.otherChoice,false)}</div>
      <div class="chat"><b>聊一聊</b><span>${esc(q.follow)}</span></div>` :
      '<p class="hint">这题有人跳过，双方答案都不公开，也不计入结果。</p>'}
    <button class="primary" data-action="next" ${r.ready ? 'disabled' : ''}>
      ${r.ready ? '已准备，等对方继续…' : (r.round === r.ids.length - 1 ? '查看结果' : '下一题') + icon('arrow')}</button>`;
}

function game(r, fresh) {
  const q = getQuestion(r.ids[r.round]);
  const progress = r.ids.map((_, i) => `<i class="${i <= r.round ? 'filled' : ''}"></i>`).join('');
  const opening = r.state === 'reveal';
  return `<div class="single game ${fresh ? 'turn' : ''}">
    <div class="meter"><span>${topics[r.theme][0]}篇</span>
      <div class="steps" aria-hidden="true">${progress}</div>
      <span>第 ${r.round+1} / ${r.ids.length} 题</span></div>
    ${players(r)}
    <section class="paper question ${opening ? 'revealed' : ''}">
      <div class="crest">${icon(topics[r.theme][2])}</div>
      <h1>${questionText(q)}</h1>
      ${opening ? reveal(r,q) : play(r,q)}
    </section></div>`;
}

function results(r) {
  const valid = r.history.filter(pair);
  const same = valid.filter(h => h.choice === h.otherChoice).length;
  const count = valid.length;
  const skipped = r.ids.length - count;
  const recap = r.history.map(h => {
    const q = getQuestion(r.ids[h.round]);
    return `<li><strong>${h.round + 1}. ${questionText(q)}</strong>
      ${!pair(h) ? '<p>已跳过</p>' :
        `<p>我选了 · ${esc(q.options[h.choice])}</p><p>对方选了 · ${esc(q.options[h.otherChoice])}</p>`}</li>`;
  }).join('');
  const line = !count ? '留点悬念，下次再聊' : same === count ? '怎么连这都想到一起了！'
    : same === 0 ? '原来我们这么不一样' : '又多认识了你一点';
  return `<div class="single results fade"><section class="paper centered">
    <div class="eyebrow">心动研究所 · ${topics[r.theme][0]}篇</div>
    <h1>${line}</h1>${artwork}
    <div class="couple"><b dir="auto">${esc(r.me)}</b>${icon('heart')}<b dir="auto">${esc(r.other)}</b></div>
    <p class="summary">${count ? `一起答了 <b>${count}</b> 题，<b>${same}</b> 题选得一样` : '这次没有共同作答的题目'}</p>
    ${skipped ? `<p class="footnote">跳过的 ${skipped} 题不计入结果</p>` : ''}
    <details><summary>回顾我们的答案</summary><ol>${recap}</ol></details>
    <button class="primary" data-action="again">${icon('retry')}再来一局</button>
    <p class="footnote">会创建新房间，记得发送新链接</p>
    <button class="link" data-action="home">回首页换主题</button></section></div>`;
}

function terminal(code) {
  const labels = {
    closed: ['房间已结束', '房主结束了这次问答。'],
    expired: ['房间已失效', '房间保留 24 小时，请让对方发一份新邀请。'],
    full: ['两位都已就座', '这个房间已经满了，请让对方重新邀请你。'],
    invalid: ['没找到这份邀请', '请检查链接是否完整，或请对方再发一次。'],
    version: ['题卡需要更新', '刷新页面，再试一次。']
  };
  const [title, hint] = labels[code] || labels.invalid;
  stop();
  dismiss();
  paint(`<div class="single paper centered message">${icon('flirt')}<h1>${title}</h1><p>${hint}</p>
    ${code === 'version' ? '<button class="secondary" data-action="reload">刷新页面</button>' : ''}
    <button class="primary" data-action="home">回到首页</button></div>`);
}

function dismiss() {
  if ($('overlay').hidden) return;
  $('overlay').hidden = true;
  $('dialog').innerHTML = '';
  document.body.classList.remove('modal');
  if (focusBeforeDialog?.isConnected) focusBeforeDialog.focus({preventScroll:true});
}

function popup(leave) {
  const host = room?.host;
  const question = host ? '结束这个房间？' : '先离开房间？';
  const explanation = host ? '双方都会退出，这个邀请链接也会失效。'
    : '房间会保留到创建后 24 小时。用同一浏览器打开原邀请链接，可以接着玩。';
  focusBeforeDialog = document.activeElement;
  $('dialog').innerHTML = `<button class="x" aria-label="关闭" data-action="dismiss">${icon('x')}</button>
    <h2 id="dialog-title">${leave ? question : '怎么玩'}</h2>
    ${leave ? `<p>${explanation}</p>
      <div class="actions"><button class="secondary" data-action="dismiss">取消</button>
        <button class="primary" data-action="${host ? 'close' : 'home'}">${host ? '确认结束' : '离开房间'}</button></div>` :
      `<ol class="rules">
        <li>取个昵称，创建房间，把链接私发给想一起玩的那个人。</li>
        <li>一局 6 题。点选后不能改，等两个人都选好，再一起翻牌。</li>
        <li>不想答就跳过。对方选完后，这题双方的答案都会保密。</li>
        <li>揭晓后，两人都点继续才会进入下一题。最后可以一起回顾答案。</li>
      </ol><p class="tip">房间有效期为 24 小时。昵称、选择和进度暂存在云端，过期后自动清理。房主也可以提前结束并删除房间。请用原浏览器重进，别清除网站数据。</p>
      <button class="primary" data-action="dismiss">知道了</button>`}`;
  $('overlay').hidden = false;
  document.body.classList.add('modal');
  $('dialog').querySelector('.primary').focus();
}

async function copyLink() {
  const input = $('invite');
  if (!input || !input.value) return;
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    if (!input.isConnected) return;
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    if (!copied) return toast('长按链接，选择复制');
    input.blur();
  }
  toast('已复制，去微信粘贴给对方吧');
}

async function shareLink() {
  const url = api.inviteLink();
  if (!url) return;
  try {
    await navigator.share({title:'心动研究所', text:'我们会不会，刚好想到一块儿？一起选 6 题吧。', url});
  } catch (err) {
    if (err.name !== 'AbortError') toast('请复制邀请链接，发给对方');
  }
}

// One authoritative room snapshot. A newer write or navigation invalidates
// pending reads, even if they finish after the new snapshot arrives.
function busy(value) {
  submitting = value;
  app.setAttribute('aria-busy', String(value));
  for (const el of app.querySelectorAll('[data-pending]')) {
    el.disabled = false;
    el.removeAttribute('data-pending');
  }
  if (value) {
    for (const el of app.querySelectorAll('button:enabled,input:enabled')) {
      el.disabled = true;
      el.setAttribute('data-pending','');
    }
  }
  $('leave').disabled = value;
}

function stop() {
  request++;
  clearTimeout(pollTimer);
  polling = inRoom = false;
  busy(false);
  room = null;
  errorCount = 0;
  $('notice').hidden = $('leave').hidden = true;
}

function sync(r) {
  if (r.state === 'closed') return terminal('closed');
  if (!topics[r.theme] || !r.ids?.every(id => getQuestion(id)?.theme === r.theme)) {
    return terminal('version');
  }
  errorCount = 0;
  $('notice').hidden = true;
  inRoom = true;
  if (JSON.stringify(r) === JSON.stringify(room)) return;
  const fresh = !room || r.id !== room.id || r.round !== room.round || r.state !== room.state;
  room = r;
  selected = r.theme;
  myName = r.me;
  const leave = $('leave');
  leave.hidden = false;
  leave.innerHTML = icon('close-room') + (r.host ? '结束房间' : '离开');
  if (r.state === 'waiting') paint(waiting(r));
  else if (r.state === 'done') paint(results(r));
  else paint(game(r, fresh), fresh);
}

function schedule() {
  clearTimeout(pollTimer);
  if (!inRoom || submitting || document.hidden || polling) return;
  let delay = 2000;
  if (room?.state === 'reveal' && !room.ready) delay = 5000;
  if (room?.state === 'playing' && room.choice == null) delay = 3200;
  if (room?.state === 'done') delay = 30000;
  if (errorCount) delay = Math.min(12000, 1000 * 2 ** Math.min(errorCount, 4));
  pollTimer = setTimeout(poll, delay);
}

function failed(err) {
  const code = err.code;
  if (['expired','closed','full','invalid'].includes(code)) return terminal(code);
  if (!inRoom || code === 'busy' || code === 'unsupported') {
    return toast(code ? err.message : '暂时没连上，请再试一次');
  }
  if (code === 'stale') {
    toast('正在同步最新题目');
    return;
  }
  errorCount++;
  $('notice').hidden = false;
  $('notice').innerHTML = `连接中断，正在重连<button class="link" data-action="retry">立即重试</button>`;
}

async function poll() {
  if (!inRoom || submitting || document.hidden || polling) return;
  clearTimeout(pollTimer);
  polling = true;
  const ticket = ++request;
  try {
    const r = await api.getRoom();
    if (request === ticket) sync(r);
  } catch (err) {
    if (request === ticket) failed(err);
  } finally {
    if (request === ticket) {
      polling = false;
      schedule();
    }
  }
}

async function submit(action) {
  if (submitting) return;
  clearTimeout(pollTimer);
  const ticket = ++request;
  polling = false;
  busy(true);
  let refresh = false;
  try {
    const r = await action();
    if (request === ticket) sync(r);
  } catch (err) {
    if (request === ticket) {
      refresh = inRoom && (err.code === 'stale' || err.code === 'offline');
      failed(err);
    }
  } finally {
    if (request === ticket) {
      busy(false);
      if (refresh) poll();
      else schedule();
    }
  }
}

function restore() {
  stop();
  dismiss();
  const seat = api.currentRoom();
  if (!seat) return home();
  if (!seat.joined) return seat.invite ? home(true) : terminal('expired');
  inRoom = true;
  paint('<div class="loading">正在找回你的题卡…</div>');
  poll();
}

document.addEventListener('submit', event => {
  event.preventDefault();
  if (submitting || event.target.id !== 'start') return;
  const form = event.target;
  const nick = $('name');
  const name = nick.value.trim() || nick.placeholder;
  if (Array.from(name).length > 12 || /[\u0000-\u001f\u007f]/u.test(name)) {
    toast('请用 1 到 12 个字的昵称');
    return nick.focus();
  }
  if (form.dataset.guest === 'true') return submit(() => api.joinRoom(name));
  selected = form.elements.theme.value;
  submit(() => api.createRoom(name,selected,pickQuestions(selected)));
});

document.addEventListener('click', event => {
  if (event.target === $('overlay')) return dismiss();
  if (event.target.id === 'invite') return event.target.select();
  const btn = event.target.closest('button[data-action]');
  if (!btn || btn.disabled) return;
  const action = btn.dataset.action;
  if (action === 'help') return popup(false);
  if (action === 'dismiss') return dismiss();
  if (submitting) return;
  switch (action) {
    case 'random': {
      const options = names.filter(name => name !== $('name').value);
      $('name').value = options[Math.floor(Math.random() * options.length)];
      break;
    }
    case 'leave': if (room) popup(true); break;
    case 'home': api.forgetRoom(); restore(); break;
    case 'close': dismiss(); if (room?.host) submit(api.closeRoom); break;
    case 'copy': copyLink(); break;
    case 'share': shareLink(); break;
    case 'answer': {
      if (room?.state !== 'playing' || room.choice != null) break;
      const selectedRound = room.round;
      submit(() => api.answer(selectedRound, Number(btn.dataset.choice)));
      break;
    }
    case 'next': if (room?.state === 'reveal' && !room.ready) submit(() => api.next(room.round)); break;
    case 'again': if (room?.state === 'done') submit(() => api.createRoom(myName,selected,pickQuestions(selected))); break;
    case 'retry': poll(); break;
    case 'reload': location.reload(); break;
  }
});

document.addEventListener('keydown', event => {
  if ($('overlay').hidden) return;
  if (event.key === 'Escape') dismiss();
  if (event.key === 'Tab') {
    const items = [...$('dialog').querySelectorAll('button')];
    const first = items[0], last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(pollTimer);
  else poll();
});
window.addEventListener('online', poll);
window.addEventListener('pageshow', event => { if (event.persisted) poll(); });
window.addEventListener('hashchange', restore);
restore();
