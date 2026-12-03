import { FOODS } from './foods.js';

// ===== データ保存 =====
const KEY = 'diet-app-v1';
const defaultState = () => ({
  weights: [],   // {date:'YYYY-MM-DD', kg, fat}
  meals: [],     // {id, date, type, name, kcal, p, f, c, photo}
  exercises: [], // {id, date, name, minutes, kcal}
  favorites: [], // {id, name, kcal, p, f, c}
  reports: {},   // { 'YYYY-MM-DD(週の月曜)': {summary, good, improve, next_week, createdAt} }
  advice: null,  // 最新のAIアドバイス {headline, advice[], date, question}
  habits: {},    // { 'YYYY-MM-DD': {water: ml, sleep: 時間, steps} }
  body: [],      // {id, date, waist, hip, thigh, arm, photoId}  写真本体は IndexedDB
  badgesSeen: [],
  deleted: {},   // 削除の記録（同期で削除を反映するため） { 'm:<id>': 削除時刻 }
  syncInfo: {},
  products: [],        // バーコードで覚えた市販品 {code, name, unit, kcal, p, f, c, at}
  customExercises: [], // AIで調べた・自分で入れた運動 {name, mets, note, at}  // この端末の同期履歴（同期ファイルには含めない）
  goal: null,    // {startKg, startDate, targetKg, targetDate}
  profile: { heightCm: null, age: null, sex: 'male', activity: 1.375 },
  ai: { provider: 'gemini', apiKey: '', model: 'claude-opus-5-5', geminiKey: '', geminiModel: 'gemini-3.5-flash-lite' },
});
let state = load();
function isClaudeKey(k) { return String(k).startsWith('sk-ant'); }
function load() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(KEY)) ?? {}; }
  catch { return defaultState(); } // 保存データが壊れている場合のみ初期化
  const st = { ...defaultState(), ...saved };
  st.ai = { ...defaultState().ai, ...saved.ai };
  // AI設定の移行で失敗しても、記録データは必ず残す
  try {
    if (!saved.ai?.provider) st.ai.provider = st.ai.apiKey ? 'claude' : 'gemini';
    // Anthropic欄に入れた他社のキー（Googleは AIza... や AQ. ... など）はGemini用に移す
    if (st.ai.apiKey && !isClaudeKey(st.ai.apiKey)) { st.ai.geminiKey ||= st.ai.apiKey; st.ai.apiKey = ''; st.ai.provider = 'gemini'; }
  } catch (e) { console.error(e); }
  return st;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('保存容量が不足しています。古い写真付き記録を削除してください'); }
}

// ===== ユーティリティ =====
// 入力された数字を読み取る。全角（７０．５）や「70kg」、整数欄の「8,000」も受け付ける
function toNum(v, int = false) {
  if (v == null) return null;
  let t = String(v).normalize('NFKC').trim();
  t = int ? t.replace(/[,、，]/g, '') : t.replace(/[、，]/g, '.').replace(/,/g, '.');
  t = t.replace(/[^\d.\-]/g, '');
  if (!t || t === '.' || t === '-') return null;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}
const numOf = (sel) => { const el = document.querySelector(sel); return toNum(el.value, el.hasAttribute('data-int')); };
// 範囲チェックつきで読み取る。不正なら案内してその欄に戻す（undefined を返す）
function readNum(sel, label, min, max, { required = false } = {}) {
  const el = document.querySelector(sel), raw = el.value.trim(), n = numOf(sel);
  if (!raw) {
    if (!required) return null;
    toast(`${label}を入力してください`); el.focus(); return undefined;
  }
  if (n == null || n < min || n > max) {
    toast(`${label}は ${min}〜${max} の数字で入力してください`); el.focus(); return undefined;
  }
  return n;
}
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);
const md = (s) => { const d = parseD(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const fmt = (n, k = 1) => (n == null || isNaN(n) ? '--' : Number(n).toFixed(k));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}
const sortedWeights = () => [...state.weights].sort((a, b) => a.date.localeCompare(b.date));
const latestWeight = () => sortedWeights().at(-1);

// ===== 計算 =====
function bmr() {
  const p = state.profile, w = latestWeight()?.kg;
  if (!p.heightCm || !p.age || !w) return null;
  return 10 * w + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161); // Mifflin-St Jeor
}
function tdee() { const b = bmr(); return b ? b * Number(state.profile.activity) : null; }
function targetKcal() {
  const t = tdee(); if (!t) return null;
  const g = state.goal, w = latestWeight()?.kg;
  let deficit = 500;
  if (g && w) {
    const days = Math.max(daysBetween(today(), g.targetDate), 1);
    deficit = Math.max(0, ((w - g.targetKg) * 7200) / days); // 脂肪1kg ≒ 7200kcal
  }
  const minKcal = Math.max(bmr(), state.profile.sex === 'male' ? 1500 : 1200);
  return Math.round(Math.max(t - Math.min(deficit, 1000), minKcal));
}
function goalProgress() {
  const g = state.goal, w = latestWeight()?.kg;
  if (!g || !w) return null;
  const total = g.startKg - g.targetKg;
  if (total === 0) return 100;
  return Math.max(0, Math.min(100, ((g.startKg - w) / total) * 100));
}
// 直近30日の線形回帰で達成日を予測
function predictDate() {
  const g = state.goal; if (!g) return null;
  const from = addDays(today(), -30);
  const pts = sortedWeights().filter((w) => w.date >= from);
  if (pts.length < 5) return { text: 'データ不足' };
  const xs = pts.map((p) => daysBetween(from, p.date)), ys = pts.map((p) => p.kg);
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  const slope = den ? num / den : 0; // kg/日
  const cur = latestWeight().kg, need = g.targetKg - cur;
  if (Math.abs(need) < 0.05) return { text: '達成！🎉' };
  if (slope === 0 || Math.sign(slope) !== Math.sign(need)) return { text: '横ばい/逆方向', slope };
  const days = Math.ceil(need / slope);
  return { text: md(addDays(today(), days)) + ' 頃', slope, onTrack: addDays(today(), days) <= g.targetDate };
}
function streak() {
  const set = new Set([...state.weights, ...state.meals, ...state.exercises].map((x) => x.date));
  let d = today(), n = 0;
  if (!set.has(d)) d = addDays(d, -1);
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
const mealsOn = (date) => state.meals.filter((m) => m.date === date);
const exOn = (date) => state.exercises.filter((x) => x.date === date);
const sum = (arr, k) => arr.reduce((a, m) => a + (Number(m[k]) || 0), 0);

// 運動の種類と強度 (METs: 国立健康・栄養研究所「改訂版 身体活動のメッツ表」の代表値)
const EXERCISES = [
  { name: 'ウォーキング', icon: '🚶', mets: 3.5 },
  { name: '早歩き', icon: '🚶', mets: 4.3 },
  { name: 'ジョギング', icon: '🏃', mets: 7.0 },
  { name: 'ランニング', icon: '🏃', mets: 9.0 },
  { name: 'サイクリング', icon: '🚴', mets: 6.8 },
  { name: '筋トレ', icon: '🏋️', mets: 5.0 },
  { name: '水泳', icon: '🏊', mets: 7.0 },
  { name: 'ヨガ・ストレッチ', icon: '🧘', mets: 2.5 },
  { name: 'HIIT', icon: '🔥', mets: 8.0 },
  { name: '階段昇降', icon: '🪜', mets: 4.0 },
  { name: '家事', icon: '🧹', mets: 3.0 },
  { name: 'その他', icon: '💪', mets: 4.0 },
];
// 一覧 + AIで調べて覚えた運動（state.customExercises）
const CUSTOM_EX = '__custom__';
const allExercises = () => [...EXERCISES.slice(0, -1), ...(state.customExercises ?? []).map((c) => ({ icon: '✨', ...c })), EXERCISES.at(-1)];
const findExercise = (name) => {
  const k = normFood(name);
  return allExercises().find((e) => normFood(e.name) === k) ?? null;
};
const exInfo = (name) => findExercise(name) ?? EXERCISES.at(-1);
function exKcal(name, minutes) {
  const kg = latestWeight()?.kg ?? 60;
  return Math.round(exInfo(name).mets * kg * (minutes / 60) * 1.05);
}

// ===== 習慣（水分・睡眠・歩数） =====
const HABIT_GOAL = { water: 2000, sleep: 7, steps: 8000 };
const habit = (date) => state.habits[date] ?? {};
function setHabit(date, k, v) {
  state.habits[date] = { ...habit(date), [k]: v, at: Date.now() };
  save();
}

// ===== 写真保存 (IndexedDB: localStorageより大容量) =====
const photoDB = new Promise((resolve, reject) => {
  const req = indexedDB.open('diet-app-photos', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('photos');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function idb(mode, fn) {
  const db = await photoDB;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const r = fn(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const photoPut = (id, data) => idb('readwrite', (s) => s.put(data, id));
const photoGet = (id) => idb('readonly', (s) => s.get(id));
const photoDel = (id) => idb('readwrite', (s) => s.delete(id));

// ===== AI 共通（Claude / Gemini） =====
const aiReady = () => (state.ai.provider === 'gemini' ? !!state.ai.geminiKey : !!state.ai.apiKey);
const NO_KEY_MSG = '先に「目標・設定」でAIのAPIキーを設定してください';
const apiError = (status, message) => Object.assign(new Error(message), { status });

// system: 指示, text: 本文, image: base64 JPEG(任意), schema: 出力JSONのスキーマ
async function aiJSON({ system, text, image, schema, onStatus }) {
  if (!aiReady()) throw Object.assign(new Error(NO_KEY_MSG), { noKey: true });
  return state.ai.provider === 'gemini' ? geminiJSON({ system, text, image, schema, onStatus }) : claudeJSON({ system, text, image, schema });
}

async function claudeJSON({ system, text, image, schema }) {
  const { default: Anthropic } = await import('https://esm.sh/@anthropic-ai/sdk');
  // 個人用アプリのためブラウザから直接呼び出す（キーはこの端末にのみ保存）
  const client = new Anthropic({ apiKey: state.ai.apiKey, dangerouslyAllowBrowser: true, timeout: 90000, maxRetries: 1 });
  const content = [
    ...(image ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } }] : []),
    { type: 'text', text },
  ];
  const res = await client.beta.messages.create({
    model: state.ai.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content }],
  });
  if (res.stop_reason === 'refusal') throw new Error('この内容は解析できませんでした');
  if (res.stop_reason === 'max_tokens') throw new Error('応答が長すぎて途中で切れました');
  return JSON.parse(res.content.find((b) => b.type === 'text').text);
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_PREFERRED = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash'];
// 選んだモデルが混雑・応答なしのときに順に試す軽量モデル
const GEMINI_FALLBACK = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];
const AI_TIMEOUT_MS = 30000;
const busyUntil = new Map(); // モデル名 → この時刻まで混雑扱い
async function geminiFetch(path, body, timeoutMs = AI_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${GEMINI_BASE}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': state.ai.geminiKey },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(apiError(504, 'AIの応答がありませんでした'), { timeout: true });
    throw apiError(0, 'ネットワークに接続できませんでした');
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || res.statusText;
    // 無効なキーは 400 で返るので 401 扱いにそろえる
    throw apiError(res.status === 400 && /api key/i.test(msg) ? 401 : res.status, msg);
  }
  return data;
}
async function geminiJSON({ system, text, image, schema, onStatus }) {
  const parts = [...(image ? [{ inlineData: { mimeType: 'image/jpeg', data: image } }] : []), { text }];
  const body = (withSchema) => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{
      role: 'user',
      parts: withSchema ? parts : [...parts, { text: `\n\n次のJSON Schemaに厳密に従ったJSONだけを出力してください:\n${JSON.stringify(schema)}` }],
    }],
    generationConfig: { responseMimeType: 'application/json', ...(withSchema ? { responseJsonSchema: schema } : {}) },
  });
  // 選んだモデル → 混雑(503/429)・応答なし・提供終了(404)なら軽量モデルへ順に切り替え
  // 直前に混雑していたモデルは10分間とばして待ち時間を減らす
  const all = [...new Set([state.ai.geminiModel, ...GEMINI_FALLBACK])];
  const models = all.filter((m) => !(busyUntil.get(m) > Date.now()));
  if (!models.length) models.push(...all);
  let data, lastErr;
  for (const [i, model] of models.entries()) {
    if (i > 0 || model !== state.ai.geminiModel) onStatus?.(`混雑のため別のモデル（${model}）で解析中…`);
    const path = `models/${model}:generateContent`;
    try {
      try { data = await geminiFetch(path, body(true)); }
      catch (e) {
        // モデルがスキーマ指定に未対応なら、プロンプトでの指定に切り替えて再試行
        if (e.status !== 400) throw e;
        data = await geminiFetch(path, body(false));
      }
      break;
    } catch (e) {
      lastErr = e;
      if (![404, 429, 500, 503, 504].includes(e.status)) throw e;
      busyUntil.set(model, Date.now() + 10 * 60 * 1000);
    }
  }
  if (!data) throw lastErr;
  if (data.promptFeedback?.blockReason) throw new Error('この内容は解析できませんでした');
  const cand = data.candidates?.[0];
  if (!cand) throw new Error('AIから応答がありませんでした');
  if (cand.finishReason === 'MAX_TOKENS') throw new Error('応答が長すぎて途中で切れました');
  if (cand.finishReason && cand.finishReason !== 'STOP') throw new Error('この内容は解析できませんでした');
  const out = (cand.content?.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
  return JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, ''));
}
// キーで使えるGeminiモデルを取得
async function loadGeminiModels() {
  const data = await geminiFetch('models?pageSize=1000');
  return (data.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }))
    .filter((m) => /^gemini/.test(m.id) && !/(tts|image|embedding|live|audio|robotics|computer|native)/i.test(m.id))
    .sort((a, b) => {
      const pa = GEMINI_PREFERRED.indexOf(a.id), pb = GEMINI_PREFERRED.indexOf(b.id);
      return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb) || a.id.localeCompare(b.id);
    });
}
function fillGeminiModels(models) {
  const list = models.length ? models : GEMINI_PREFERRED.map((id) => ({ id, label: id }));
  const sel = $('#gm-model');
  const tag = (id) => (id === GEMINI_PREFERRED[0] ? '【おすすめ・高速】' : '');
  sel.innerHTML = list.map((m) => `<option value="${esc(m.id)}">${tag(m.id)}${esc(m.label)}${m.label !== m.id ? ` (${esc(m.id)})` : ''}</option>`).join('');
  if (list.some((m) => m.id === state.ai.geminiModel)) sel.value = state.ai.geminiModel;
}

function apiErrorText(e) {
  if (e?.noKey) return e.message;
  const s = e?.status;
  return s === 401 ? 'APIキーが正しくありません'
    : s === 403 ? 'このキーでは利用できません（キーの権限・制限を確認してください）'
    : s === 429 ? '利用上限に達したか混み合っています。少し待って再度お試しください'
    : s === 503 || s === 529 ? 'AIが混み合っています。少し時間をおいて再度お試しください'
    : s === 504 || e?.timeout ? 'AIの応答がありませんでした（混雑の可能性）。少し時間をおいて再度お試しください'
    : s === 0 ? 'ネットワークに接続できませんでした'
    : s === 404 ? '選択したモデルが利用できません（設定でモデルを変更してください）'
    : `エラー: ${e.message || e}`;
}

// ===== グラフ (SVG) =====
function drawChart(el, days, { dots = true } = {}) {
  let data = sortedWeights();
  if (days) { const from = addDays(today(), -days + 1); data = data.filter((w) => w.date >= from); }
  const W = el.clientWidth || 320, H = el.clientHeight || 160;
  const m = { l: 34, r: 8, t: 10, b: 20 };
  if (!data.length) {
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><text class="empty" x="${W / 2}" y="${H / 2}" text-anchor="middle">まだ記録がありません</text></svg>`;
    return;
  }
  const start = days ? addDays(today(), -days + 1) : data[0].date;
  const end = days ? today() : data.at(-1).date;
  const span = Math.max(daysBetween(start, end), 1);
  const goal = state.goal?.targetKg;
  const vals = data.map((d) => d.kg).concat(goal != null ? [goal] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const padY = Math.max((hi - lo) * 0.15, 0.5); lo -= padY; hi += padY;
  const x = (date) => m.l + (daysBetween(start, date) / span) * (W - m.l - m.r);
  const y = (kg) => m.t + (1 - (kg - lo) / (hi - lo)) * (H - m.t - m.b);

  // 7日移動平均
  const avg = data.map((d) => {
    const win = data.filter((e) => e.date <= d.date && e.date > addDays(d.date, -7));
    return { date: d.date, kg: win.reduce((a, e) => a + e.kg, 0) / win.length };
  });

  const ticksY = 4, gridY = [];
  for (let i = 0; i <= ticksY; i++) {
    const v = lo + ((hi - lo) * i) / ticksY;
    gridY.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 4}" y="${y(v) + 3}" text-anchor="end">${v.toFixed(1)}</text>`);
  }
  const ticksX = [];
  const nX = Math.min(5, span + 1);
  for (let i = 0; i < nX; i++) {
    const d = addDays(start, Math.round((span * i) / Math.max(nX - 1, 1)));
    ticksX.push(`<text x="${x(d)}" y="${H - 4}" text-anchor="middle">${md(d)}</text>`);
  }
  const path = (arr) => arr.map((d, i) => `${i ? 'L' : 'M'}${x(d.date).toFixed(1)},${y(d.kg).toFixed(1)}`).join('');
  const line = path(data);
  const area = `${line}L${x(data.at(-1).date)},${H - m.b}L${x(data[0].date)},${H - m.b}Z`;

  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
    <g class="grid axis">${gridY.join('')}</g>
    <g class="axis">${ticksX.join('')}</g>
    ${goal != null ? `<line class="goal-line" x1="${m.l}" x2="${W - m.r}" y1="${y(goal)}" y2="${y(goal)}"/>` : ''}
    <path class="w-area" d="${area}"/>
    <path class="w-line" d="${line}"/>
    ${data.length > 2 ? `<path class="avg-line" d="${path(avg)}"/>` : ''}
    ${dots ? data.map((d) => `<circle class="dot" r="3.5" cx="${x(d.date)}" cy="${y(d.kg)}"/>`).join('') : ''}
    <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" class="hit"/>
  </svg><div class="tip" hidden></div>`;

  const tip = el.querySelector('.tip');
  const hit = el.querySelector('.hit');
  const show = (ev) => {
    const r = el.getBoundingClientRect();
    const px = ((ev.touches?.[0] ?? ev).clientX - r.left) * (W / r.width);
    let best = data[0];
    data.forEach((d) => { if (Math.abs(x(d.date) - px) < Math.abs(x(best.date) - px)) best = d; });
    tip.hidden = false;
    tip.style.left = `${(x(best.date) / W) * 100}%`;
    tip.style.top = `${(y(best.kg) / H) * 100}%`;
    tip.textContent = `${md(best.date)}  ${best.kg.toFixed(1)}kg${best.fat ? ` / ${best.fat}%` : ''}`;
  };
  hit.addEventListener('mousemove', show);
  hit.addEventListener('touchstart', show, { passive: true });
  hit.addEventListener('touchmove', show, { passive: true });
  hit.addEventListener('mouseleave', () => (tip.hidden = true));
}

// ===== 画面: ホーム =====
function renderHome() {
  const lw = latestWeight();
  $('#home-weight').textContent = lw ? fmt(lw.kg) : '--';
  const ws = sortedWeights();
  if (lw) {
    const ref = [...ws].reverse().find((w) => w.date <= addDays(lw.date, -7));
    if (ref) {
      const d = lw.kg - ref.kg;
      $('#home-diff').innerHTML = `1週間前比 <b class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toFixed(1)}kg</b>`;
    } else $('#home-diff').textContent = `${md(lw.date)} 記録`;
  } else $('#home-diff').textContent = '体重を記録しましょう';

  const prog = goalProgress();
  $('#home-progress').textContent = prog == null ? '--' : Math.round(prog);
  $('#home-ring').style.strokeDashoffset = 263.9 * (1 - (prog ?? 0) / 100);
  const g = state.goal;
  if (g && lw) {
    const remain = lw.kg - g.targetKg, left = daysBetween(today(), g.targetDate);
    $('#home-goal-text').textContent = `目標 ${fmt(g.targetKg)}kg まであと ${fmt(Math.abs(remain))}kg ・ 残り ${left}日`;
  } else $('#home-goal-text').textContent = '「目標・設定」タブで目標を設定できます';

  // 運動した分だけ今日の摂取目安を増やす
  const kcal = sum(mealsOn(today()), 'kcal'), burned = sum(exOn(today()), 'kcal');
  const tk = targetKcal() != null ? targetKcal() + burned : null;
  $('#home-kcal').textContent = Math.round(kcal);
  $('#home-kcal-target').textContent = tk ?? '--';
  $('#home-burn').textContent = burned ? `運動 +${Math.round(burned)}kcal 込み` : '';
  const bar = $('#home-kcal-bar');
  bar.style.width = tk ? `${Math.min(100, (kcal / tk) * 100)}%` : '0';
  bar.classList.toggle('over', !!tk && kcal > tk);
  renderHabits();
  renderAdvice();

  const h = state.profile.heightCm;
  if (h && lw) {
    const bmi = lw.kg / (h / 100) ** 2;
    $('#home-bmi').textContent = bmi.toFixed(1);
    $('#home-bmi-label').textContent = bmi < 18.5 ? '低体重' : bmi < 25 ? '普通体重' : bmi < 30 ? '肥満(1度)' : '肥満(2度以上)';
  } else { $('#home-bmi').textContent = '--'; $('#home-bmi-label').textContent = '身長を設定'; }

  $('#home-streak').textContent = streak();
  const p = predictDate();
  const pe = $('#home-predict');
  pe.textContent = p ? p.text : '目標未設定';
  pe.className = 'mid small-mid' + (p?.onTrack === false ? ' up' : p?.onTrack ? ' down' : '');
  drawChart($('#home-chart'), 14, { dots: true });
}

function renderHabits() {
  const h = habit(today());
  const water = h.water ?? 0, steps = h.steps ?? null;
  $('#h-water').textContent = water;
  $('#h-water-goal').textContent = HABIT_GOAL.water;
  $('#h-water-bar').style.width = `${Math.min(100, (water / HABIT_GOAL.water) * 100)}%`;
  if (document.activeElement !== $('#h-sleep')) $('#h-sleep').value = h.sleep ?? '';
  if (document.activeElement !== $('#h-steps')) $('#h-steps').value = steps ?? '';
  $('#h-sleep-note').textContent = h.sleep == null ? '目安 7〜9時間' : h.sleep < 6 ? '睡眠不足は食欲が増える原因に' : h.sleep >= 7 ? 'しっかり眠れています' : 'あと少し眠れると理想的';
  $('#h-steps-bar').style.width = `${Math.min(100, ((steps ?? 0) / HABIT_GOAL.steps) * 100)}%`;
  const kg = latestWeight()?.kg ?? 60;
  $('#h-steps-note').textContent = steps ? `約${Math.round(steps * 0.0005 * kg)}kcal消費 ・ 目標 ${HABIT_GOAL.steps}歩` : `目標 ${HABIT_GOAL.steps}歩`;
}

// ===== 体型（写真・サイズ） =====
let bodyPhoto = null;
const BODY_FIELDS = [['waist', 'ウエスト'], ['hip', 'ヒップ'], ['thigh', '太もも'], ['arm', '二の腕']];
const sortedBody = () => [...state.body].sort((a, b) => a.date.localeCompare(b.date));
function renderBody() {
  const list = sortedBody();
  $('#compare-card').hidden = !list.length;
  if (!list.length) return;
  const opts = list.map((b) => `<option value="${b.id}">${md(b.date)}${b.photoId ? ' 📷' : ''}${b.waist ? ` W${b.waist}` : ''}</option>`).join('');
  const a = $('#cmp-a').value, b = $('#cmp-b').value;
  $('#cmp-a').innerHTML = opts; $('#cmp-b').innerHTML = opts;
  $('#cmp-a').value = list.some((x) => x.id === a) ? a : list[0].id;
  $('#cmp-b').value = list.some((x) => x.id === b) ? b : list.at(-1).id;
  renderCompare();
}
async function renderCompare() {
  const A = state.body.find((x) => x.id === $('#cmp-a').value), B = state.body.find((x) => x.id === $('#cmp-b').value);
  if (!A || !B) return;
  const wOn = (d) => state.weights.find((w) => w.date === d)?.kg;
  const [pa, pb] = await Promise.all([A, B].map((x) => (x.photoId ? photoGet(x.photoId) : null)));
  const fig = (x, p) => `<figure>${p ? `<img src="${p}" alt="">` : '<div class="noimg">写真なし</div>'}
    <figcaption>${md(x.date)}${wOn(x.date) ? ` ・ ${wOn(x.date).toFixed(1)}kg` : ''}</figcaption>
    <button class="del" data-del-body="${x.id}" aria-label="この記録を削除">削除</button></figure>`;
  const rows = [['体重', wOn(A.date), wOn(B.date), 'kg'], ...BODY_FIELDS.map(([k, l]) => [l, A[k], B[k], 'cm'])]
    .filter((r) => r[1] != null || r[2] != null)
    .map(([l, va, vb, u]) => {
      const d = va != null && vb != null ? vb - va : null;
      return `<tr><td>${l}</td><td>${va != null ? va.toFixed(1) : '--'}</td><td>${vb != null ? vb.toFixed(1) : '--'}</td>
        <td>${d != null ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toFixed(1)}${u}</span>` : ''}</td></tr>`;
    }).join('');
  $('#compare').innerHTML = fig(A, pa) + fig(B, pb) + (rows ? `<table>${rows}</table>` : '');
}

// ===== バッジ =====
function longestStreak() {
  const dates = [...new Set([...state.weights, ...state.meals, ...state.exercises].map((x) => x.date))].sort();
  let best = 0, cur = 0, prev = null;
  dates.forEach((d) => { cur = prev && daysBetween(prev, d) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; });
  return best;
}
function badgeList() {
  const ws = sortedWeights();
  const startKg = state.goal?.startKg ?? ws[0]?.kg;
  const lost = ws.length && startKg ? startKg - Math.min(...ws.map((w) => w.kg)) : 0;
  const prog = goalProgress() ?? 0, ls = longestStreak();
  const hs = Object.values(state.habits);
  return [
    { id: 'first', em: '🌱', name: 'はじめの一歩', desc: '初めて体重を記録', ok: ws.length >= 1 },
    { id: 'goalset', em: '🎯', name: '目標設定', desc: '目標を設定した', ok: !!state.goal },
    { id: 'st3', em: '🔥', name: '3日連続', desc: '3日連続で記録', ok: ls >= 3 },
    { id: 'st7', em: '📅', name: '1週間継続', desc: '7日連続で記録', ok: ls >= 7 },
    { id: 'st30', em: '🏆', name: '1ヶ月継続', desc: '30日連続で記録', ok: ls >= 30 },
    { id: 'l1', em: '⬇️', name: '-1kg', desc: '開始から1kg減', ok: lost >= 1 },
    { id: 'l3', em: '💪', name: '-3kg', desc: '開始から3kg減', ok: lost >= 3 },
    { id: 'l5', em: '🚀', name: '-5kg', desc: '開始から5kg減', ok: lost >= 5 },
    { id: 'g50', em: '🌓', name: '折り返し', desc: '目標の50%達成', ok: prog >= 50 },
    { id: 'g100', em: '👑', name: '目標達成', desc: '目標体重に到達', ok: prog >= 100 },
    { id: 'photo', em: '📸', name: 'AI解析デビュー', desc: '写真でカロリー計算', ok: state.meals.some((m) => m.photo) },
    { id: 'm50', em: '🍱', name: '食事記録50', desc: '食事を50件記録', ok: state.meals.length >= 50 },
    { id: 'ex10', em: '👟', name: '運動10回', desc: '運動を10回記録', ok: state.exercises.length >= 10 },
    { id: 'water', em: '💧', name: '水分マスター', desc: '水分目標を7日達成', ok: hs.filter((h) => (h.water ?? 0) >= HABIT_GOAL.water).length >= 7 },
    { id: 'walk', em: '🗺️', name: '1万歩', desc: '1日1万歩を達成', ok: hs.some((h) => (h.steps ?? 0) >= 10000) },
    { id: 'body', em: '🪞', name: '体型チェック', desc: '体型を記録', ok: state.body.length >= 1 },
  ];
}
function renderBadges() {
  const list = badgeList();
  $('#badge-count').textContent = `${list.filter((b) => b.ok).length} / ${list.length}`;
  $('#badges').innerHTML = list.map((b) => `<div class="badge ${b.ok ? '' : 'locked'}" title="${b.desc}">
    <div class="em">${b.em}</div>${b.name}</div>`).join('');
}
function checkNewBadges() {
  const fresh = badgeList().filter((b) => b.ok && !state.badgesSeen.includes(b.id));
  if (!fresh.length) return;
  state.badgesSeen.push(...fresh.map((b) => b.id)); save();
  toast(`🏅 バッジ獲得: ${fresh.map((b) => b.name).join('・')}`);
}

// ===== アドバイス（ルールベース: 無料・即時） =====
function buildTips() {
  const tips = [];
  const lw = latestWeight(), ws = sortedWeights(), g = state.goal;
  const hour = new Date().getHours();
  if (!state.weights.some((w) => w.date === today()))
    tips.push({ pr: 5, ic: '⚖️', t: '今日の体重を記録しましょう', d: '朝起きてトイレの後、同じ条件で測ると変動が少なく傾向がつかみやすくなります。' });
  if (!g) tips.push({ pr: 9, ic: '🎯', t: '目標を設定しましょう', d: '目標体重と期限を決めると、1日の摂取カロリー目安と達成予測が表示されます。' });
  if (!state.profile.heightCm || !state.profile.age)
    tips.push({ pr: 8, ic: '👤', t: 'プロフィールを入力しましょう', d: '身長・年齢・活動量から、あなたに合った摂取カロリーを計算します。' });

  // 前日比の急増はむくみの可能性
  if (ws.length >= 2) {
    const [a, b] = ws.slice(-2);
    if (daysBetween(a.date, b.date) <= 2 && b.kg - a.kg >= 1)
      tips.push({ pr: 7, ic: '💧', t: '急な増加は水分の可能性が高いです', d: `前回より+${(b.kg - a.kg).toFixed(1)}kg。塩分や炭水化物の多い食事の翌日は水分で増えやすいので、7日平均で判断しましょう。` });
  }
  // 減量ペース・停滞
  const p = predictDate();
  if (lw && p?.slope != null) {
    const perWeek = -p.slope * 7;
    if (perWeek > lw.kg * 0.01)
      tips.push({ pr: 8, ic: '🐢', t: '減量ペースが速すぎるかも', d: `週${perWeek.toFixed(1)}kgペース。体重の1%/週を超えると筋肉が落ちやすく、リバウンドの原因になります。` });
  }
  const recent = ws.filter((w) => w.date >= addDays(today(), -14));
  if (g && recent.length >= 8 && lw.kg > g.targetKg) {
    const half = Math.floor(recent.length / 2);
    const avgA = recent.slice(0, half).reduce((s, w) => s + w.kg, 0) / half;
    const avgB = recent.slice(half).reduce((s, w) => s + w.kg, 0) / (recent.length - half);
    if (Math.abs(avgB - avgA) < 0.2)
      tips.push({ pr: 6, ic: '⛰️', t: '停滞期かもしれません', d: '2週間ほど横ばいです。停滞は体の自然な反応なので、摂取量を見直しつつ運動の種類を変えるのが効果的です。' });
  }
  // 摂取カロリー
  const tk = targetKcal();
  if (tk) {
    const burned = sum(exOn(today()), 'kcal'), eaten = sum(mealsOn(today()), 'kcal'), limit = tk + burned;
    if (eaten > limit)
      tips.push({ pr: 7, ic: '🍽️', t: `今日は目安を${Math.round(eaten - limit)}kcalオーバー`, d: '1日で取り戻そうとせず、明日以降の数日で少しずつ調整すれば大丈夫です。' });
    else if (hour >= 20 && mealsOn(today()).length && eaten < limit * 0.6)
      tips.push({ pr: 6, ic: '⚠️', t: '今日は食べなさすぎかも', d: '極端な制限は代謝の低下や筋肉の減少につながります。タンパク質中心で補いましょう。' });
    else if (hour < 20 && eaten && eaten < limit)
      tips.push({ pr: 2, ic: '✅', t: `今日はあと${Math.round(limit - eaten)}kcal食べられます`, d: '残りはタンパク質と野菜を中心にするのがおすすめです。' });
  }
  // タンパク質（直近7日で栄養素つきの記録がある日の平均）
  if (lw) {
    const days = [...Array(7)].map((_, i) => addDays(today(), -i)).map((d) => mealsOn(d).filter((m) => m.p != null)).filter((a) => a.length);
    if (days.length >= 3) {
      const avgP = days.reduce((s, a) => s + sum(a, 'p'), 0) / days.length;
      if (avgP < lw.kg * 1.0)
        tips.push({ pr: 6, ic: '🥚', t: 'タンパク質が不足気味です', d: `1日平均${Math.round(avgP)}g。減量中は体重×1.2〜1.6g（約${Math.round(lw.kg * 1.2)}g〜）を目安にすると筋肉を守れます。` });
    }
  }
  // 運動
  const exDays = [0, 1, 2, 3].some((i) => exOn(addDays(today(), -i)).length);
  if (!exDays && state.weights.length)
    tips.push({ pr: 4, ic: '👟', t: 'しばらく運動の記録がありません', d: `20分のウォーキングでも約${exKcal('ウォーキング', 20)}kcal消費できます。まずは短時間から。` });
  const sl = [0, 1, 2].map((i) => habit(addDays(today(), -i)).sleep).filter((x) => x != null);
  if (sl.length >= 2 && sl.reduce((a, b) => a + b, 0) / sl.length < 6)
    tips.push({ pr: 6, ic: '😴', t: '睡眠不足が続いています', d: '睡眠不足は食欲を増やすホルモンを増やします。いつもより30分早く寝ることを目標に。' });
  if (hour >= 15 && (habit(today()).water ?? 0) < HABIT_GOAL.water * 0.4)
    tips.push({ pr: 4, ic: '💧', t: '水分が少なめです', d: 'こまめな水分補給は空腹感の軽減やむくみ予防に。食事の前にコップ1杯の水を。' });
  if (streak() >= 7)
    tips.push({ pr: 3, ic: '🔥', t: `${streak()}日連続で記録中！`, d: '記録を続けること自体がダイエット成功の一番の近道です。この調子で！' });
  return tips.sort((a, b) => b.pr - a.pr).slice(0, 3);
}
function renderAdvice() {
  const tips = buildTips();
  $('#tips').innerHTML = tips.length
    ? tips.map((t) => `<li><span class="ic">${t.ic}</span><div><b>${t.t}</b><span class="d">${t.d}</span></div></li>`).join('')
    : '<li><span class="ic">👍</span><div><b>順調です！</b><span class="d">今の調子で記録を続けましょう。</span></div></li>';
  const a = state.advice;
  $('#advice-ai').innerHTML = a ? `<h3>${esc(a.headline)}</h3><ul>${a.advice.map((x) => `<li><b>${esc(x.title)}</b>：${esc(x.detail)}</li>`).join('')}</ul>
    <p class="sub">${md(a.date)} に作成${a.question ? `（相談: ${esc(a.question)}）` : ''}</p>` : '';
}

// 直近の記録をAIに渡すための要約
function recentSummary(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ms = mealsOn(d), xs = exOn(d), w = state.weights.find((x) => x.date === d);
    days.push({
      date: d, weight_kg: w?.kg ?? null, body_fat: w?.fat ?? null,
      meals: ms.map((m) => `${m.type}:${m.name}(${Math.round(m.kcal)}kcal)`),
      intake_kcal: ms.length ? Math.round(sum(ms, 'kcal')) : null,
      protein_g: ms.some((m) => m.p != null) ? Math.round(sum(ms, 'p')) : null,
      exercise: xs.map((x) => `${x.name}${x.minutes}分(${Math.round(x.kcal)}kcal)`),
      water_ml: habit(d).water ?? null, sleep_h: habit(d).sleep ?? null, steps: habit(d).steps ?? null,
    });
  }
  const p = state.profile;
  return {
    profile: { height_cm: p.heightCm, age: p.age, sex: p.sex === 'male' ? '男性' : '女性', activity_factor: p.activity },
    goal: state.goal, target_intake_kcal_per_day: targetKcal(), days,
  };
}
const ADVICE_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string', description: '全体の一言まとめ（40字以内）' },
    advice: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, detail: { type: 'string', description: '具体的な行動（80字以内）' } },
        required: ['title', 'detail'], additionalProperties: false,
      },
    },
  },
  required: ['headline', 'advice'], additionalProperties: false,
};
const COACH_SYSTEM = 'あなたは管理栄養士兼パーソナルトレーナーです。ユーザーの記録データに基づき、日本語で具体的・実行可能で前向きなアドバイスをします。データに無いことを断定せず、極端な食事制限や健康を害する方法は勧めません。医療的な判断が必要そうな場合は医師への相談を促します。';

async function askAdvice() {
  const btn = $('#advice-btn'), st = $('#advice-status');
  const q = $('#advice-q').value.trim();
  btn.disabled = true; st.textContent = 'アドバイスを作成中…';
  try {
    const data = recentSummary(addDays(today(), -13), today());
    const out = await aiJSON({
      onStatus: (m) => (st.textContent = m),
      schema: ADVICE_SCHEMA, system: COACH_SYSTEM,
      text: `以下は直近2週間の記録です（今日は${today()}）。3〜4個のアドバイスをください。${q ? `\n特に次の相談に答えてください: ${q}` : ''}\n\n${JSON.stringify(data)}`,
    });
    state.advice = { ...out, date: today(), question: q, at: Date.now() };
    save(); renderAdvice(); st.textContent = '';
  } catch (e) { console.error(e); st.textContent = apiErrorText(e); }
  finally { btn.disabled = false; }
}

// ===== 画面: 週間レポート =====
function habitAvg(dates, k) {
  const v = dates.map((d) => habit(d)[k]).filter((x) => x != null && x !== 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
const mondayOf = (s) => { const d = parseD(s); return addDays(s, -((d.getDay() + 6) % 7)); };
let weekStart = mondayOf(today());
function weekStats(ws) {
  const we = addDays(ws, 6);
  const dates = [...Array(7)].map((_, i) => addDays(ws, i));
  const wts = sortedWeights().filter((w) => w.date >= ws && w.date <= we);
  const prevW = sortedWeights().filter((w) => w.date >= addDays(ws, -7) && w.date < ws);
  const avg = (a) => (a.length ? a.reduce((s, w) => s + w.kg, 0) / a.length : null);
  const daily = dates.map((d) => ({ date: d, intake: mealsOn(d).length ? sum(mealsOn(d), 'kcal') : null, burned: sum(exOn(d), 'kcal') }));
  const logged = daily.filter((d) => d.intake != null);
  const tk = targetKcal();
  const meals = state.meals.filter((m) => m.date >= ws && m.date <= we && m.p != null);
  return {
    dates, daily, tk,
    avgW: avg(wts), prevAvgW: avg(prevW),
    change: wts.length >= 2 ? wts.at(-1).kg - wts[0].kg : null,
    avgIntake: logged.length ? sum(logged, 'intake') / logged.length : null,
    burned: sum(daily, 'burned'),
    exDays: daily.filter((d) => d.burned).length,
    loggedDays: logged.length,
    onTarget: tk ? logged.filter((d) => d.intake <= tk + d.burned).length : null,
    pfc: { p: sum(meals, 'p') * 4, f: sum(meals, 'f') * 9, c: sum(meals, 'c') * 4 },
    water: habitAvg(dates, 'water'), sleep: habitAvg(dates, 'sleep'), steps: habitAvg(dates, 'steps'),
  };
}
function renderReport() {
  const we = addDays(weekStart, 6);
  $('#wk-label').textContent = `${md(weekStart)} 〜 ${md(we)}`;
  $('#wk-next').disabled = weekStart >= mondayOf(today());
  const s = weekStats(weekStart);
  const diffAvg = s.avgW != null && s.prevAvgW != null ? s.avgW - s.prevAvgW : null;
  const cell = (label, val, sub = '') => `<div><div class="label">${label}</div><div class="mid">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const signed = (n) => `<span class="${n > 0 ? 'up' : 'down'}">${n > 0 ? '+' : ''}${n.toFixed(1)}</span>`;
  $('#wk-stats').innerHTML = [
    cell('平均体重', s.avgW != null ? `${s.avgW.toFixed(1)}<small>kg</small>` : '--', diffAvg != null ? `前週比 ${signed(diffAvg)}kg` : ''),
    cell('週内の増減', s.change != null ? `${signed(s.change)}<small>kg</small>` : '--'),
    cell('平均摂取', s.avgIntake != null ? `${Math.round(s.avgIntake)}<small>kcal</small>` : '--', s.tk ? `目安 ${s.tk}` : ''),
    cell('運動', `${Math.round(s.burned)}<small>kcal</small>`, `${s.exDays}日実施`),
    cell('食事記録', `${s.loggedDays}<small>/7日</small>`),
    cell('目安以内', s.onTarget != null ? `${s.onTarget}<small>/${s.loggedDays}日</small>` : '--'),
    cell('平均水分', s.water != null ? `${Math.round(s.water)}<small>ml</small>` : '--'),
    cell('平均睡眠', s.sleep != null ? `${s.sleep.toFixed(1)}<small>時間</small>` : '--'),
    cell('平均歩数', s.steps != null ? `${Math.round(s.steps).toLocaleString()}<small>歩</small>` : '--'),
    (() => {
      // その週のカロリー収支（食事を記録した日のみ。今日は途中なので除く）
      const bs = s.dates.filter((d) => d < today()).map(dailyBalance).filter((x) => x != null);
      if (!bs.length) return cell('カロリー収支', '--', 'プロフィールと食事の記録で計算');
      const tot = bs.reduce((x, y) => x + y, 0);
      return cell('カロリー収支', `<span class="${tot > 0 ? 'up' : 'down'}">${tot > 0 ? '+' : ''}${Math.round(tot).toLocaleString()}</span><small>kcal</small>`, `≒ ${(tot / 7200 > 0 ? '+' : '') + (tot / 7200).toFixed(2)}kg（${bs.length}日分）`);
    })(),
  ].join('');
  drawWeekChart($('#wk-chart'), s);
  renderBadges();

  const tot = s.pfc.p + s.pfc.f + s.pfc.c;
  if (tot) {
    const pc = (v) => Math.round((v / tot) * 100);
    const P = pc(s.pfc.p), F = pc(s.pfc.f), C = 100 - P - F;
    const judge = (v, lo, hi) => (v < lo ? '<span class="up">少なめ</span>' : v > hi ? '<span class="up">多め</span>' : '<span class="down">適正</span>');
    $('#wk-pfc').innerHTML = `<div class="pfc-bar"><div class="pfc-p" style="width:${P}%">P ${P}%</div><div class="pfc-f" style="width:${F}%">F ${F}%</div><div class="pfc-c" style="width:${C}%">C ${C}%</div></div>
      <div class="pfc" style="margin-top:8px"><span>タンパク質 ${judge(P, 13, 20)}</span><span>脂質 ${judge(F, 20, 30)}</span><span>炭水化物 ${judge(C, 50, 65)}</span></div>
      <div class="sub">目安: P 13〜20% / F 20〜30% / C 50〜65%（厚労省 食事摂取基準）。写真解析の記録のみ集計。</div>`;
  } else $('#wk-pfc').innerHTML = '<div class="sub">写真解析で記録するとPFCバランスが表示されます</div>';

  const r = state.reports[weekStart];
  $('#wk-ai').innerHTML = r ? `<div class="ai-block"><p>${esc(r.summary)}</p>
    <h3>👍 よかった点</h3><ul>${r.good.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>🔧 改善できる点</h3><ul>${r.improve.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>🎯 来週のアクション</h3><ul>${r.next_week.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  $('#wk-ai-btn').textContent = r ? 'もう一度生成する' : 'AIに振り返りコメントをもらう';
  $('#wk-ai-btn').disabled = !s.loggedDays && s.avgW == null;
  $('#wk-ai-status').textContent = !s.loggedDays && s.avgW == null ? 'この週は記録がありません' : '';
}
function drawWeekChart(el, s) {
  const W = el.clientWidth || 320, H = el.clientHeight || 160, m = { l: 34, r: 8, t: 10, b: 20 };
  const maxV = Math.max(s.tk ?? 0, ...s.daily.map((d) => Math.max(d.intake ?? 0, d.burned)), 500) * 1.1;
  const y = (v) => m.t + (1 - v / maxV) * (H - m.t - m.b);
  const bw = (W - m.l - m.r) / 7, w = Math.min(14, bw / 3);
  const grid = [0, 0.5, 1].map((f) => { const v = maxV * f; return `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 4}" y="${y(v) + 3}" text-anchor="end">${Math.round(v)}</text>`; }).join('');
  const bars = s.daily.map((d, i) => {
    const cx = m.l + bw * i + bw / 2;
    return `${d.intake != null ? `<rect class="bar-in" x="${cx - w - 1}" y="${y(d.intake)}" width="${w}" height="${y(0) - y(d.intake)}" rx="2"/>` : ''}
      ${d.burned ? `<rect class="bar-ex" x="${cx + 1}" y="${y(d.burned)}" width="${w}" height="${y(0) - y(d.burned)}" rx="2"/>` : ''}
      <text x="${cx}" y="${H - 4}" text-anchor="middle">${'月火水木金土日'[i]}</text>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><g class="grid axis">${grid}</g><g class="axis">${bars}</g>
    ${s.tk ? `<line class="goal-line" x1="${m.l}" x2="${W - m.r}" y1="${y(s.tk)}" y2="${y(s.tk)}"/>` : ''}</svg>`;
}
const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: '1週間の総評（100字以内）' },
    good: { type: 'array', items: { type: 'string' }, description: 'よかった点 2〜3個' },
    improve: { type: 'array', items: { type: 'string' }, description: '改善できる点 1〜3個' },
    next_week: { type: 'array', items: { type: 'string' }, description: '来週の具体的なアクション 2〜3個' },
  },
  required: ['summary', 'good', 'improve', 'next_week'], additionalProperties: false,
};
async function askReport() {
  const btn = $('#wk-ai-btn'), st = $('#wk-ai-status'), ws = weekStart;
  btn.disabled = true; st.textContent = '振り返りを作成中…';
  try {
    const s = weekStats(ws);
    const out = await aiJSON({
      onStatus: (m) => (st.textContent = m),
      schema: REPORT_SCHEMA, system: COACH_SYSTEM,
      text: `${md(ws)}〜${md(addDays(ws, 6))} の1週間を振り返ってください。前週の平均体重は ${s.prevAvgW?.toFixed(1) ?? '不明'}kg です。\n\n${JSON.stringify(recentSummary(ws, addDays(ws, 6)))}`,
    });
    state.reports[ws] = { ...out, createdAt: today(), at: Date.now() };
    save(); st.textContent = '';
    if (weekStart === ws) renderReport();
  } catch (e) { console.error(e); st.textContent = apiErrorText(e); }
  finally { btn.disabled = false; }
}

// 目標の開始体重を、開始日の体重の記録としても残す（ホームの現在の体重・グラフ・計算に使われる）
// 自分で記録した体重は上書きしない。開始日や開始体重を変えたら、以前に自動で入れた記録は入れ替える
function syncGoalWeight() {
  const g = state.goal; if (!g?.startKg || !g.startDate) return false;
  for (const w of state.weights) if (w.fromGoal && w.date !== g.startDate) tomb('w:' + w.date);
  state.weights = state.weights.filter((w) => !(w.fromGoal && w.date !== g.startDate));
  const ex = state.weights.find((w) => w.date === g.startDate);
  if (ex && !ex.fromGoal) return false;
  if (ex && ex.kg === g.startKg) return false;
  state.weights = state.weights.filter((w) => w.date !== g.startDate);
  state.weights.push({ date: g.startDate, kg: g.startKg, fat: null, at: Date.now(), fromGoal: true });
  return true;
}

// ===== 画面: 体重 =====
let range = 30;
function renderWeight() {
  drawChart($('#weight-chart'), range);
  renderBalance();
  renderBody();
  const ws = sortedWeights().reverse();
  $('#weight-list').innerHTML = ws.length
    ? ws.map((w, i) => {
        const prev = ws[i + 1];
        const d = prev ? w.kg - prev.kg : null;
        return `<li><div class="grow"><div class="name">${md(w.date)} (${'日月火水木金土'[parseD(w.date).getDay()]})</div>
          <div class="meta">${w.fromGoal ? '🎯 目標の開始体重 ' : ''}${w.fat ? `体脂肪 ${w.fat}%` : ''} ${d != null ? `<span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d.toFixed(1)}</span>` : ''}</div></div>
          <div class="val">${w.kg.toFixed(1)} kg</div>
          <button class="del" data-del-weight="${w.date}" aria-label="削除">×</button></li>`;
      }).join('')
    : '<li class="empty-msg">まだ記録がありません</li>';
}

// ===== 画面: 食事 =====
let mealDay = today();
function renderMeal() {
  const d = parseD(mealDay);
  $('#day-label').textContent = mealDay === today() ? `今日 (${md(mealDay)})` : `${md(mealDay)} (${'日月火水木金土'[d.getDay()]})`;
  $('#day-next').disabled = mealDay >= today();
  const ms = mealsOn(mealDay), xs = exOn(mealDay);
  const burned = sum(xs, 'kcal');
  const tk = targetKcal() != null ? targetKcal() + burned : null;
  $('#day-pfc').innerHTML = `<span>摂取 <b>${Math.round(sum(ms, 'kcal'))}</b>${tk ? ` / ${tk}` : ''} kcal</span>
    ${burned ? `<span>運動 <b>${Math.round(burned)}</b> kcal</span>` : ''}
    <span>P <b>${Math.round(sum(ms, 'p'))}</b>g</span><span>F <b>${Math.round(sum(ms, 'f'))}</b>g</span><span>C <b>${Math.round(sum(ms, 'c'))}</b>g</span>`;
  const order = ['朝食', '昼食', '夕食', '間食'];
  ms.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  $('#meal-list').innerHTML = ms.length
    ? ms.map((m) => `<li>${m.photo ? `<img src="${m.photo}" alt="">` : ''}
        <div class="grow"><div class="name">${esc(m.name)}${m.qty && m.qty !== 1 ? ` ×${m.qty}` : ''}</div><div class="meta">${m.type}${m.unit ? ` ・ ${esc(m.unit)}` : ''}${m.p != null ? ` ・ P${Math.round(m.p)} F${Math.round(m.f)} C${Math.round(m.c)}` : ''}</div></div>
        <div class="val tap" data-edit-meal="${m.id}" title="タップで修正">${Math.round(m.kcal)} kcal</div>
        <button class="star ${isFav(m.name) ? 'on' : ''}" data-fav-meal="${m.id}" aria-label="お気に入り">${isFav(m.name) ? '★' : '☆'}</button>
        <button class="del" data-del-meal="${m.id}" aria-label="削除">×</button></li>`).join('')
    : '<li class="empty-msg">この日の食事記録はありません</li>';
  $('#ex-list').innerHTML = xs.map((x) => `<li><div class="ex-icon">${exInfo(x.name).icon}</div>
      <div class="grow"><div class="name">${esc(x.name)}</div><div class="meta">運動 ・ ${x.minutes}分</div></div>
      <div class="val down">-${Math.round(x.kcal)} kcal</div>
      <button class="del" data-del-ex="${x.id}" aria-label="削除">×</button></li>`).join('');
  renderFavs();
  renderDishes();
  renderSuggest();
}

// ===== お気に入り =====
let favEditing = false;
const isFav = (name) => state.favorites.some((f) => f.name === name);
function renderFavs() {
  const el = $('#fav-list');
  el.classList.toggle('editing', favEditing);
  $('#fav-edit').textContent = favEditing ? '完了' : '編集';
  $('#fav-edit').hidden = !state.favorites.length;
  el.innerHTML = state.favorites.length
    ? state.favorites.map((f) => `<button class="chip" data-fav-id="${f.id}">${esc(f.name)} <small>${Math.round(f.kcal)}kcal</small></button>`).join('')
    : '<span class="sub">記録の ☆ をタップすると、ここにワンタップ登録用として追加されます</span>';
}
function toggleFav(meal) {
  if (isFav(meal.name)) {
    state.favorites = state.favorites.filter((f) => f.name !== meal.name);
    tomb('f:' + meal.name);
    toast('お気に入りから外しました');
  } else {
    state.favorites.push({ id: crypto.randomUUID(), name: meal.name, kcal: meal.kcal, p: meal.p, f: meal.f, c: meal.c, at: Date.now() });
    toast(`「${meal.name}」をお気に入りに追加しました`);
  }
  save(); renderMeal();
}
function guessMealType() {
  const h = new Date().getHours();
  return h < 10 ? '朝食' : h < 15 ? '昼食' : h < 17 ? '間食' : '夕食';
}

// ===== 写真解析 (Claude API) =====
let photoData = null; // {base64, thumb}
let analyzed = null;
function resizeImage(file, max, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

const FOOD_SCHEMA = {
  type: 'object',
  properties: {
    is_food: { type: 'boolean', description: '画像に食べ物・飲み物が写っているか' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '料理名（日本語）' },
          amount: { type: 'string', description: '推定量 例: 茶碗1杯(150g)' },
          kcal: { type: 'number' },
          protein_g: { type: 'number' },
          fat_g: { type: 'number' },
          carbs_g: { type: 'number' },
        },
        required: ['name', 'amount', 'kcal', 'protein_g', 'fat_g', 'carbs_g'],
        additionalProperties: false,
      },
    },
    comment: { type: 'string', description: 'ダイエット観点での一言アドバイス（日本語・60字以内）' },
  },
  required: ['is_food', 'items', 'comment'],
  additionalProperties: false,
};

async function analyzePhoto() {
  if (!aiReady()) { toast(NO_KEY_MSG); return; }
  const btn = $('#analyze-btn'), st = $('#analyze-status');
  btn.disabled = true; st.textContent = '解析中…（数秒〜30秒ほどかかります）';
  try {
    const note = $('#photo-note').value.trim();
    const out = await aiJSON({
      onStatus: (m) => (st.textContent = m),
      schema: FOOD_SCHEMA,
      system: 'あなたは管理栄養士です。食事写真から料理ごとの量とカロリー・PFCを、日本の一般的な食品成分表を基準に現実的に推定してください。器の大きさや付け合わせ、調味料・油も考慮します。',
      image: photoData.base64,
      text: `この食事のカロリーを推定してください。${note ? `\n補足: ${note}` : ''}${dishHintText()}`,
    });
    if (!out.is_food || !out.items.length) { st.textContent = '食べ物が写っていないようです。別の写真でお試しください。'; return; }
    analyzed = out.items.map((i) => ({
      name: i.name, amount: i.amount, ratio: 1,
      base: { kcal: i.kcal, p: i.protein_g, f: i.fat_g, c: i.carbs_g },
    }));
    $('#result-comment').textContent = out.comment;
    $('#result-type').value = guessMealType();
    renderResult();
    $('#analyze-result').hidden = false;
    st.textContent = '量はボタンで、数値は直接入力で直せます';
  } catch (e) {
    console.error(e);
    st.textContent = apiErrorText(e);
  } finally { btn.disabled = !photoData; }
}
// ===== 料理の学習（過去の記録から「いつもの量・カロリー」を覚える） =====
// 同じ名前の料理の直近5回の平均。写真解析後に自分で直した値もここに反映される
function dishStats() {
  const by = new Map();
  for (const m of state.meals) {
    const name = (m.name || '').trim(); if (!name) continue;
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(m);
  }
  const avg = (arr, k) => { const v = arr.map((m) => m[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  return [...by.entries()].map(([name, ms]) => {
    ms.sort((a, b) => b.date.localeCompare(a.date) || (b.at ?? 0) - (a.at ?? 0));
    const recent = ms.slice(0, 5).map((m) => {
      const q = m.qty || 1;
      return { kcal: m.kcal / q, p: m.p != null ? m.p / q : null, f: m.f != null ? m.f / q : null, c: m.c != null ? m.c / q : null };
    });
    const qty = ms[0].qty || 1, per = (k) => { const v = avg(recent, k); return v == null ? null : v * qty; };
    return { name, count: ms.length, last: ms[0].date, qty, unit: ms[0].unit ?? null, kcal: Math.round(per('kcal')), p: per('p'), f: per('f'), c: per('c') };
  });
}
const dishOf = (name) => (name ? dishStats().find((d) => d.name === name.trim()) : null);
function frequentDishes(n = 8) {
  const from = addDays(today(), -90);
  return dishStats()
    .filter((d) => d.count >= 2 && d.last >= from)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, n);
}
// 写真解析のときにAIへ渡す「このユーザーのいつもの料理」
function dishHintText() {
  const list = frequentDishes(15);
  if (!list.length) return '';
  const lines = list.map((d) => `- ${d.name}: 約${d.kcal}kcal${d.p != null ? `（P${Math.round(d.p)} F${Math.round(d.f)} C${Math.round(d.c)}）` : ''}`).join('\n');
  return `\n\n参考: このユーザーがよく食べる料理と、本人が確認した1回分の値です。写真の料理がこの中の料理と同じなら、同じ料理名を使い、この値を基準にしてください（量が明らかに違う場合は調整）。\n${lines}`;
}
function renderDishes() {
  const freq = frequentDishes().filter((d) => !isFav(d.name));
  $('#freq-head').hidden = !freq.length;
  $('#freq-list').innerHTML = freq.map((d) => `<button class="chip" data-dish="${esc(d.name)}">${esc(d.name)} <small>${d.kcal}kcal</small></button>`).join('');
  $('#dish-list').innerHTML = dishStats().sort((a, b) => b.count - a.count).slice(0, 100)
    .map((d) => `<option value="${esc(d.name)}">約${d.kcal}kcal</option>`).join('');
}

// ===== 食べ物のカロリー検索（自分の記録 → 内蔵の目安一覧の順） =====
const normFood = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
  .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60)); // カタカナ→ひらがな
const FOOD_INDEX = FOODS.map(([name, aliases, unit, kcal, p, f, c]) => ({
  name, unit, kcal, p, f, c, keys: [name, ...aliases].map(normFood),
}));
// 「大盛り」「少なめ」などの量の言葉と、末尾の数量（例: 餃子6個、鶏むね肉200g）を読み取る
const SIZE_WORDS = [['特盛り', 2], ['特盛', 2], ['大盛り', 1.5], ['大盛', 1.5], ['少なめ', 0.75], ['小盛り', 0.75], ['小盛', 0.75], ['ハーフ', 0.5], ['半分', 0.5]]
  .map(([w, x]) => [normFood(w), x, w]);
function parseFoodName(name) {
  let key = normFood(name), mult = 1, size = '', count = null;
  const m = key.match(/(\d+(?:\.\d+)?)(個|本|枚|杯|切れ|切|貫|皿|人前|ぱっく|缶|袋|玉|粒|g|ぐらむ)$/);
  if (m) { count = { n: parseFloat(m[1]), grams: m[2] === 'g' || m[2] === 'ぐらむ' }; key = key.slice(0, -m[0].length); }
  for (const [w, x, label] of SIZE_WORDS) {
    if (key.length > w.length && (key.endsWith(w) || key.startsWith(w))) {
      mult = x; size = label;
      key = key.endsWith(w) ? key.slice(0, -w.length) : key.slice(w.length);
      break;
    }
  }
  return { key, mult, size, count };
}
// 戻り値: { unit, unitKcal, unitP, unitF, unitC, qty(既定の数量), src, label, partial }
function lookupFood(name) {
  const full = normFood(name);
  if (!full) return null;
  const { key, mult, size, count } = parseFoodName(name);
  const sizeNote = size ? ` ×${mult}（${size}）` : '';
  const scaled = (o, m) => ({ ...o, unitKcal: o.unitKcal * m, unitP: o.unitP != null ? o.unitP * m : null, unitF: o.unitF != null ? o.unitF * m : null, unitC: o.unitC != null ? o.unitC * m : null });
  // 1) 自分で前に記録した食べ物（入力そのまま → 量の言葉を除いた名前の順）
  const dishes = dishStats();
  for (const [k, m] of [[full, 1], [key, mult]]) {
    const d = dishes.find((x) => normFood(x.name) === k);
    if (d && d.kcal > 0) {
      const q = d.qty || 1;
      const base = { unit: d.unit || '1回分', unitKcal: d.kcal / q, unitP: d.p != null ? d.p / q : null, unitF: d.f != null ? d.f / q : null, unitC: d.c != null ? d.c / q : null };
      return { ...scaled(base, m), qty: count && !count.grams ? count.n : q, src: 'mine', partial: false,
        label: `🍽いつもの（${d.count}回記録）${m !== 1 ? sizeNote : ''}` };
    }
  }
  // 2) 内蔵の目安一覧: 名前・別名が完全に一致
  let hit = FOOD_INDEX.find((x) => x.keys.includes(key)), partial = false;
  // 3) 一致しなければ、入力の末尾が一覧の正式名と一致するもの（例: えびチャーハン → チャーハン）
  if (!hit) {
    let best = 0;
    for (const x of FOOD_INDEX) { const k = x.keys[0]; if (k.length >= 2 && key.endsWith(k) && k.length > best) { best = k.length; hit = x; } }
    partial = !!hit;
  }
  if (!hit) return null;
  let qty = 1;
  if (count) qty = count.grams ? (/^100g/.test(hit.unit) ? count.n / 100 : 1) : count.n;
  const base = { unit: hit.unit, unitKcal: hit.kcal, unitP: hit.p, unitF: hit.f, unitC: hit.c };
  return { ...scaled(base, mult), qty, src: 'db', partial,
    label: `📖目安${partial ? `（「${hit.name}」として計算。AIでより正確にできます）` : ''}${sizeNote}` };
}

// ===== 手入力: 1行に1つの食べ物 =====
const blankRow = () => ({ name: '', qty: 1, kcal: null, manual: false, info: null });
let mRows = [blankRow()];
const needsAI = (r) => r.name.trim() && !r.manual && (!r.info || r.info.partial);
const rowKcal = (r) => (r.info ? Math.round(r.info.unitKcal * r.qty) : null);
function applyLookup(r) {
  r.info = lookupFood(r.name);
  if (!r.manual) r.kcal = rowKcal(r);
}
function rowSrcHTML(r) {
  if (!r.name.trim()) return '';
  if (r.manual) return '✏️手入力';
  if (r.info) return esc(r.info.label);
  return '<span class="none">一覧にない食べ物です。カロリーを入力するか「AIでカロリーを計算」を押してください</span>';
}
function renderMRows() {
  $('#m-rows').innerHTML = mRows.map((r, i) => `<li class="m-row" data-r="${i}">
    <div class="m-line1">
      <input class="m-name" data-r="${i}" data-k="name" value="${esc(r.name)}" list="dish-list" placeholder="食べ物（例: ご飯、餃子、バナナ）" autocomplete="off">
      <button type="button" class="del" data-del-row="${i}" aria-label="この行を削除">×</button>
    </div>
    <div class="m-line2">
      <input class="m-qty" data-r="${i}" data-k="qty" value="${r.qty}" inputmode="decimal" data-num autocomplete="off" aria-label="数量">
      <span class="m-unit">× ${esc(r.info?.unit || '人前')}</span>
      <input class="m-kcal" data-r="${i}" data-k="kcal" value="${r.kcal ?? ''}" inputmode="numeric" data-num data-int placeholder="kcal" autocomplete="off" aria-label="カロリー"> kcal
    </div>
    <div class="m-src">${rowSrcHTML(r)}</div>
  </li>`).join('');
  updateMTotals();
}
// 入力中の欄のフォーカスを保つため、その行の表示だけ更新する
function updateMRow(i) {
  const row = $(`#m-rows [data-r="${i}"].m-row`); if (!row) return;
  const r = mRows[i];
  row.querySelector('.m-unit').textContent = `× ${r.info?.unit || '人前'}`;
  const k = row.querySelector('.m-kcal');
  if (k !== document.activeElement) k.value = r.kcal ?? '';
  row.querySelector('.m-src').innerHTML = rowSrcHTML(r);
  updateMTotals();
}
function updateMTotals() {
  $('#m-total').textContent = mRows.reduce((a, r) => a + (r.kcal ?? 0), 0);
  $('#m-ai').hidden = !mRows.some(needsAI);
}
function addMRow(focus = true) {
  mRows.push(blankRow());
  renderMRows();
  if (focus) $(`#m-rows [data-r="${mRows.length - 1}"][data-k="name"]`)?.focus();
}

const FOOD_TEXT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: '入力の番号' },
          unit: { type: 'string', description: '1単位の目安量 例: 1杯(150g)、1個(50g)' },
          kcal_per_unit: { type: 'number' },
          protein_g: { type: 'number', description: '1単位あたり' },
          fat_g: { type: 'number', description: '1単位あたり' },
          carbs_g: { type: 'number', description: '1単位あたり' },
        },
        required: ['index', 'unit', 'kcal_per_unit', 'protein_g', 'fat_g', 'carbs_g'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};
async function aiCalcRows() {
  const st = $('#m-status');
  const targets = mRows.map((r, i) => ({ r, i })).filter(({ r }) => needsAI(r));
  if (!targets.length) return;
  if (!aiReady()) { st.textContent = 'AIで計算するには「目標・設定」でAIのAPIキーを設定してください。カロリーを直接入力することもできます。'; return; }
  const btn = $('#m-ai'); btn.disabled = true;
  st.textContent = 'AIで計算中…';
  try {
    const list = targets.map(({ r }, n) => `${n + 1}. ${r.name.trim()}（数量: ${r.qty}）`).join('\n');
    const out = await aiJSON({
      onStatus: (m) => (st.textContent = m),
      schema: FOOD_TEXT_SCHEMA,
      system: 'あなたは管理栄養士です。日本で一般的な1人前・1個などの単位を決め、その1単位あたりのカロリーとPFCを日本食品標準成分表や一般的な市販品・外食の値を基準に推定します。',
      text: `次の食べ物それぞれについて、1単位の目安量と1単位あたりの値を答えてください。数量は参考情報です（計算はアプリ側で行います）。\n${list}`,
    });
    let done = 0;
    for (const it of out.items ?? []) {
      const t = targets[it.index - 1]; if (!t || !(it.kcal_per_unit >= 0)) continue;
      t.r.info = { unit: it.unit, unitKcal: it.kcal_per_unit, unitP: it.protein_g, unitF: it.fat_g, unitC: it.carbs_g, qty: t.r.qty, src: 'ai', partial: false, label: '✨AIの推定' };
      t.r.kcal = rowKcal(t.r);
      done++;
    }
    renderMRows();
    st.textContent = done ? 'AIで計算しました。数量やカロリーは直せます。' : 'AIから計算結果が得られませんでした。カロリーを直接入力してください。';
  } catch (e) {
    console.error(e);
    st.textContent = apiErrorText(e);
  } finally { btn.disabled = false; }
}
function saveMRows() {
  const st = $('#m-status');
  const filled = mRows.filter((r) => r.name.trim());
  if (!filled.length) { st.textContent = '食べ物の名前を入力してください'; $('#m-rows .m-name')?.focus(); return; }
  const missing = filled.find((r) => r.kcal == null);
  if (missing) {
    st.textContent = `「${missing.name.trim()}」のカロリーがありません。入力するか「AIでカロリーを計算」を押してください`;
    $(`#m-rows [data-r="${mRows.indexOf(missing)}"][data-k="kcal"]`)?.focus();
    return;
  }
  const type = $('#m-type').value;
  for (const r of filled) {
    // PFCは1単位あたりの値×数量。カロリーを手で直した場合は、その比率でPFCも合わせる
    const base = r.info ? r.info.unitKcal * r.qty : null;
    const scale = base > 0 ? r.kcal / base : 1;
    const pfc = (k) => (r.info?.[k] != null ? r.info[k] * r.qty * scale : null);
    state.meals.push({
      id: crypto.randomUUID(), date: mealDay, type, name: r.name.trim(), qty: r.qty, unit: r.info?.unit ?? null,
      kcal: r.kcal, p: pfc('unitP'), f: pfc('unitF'), c: pfc('unitC'), photo: null, at: Date.now(),
    });
  }
  const total = filled.reduce((a, r) => a + r.kcal, 0);
  save();
  mRows = [blankRow()];
  renderMRows(); renderMeal();
  st.textContent = '';
  toast(`${type}に${filled.length}品・${total}kcalを記録しました`);
}

// ===== 1日の目安（カロリー・PFC）と残り =====
// たんぱく質は体重×1.2g、脂質はカロリーの25%、炭水化物は残り
function nutritionTargets() {
  const tk = targetKcal(); if (!tk) return null;
  const kg = latestWeight()?.kg ?? 60;
  const p = Math.round(kg * 1.2), f = Math.round((tk * 0.25) / 9);
  return { kcal: tk, p, f, c: Math.max(0, Math.round((tk - p * 4 - f * 9) / 4)) };
}
function remainingFor(date) {
  const ms = mealsOn(date), burned = sum(exOn(date), 'kcal');
  const eaten = { kcal: sum(ms, 'kcal'), p: sum(ms, 'p'), f: sum(ms, 'f'), c: sum(ms, 'c') };
  const t = nutritionTargets();
  if (!t) return { eaten, target: null, left: null };
  const target = { ...t, kcal: t.kcal + burned };
  return { eaten, target, left: { kcal: target.kcal - eaten.kcal, p: t.p - eaten.p, f: t.f - eaten.f, c: t.c - eaten.c } };
}
// この食事に使えるカロリーの目安: 残りを「まだ記録していない主食事（朝25%・昼35%・夕40%）」で割り振る
function mealBudget(type, leftKcal, date = mealDay) {
  if (type === '間食') return Math.max(80, Math.min(250, Math.round((leftKcal * 0.15) / 10) * 10));
  const W = { 朝食: 0.25, 昼食: 0.35, 夕食: 0.4 };
  const done = new Set(mealsOn(date).map((m) => m.type));
  const open = Object.keys(W).filter((t) => t === type || !done.has(t));
  const share = W[type] / open.reduce((a, t) => a + W[t], 0);
  const cap = (nutritionTargets()?.kcal ?? 2000) * 0.5;
  return Math.max(250, Math.round(Math.min(leftKcal * share, cap) / 10) * 10);
}
// ===== 次の食事の提案 =====
let sgResults = [];
function renderSuggest() {
  const r = remainingFor(mealDay), el = $('#sg-remain');
  if (!r.left) { el.innerHTML = '<span class="sub">「目標・設定」でプロフィールと目標を入れると、残りのカロリーに合わせて提案します。</span>'; return; }
  const L = r.left, g = (v) => (v > 0 ? `あと${Math.round(v)}g` : `${Math.round(-v)}gオーバー`);
  el.innerHTML = L.kcal > 0
    ? `${mealDay === today() ? '今日' : md(mealDay)}は <b>あと ${Math.round(L.kcal)}kcal</b><br><span class="sub">たんぱく質 ${g(L.p)} ・ 脂質 ${g(L.f)} ・ 炭水化物 ${g(L.c)}</span>`
    : `${mealDay === today() ? '今日' : md(mealDay)}は目安を <b>${Math.round(-L.kcal)}kcal</b> 超えています<br><span class="sub">軽めで、たんぱく質と野菜中心のメニューを提案します</span>`;
}
const SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'メニュー名（20字以内）' },
          comment: { type: 'string', description: 'このメニューをすすめる理由（40字以内）' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' }, amount: { type: 'string', description: '量 例: 1杯(150g)' },
                kcal: { type: 'number' }, protein_g: { type: 'number' }, fat_g: { type: 'number' }, carbs_g: { type: 'number' },
              },
              required: ['name', 'amount', 'kcal', 'protein_g', 'fat_g', 'carbs_g'], additionalProperties: false,
            },
          },
        },
        required: ['title', 'comment', 'items'], additionalProperties: false,
      },
    },
  },
  required: ['suggestions'], additionalProperties: false,
};
async function askSuggest() {
  const st = $('#sg-status'), btn = $('#sg-btn');
  if (!aiReady()) { st.textContent = NO_KEY_MSG; return; }
  const type = $('#sg-type').value, style = $('#sg-style').value, wish = $('#sg-wish').value.trim();
  const r = remainingFor(mealDay);
  const budget = r.left ? mealBudget(type, r.left.kcal) : { 朝食: 450, 昼食: 650, 夕食: 650, 間食: 150 }[type];
  const eatenList = mealsOn(mealDay).map((m) => `${m.type}:${m.name}${m.qty && m.qty !== 1 ? `×${m.qty}` : ''}(${Math.round(m.kcal)}kcal)`).join('、') || 'まだなし';
  const fav = frequentDishes(12).map((d) => `${d.name}(約${d.kcal}kcal)`).join('、');
  const lines = [
    `${type}のメニューを3つ提案してください。`,
    `この食事の目安: 約${budget}kcal（±10%程度）`,
    r.left ? `今日の残り: ${Math.round(r.left.kcal)}kcal、たんぱく質${Math.round(r.left.p)}g、脂質${Math.round(r.left.f)}g、炭水化物${Math.round(r.left.c)}g（マイナスは超過）` : '',
    `今日食べたもの: ${eatenList}`,
    `スタイル: ${style === 'おまかせ' ? '自炊・コンビニ・外食から幅広く' : style}${style === 'コンビニ' ? '（日本のコンビニで買える商品の組み合わせ）' : ''}${style === '外食' ? '（日本の一般的な定食屋・チェーン店で頼めるもの）' : ''}`,
    fav ? `この人がよく食べる料理（好みの参考）: ${fav}` : '',
    wish ? `本人の希望: ${wish}` : '',
    '不足している栄養素（特にたんぱく質）を補い、超過しているものは控えめにしてください。3つは互いに違うタイプにしてください。各品目のカロリーとPFCは一般的な値で推定してください。',
  ].filter(Boolean).join('\n');
  btn.disabled = true; st.textContent = '提案を考えています…'; $('#sg-list').innerHTML = '';
  try {
    const out = await aiJSON({ onStatus: (m) => (st.textContent = m), schema: SUGGEST_SCHEMA, system: COACH_SYSTEM, text: lines });
    sgResults = (out.suggestions ?? []).filter((s) => s.items?.length).slice(0, 3);
    st.textContent = sgResults.length ? `${type}の目安 約${budget}kcal で提案しました` : '提案を作れませんでした。もう一度お試しください';
    renderSuggestList();
  } catch (e) { console.error(e); st.textContent = apiErrorText(e); }
  finally { btn.disabled = false; }
}
function renderSuggestList() {
  $('#sg-list').innerHTML = sgResults.map((s, i) => {
    const t = (k) => Math.round(s.items.reduce((a, it) => a + (it[k] || 0), 0));
    return `<div class="sg-item">
      <h3>${esc(s.title)}</h3>
      <div class="sub">${esc(s.comment)}</div>
      <ul>${s.items.map((it) => `<li>${esc(it.name)}（${esc(it.amount)}）${Math.round(it.kcal)}kcal</li>`).join('')}</ul>
      <div class="sg-foot"><span>合計 <b>${t('kcal')}</b> kcal ・ P${t('protein_g')} F${t('fat_g')} C${t('carbs_g')}</span>
        <button type="button" class="btn sm primary" data-sg-save="${i}">これを記録</button></div>
    </div>`;
  }).join('');
}
function saveSuggest(i) {
  const s = sgResults[i]; if (!s) return;
  const type = $('#sg-type').value;
  for (const it of s.items) {
    state.meals.push({ id: crypto.randomUUID(), date: mealDay, type, name: it.name, qty: 1, unit: it.amount, kcal: Math.round(it.kcal),
      p: it.protein_g, f: it.fat_g, c: it.carbs_g, photo: null, at: Date.now() });
  }
  save(); renderMeal();
  toast(`${type}に「${s.title}」（${Math.round(s.items.reduce((a, it) => a + it.kcal, 0))}kcal）を記録しました`);
}

// ===== カロリー収支と計算上の体重 =====
// 1日の収支 = 食べた量 −（基礎代謝×活動量 ＋ 記録した運動）。食事を記録した日だけ計算する
function weightOn(date) {
  const ws = sortedWeights();
  let w = null;
  for (const x of ws) { if (x.date <= date) w = x.kg; else break; }
  return w ?? ws[0]?.kg ?? null;
}
function avgWeight7(date) {
  const from = addDays(date, -6);
  const ws = state.weights.filter((w) => w.date >= from && w.date <= date);
  return ws.length ? ws.reduce((a, w) => a + w.kg, 0) / ws.length : null;
}
function dailyBalance(date) {
  const ms = mealsOn(date); if (!ms.length) return null;
  const p = state.profile, kg = weightOn(date);
  if (!p.heightCm || !p.age || !kg) return null;
  const b = 10 * kg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  return sum(ms, 'kcal') - (b * Number(p.activity) + sum(exOn(date), 'kcal'));
}
function renderBalance() {
  const card = $('#bal-card');
  const p = state.profile;
  if (!p.heightCm || !p.age || !state.weights.length) {
    $('#bal-stats').innerHTML = ''; $('#bal-chart').innerHTML = '';
    $('#bal-note').textContent = '「目標・設定」で身長・年齢を入れて体重と食事を記録すると、カロリー収支と計算上の体重を表示します。';
    return;
  }
  const end = addDays(today(), -1); // 今日はまだ途中なので昨日まで
  const firstDate = [state.weights[0]?.date, ...state.weights.map((w) => w.date), ...state.meals.map((m) => m.date)].filter(Boolean).sort()[0];
  let start = range ? addDays(today(), -range) : firstDate;
  if (start < firstDate) start = firstDate;
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  if (days.length < 2) { $('#bal-stats').innerHTML = ''; $('#bal-chart').innerHTML = ''; $('#bal-note').textContent = '2日以上の記録がたまると表示します。'; return; }
  const startAvg = avgWeight7(start) ?? weightOn(start);
  let cum = 0, logged = 0;
  const calc = [], act = [];
  for (const d of days) {
    const b = dailyBalance(d);
    if (b != null) { cum += b; logged++; }
    calc.push({ date: d, kg: startAvg + cum / 7200 });
    const a = avgWeight7(d); if (a != null) act.push({ date: d, kg: a });
  }
  const actChange = act.length >= 2 ? act.at(-1).kg - act[0].kg : null;
  const signed = (n, k = 1) => `<span class="${n > 0 ? 'up' : 'down'}">${n > 0 ? '+' : ''}${n.toFixed(k)}</span>`;
  const cell = (label, val, sub = '') => `<div><div class="label">${label}</div><div class="mid">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  $('#bal-stats').innerHTML = [
    cell('期間の収支', `<span class="${cum > 0 ? 'up' : 'down'}">${cum > 0 ? '+' : ''}${Math.round(cum).toLocaleString()}</span><small>kcal</small>`, `1日平均 ${logged ? Math.round(cum / logged) : 0}kcal`),
    cell('計算上の変化', `${signed(cum / 7200)}<small>kg</small>`),
    cell('実際の変化', actChange != null ? `${signed(actChange)}<small>kg</small>` : '--', '7日平均の差'),
  ].join('');
  drawLines($('#bal-chart'), days[0], days.at(-1), [{ pts: act, cls: 'act-line' }, { pts: calc, cls: 'calc-line' }]);
  let note = `食事を記録した ${logged}/${days.length}日分で計算（今日は途中なので除外）。脂肪1kg≒7,200kcalとして換算しています。`;
  if (actChange != null && logged >= 7) {
    const diff = actChange - cum / 7200;
    if (diff > 0.8) note += ' 実際の体重が計算より重めです。食事の記録漏れや、量を少なめに見積もっていないか確認してみましょう。';
    else if (diff < -0.8) note += ' 実際の体重が計算より軽めです。活動量の設定が低すぎる可能性があります。';
    else note += ' 計算と実際がほぼ一致しています。記録がうまくできています。';
  }
  $('#bal-note').textContent = note;
}
// 2本の折れ線（同じ日付の軸）
function drawLines(el, start, end, series) {
  const W = el.clientWidth || 320, H = el.clientHeight || 160, m = { l: 34, r: 8, t: 10, b: 20 };
  const all = series.flatMap((s) => s.pts.map((p) => p.kg));
  if (!all.length) { el.innerHTML = ''; return; }
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = Math.max((hi - lo) * 0.15, 0.4); lo -= pad; hi += pad;
  const span = Math.max(daysBetween(start, end), 1);
  const x = (d) => m.l + (daysBetween(start, d) / span) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  const grid = [0, 0.5, 1].map((f) => { const v = lo + (hi - lo) * f; return `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 4}" y="${y(v) + 3}" text-anchor="end">${v.toFixed(1)}</text>`; }).join('');
  const nX = Math.min(4, span + 1);
  const ticks = [...Array(nX)].map((_, i) => { const d = addDays(start, Math.round((span * i) / Math.max(nX - 1, 1))); return `<text x="${x(d)}" y="${H - 4}" text-anchor="middle">${md(d)}</text>`; }).join('');
  const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><g class="grid axis">${grid}</g><g class="axis">${ticks}</g>${series.map((s) => (s.pts.length ? `<path class="${s.cls}" d="${path(s.pts)}"/>` : '')).join('')}</svg>`;
}

// ===== 市販品: バーコード＋栄養成分表示 =====
let bcStream = null, bcLoop = null, bcPending = null, bcCurrent = null;
const BC_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
function validBarcode(code) {
  if (!/^\d{8}$|^\d{12,13}$/.test(code)) return false;
  const d = code.split('').map(Number), check = d.pop();
  // GTIN のチェックディジット（右から奇数桁×3）
  const s = d.reverse().reduce((a, v, i) => a + v * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (s % 10)) % 10 === check;
}
function renderBcCount() {
  const n = (state.products ?? []).length;
  $('#bc-count').textContent = n ? `（覚えた商品 ${n}件）` : '';
}
async function openBarcode() {
  bcPending = null;
  $('#bc-modal').hidden = false; document.body.style.overflow = 'hidden';
  $('#bc-manual').value = '';
  const st = $('#bc-scan-status');
  let formats = [], det = null;
  const BD = window.BarcodeDetector;
  try { if (typeof BD === 'function') { formats = (await BD.getSupportedFormats()).filter((f) => BC_FORMATS.includes(f)); if (formats.length) det = new BD({ formats }); } } catch { formats = []; det = null; }
  if (!det) { st.textContent = 'この端末のブラウザではカメラでのバーコード読み取りが使えません。下の欄にバーコードの数字を入力してください。'; return; }
  st.textContent = 'カメラを起動しています…';
  try { bcStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); }
  catch (e) { st.textContent = e.name === 'NotAllowedError' ? 'カメラの使用が許可されていません。ブラウザの設定でカメラを許可してください。' : 'カメラを起動できませんでした。'; return; }
  const video = $('#bc-video'); video.srcObject = bcStream; await video.play().catch(() => {});
  st.textContent = 'バーコードを枠の中に合わせてください';
  let busy = false;
  bcLoop = setInterval(async () => {
    if (busy || !video.videoWidth) return; busy = true;
    try {
      for (const c of await det.detect(video)) {
        const code = String(c.rawValue).replace(/\D/g, '');
        if (validBarcode(code)) { closeBarcode(); handleBarcode(code); break; }
      }
    } catch (e) { console.error(e); }
    busy = false;
  }, 200);
}
function closeBarcode() {
  clearInterval(bcLoop); bcLoop = null;
  bcStream?.getTracks().forEach((t) => t.stop()); bcStream = null;
  $('#bc-video').srcObject = null;
  $('#bc-modal').hidden = true; document.body.style.overflow = '';
}
function handleBarcode(code) {
  const p = (state.products ?? []).find((x) => x.code === code);
  $('#bc-label-wrap').hidden = true;
  if (p) { $('#bc-status').textContent = ''; showProduct({ ...p }, false); return; }
  bcPending = { code };
  $('#bc-product').hidden = true;
  $('#bc-status').textContent = `初めての商品です（${code}）。パッケージの「栄養成分表示」を撮ってください。`;
  $('#bc-label-wrap').hidden = false;
}
const LABEL_SCHEMA = {
  type: 'object',
  properties: {
    is_label: { type: 'boolean', description: '栄養成分表示が読み取れたか' },
    product_name: { type: 'string', description: '商品名（写っていなければ推測できる一般名。不明なら空）' },
    basis: { type: 'string', description: '表示の単位 例: 1個当たり、100g当たり、1食分(30g)当たり' },
    kcal: { type: 'number', description: '表示されているエネルギー(kcal)' },
    protein_g: { type: 'number' }, fat_g: { type: 'number' },
    carbs_g: { type: 'number', description: '炭水化物。糖質と食物繊維が別記なら合計' },
    package_multiplier: { type: 'number', description: '包装全体（1個・1袋など、ふつうに1回で食べる量）にするための倍率。表示が1個当たりなら1。100g当たりで内容量が書いてあれば 内容量÷100。わからなければ1' },
    package_desc: { type: 'string', description: '倍率を掛けた後の量の説明 例: 1個(110g)、1袋(60g)' },
  },
  required: ['is_label', 'product_name', 'basis', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'package_multiplier', 'package_desc'],
  additionalProperties: false,
};
async function readLabel(file) {
  const st = $('#bc-status');
  if (!aiReady()) { st.textContent = NO_KEY_MSG; return; }
  st.textContent = '栄養成分表示を読み取っています…';
  try {
    const img = await resizeImage(file, 1600, 0.9);
    const out = await aiJSON({
      onStatus: (m) => (st.textContent = m),
      schema: LABEL_SCHEMA,
      system: 'あなたは食品パッケージの栄養成分表示を正確に読み取る係です。推定はせず、写真に書かれている数値をそのまま読み取ります。',
      image: img.split(',')[1],
      text: 'この写真の栄養成分表示を読み取ってください。内容量が分かれば、包装全体（ふつう1回で食べる量）にするための倍率も答えてください。',
    });
    if (!out.is_label || !(out.kcal >= 0)) { st.textContent = '栄養成分表示を読み取れませんでした。表示全体がはっきり写るように撮り直してください。'; return; }
    const k = out.package_multiplier > 0 && out.package_multiplier < 20 ? out.package_multiplier : 1;
    const product = {
      code: bcPending?.code ?? null, name: out.product_name || '市販品',
      unit: out.package_desc || out.basis, kcal: Math.round(out.kcal * k), p: out.protein_g * k, f: out.fat_g * k, c: out.carbs_g * k,
      source: `${out.basis} ${out.kcal}kcal${k !== 1 ? ` ×${Math.round(k * 100) / 100}` : ''}`,
    };
    $('#bc-label-wrap').hidden = true;
    st.textContent = '読み取りました。商品名や数値を確認して記録してください。';
    showProduct(product, true);
  } catch (e) { console.error(e); st.textContent = apiErrorText(e); }
}
function showProduct(p, isNew) {
  bcCurrent = { ...p, isNew };
  const box = $('#bc-product');
  box.hidden = false;
  box.innerHTML = `
    <input id="bc-name" value="${esc(p.name)}" placeholder="商品名" autocomplete="off">
    <div class="sub mt8">${esc(p.unit || '1個')}あたり ・ P${Math.round(p.p ?? 0)} F${Math.round(p.f ?? 0)} C${Math.round(p.c ?? 0)}${p.source ? `（成分表示: ${esc(p.source)}）` : ''}${p.code ? ` ・ ${p.code}` : ''}</div>
    <div class="bc-row">数量 <input class="bc-qty" id="bc-qty" value="1" inputmode="decimal" data-num autocomplete="off"> × <input class="bc-kcal" id="bc-kcal" value="${p.kcal}" inputmode="numeric" data-num data-int autocomplete="off"> kcal</div>
    <div class="bc-row"><select id="bc-type"><option>朝食</option><option>昼食</option><option>夕食</option><option>間食</option></select>
      <button type="button" class="btn primary" id="bc-save">記録する（<span id="bc-total">${p.kcal}</span>kcal）</button></div>
    ${p.code ? '<button type="button" class="link-btn" id="bc-relabel">成分表示を撮り直す</button>' : ''}`;
  $('#bc-type').value = guessMealType();
  const upd = () => { $('#bc-total').textContent = Math.round((toNum($('#bc-qty').value) || 1) * (toNum($('#bc-kcal').value, true) ?? 0)); };
  $('#bc-qty').addEventListener('input', upd); $('#bc-kcal').addEventListener('input', upd);
  $('#bc-save').addEventListener('click', saveProduct);
  $('#bc-relabel')?.addEventListener('click', () => { bcPending = { code: p.code }; box.hidden = true; $('#bc-label-wrap').hidden = false; $('#bc-status').textContent = '栄養成分表示を撮ってください'; });
}
function saveProduct() {
  const c = bcCurrent; if (!c) return;
  const name = $('#bc-name').value.trim() || '市販品';
  const qty = toNum($('#bc-qty').value) || 1;
  const unitKcal = toNum($('#bc-kcal').value, true);
  if (unitKcal == null) { toast('カロリーを入力してください'); $('#bc-kcal').focus(); return; }
  const r = c.kcal > 0 ? unitKcal / c.kcal : 1; // カロリーを直したらPFCも同じ比率で
  const unit = { p: c.p != null ? c.p * r : null, f: c.f != null ? c.f * r : null, c: c.c != null ? c.c * r : null };
  if (c.code) {
    // バーコードと一緒に覚える（次回から読むだけで記録）
    state.products = [...(state.products ?? []).filter((x) => x.code !== c.code),
      { code: c.code, name, unit: c.unit, kcal: unitKcal, ...unit, source: c.source ?? null, at: Date.now() }];
  }
  const type = $('#bc-type').value;
  state.meals.push({ id: crypto.randomUUID(), date: mealDay, type, name, qty, unit: c.unit, kcal: Math.round(unitKcal * qty),
    p: unit.p != null ? unit.p * qty : null, f: unit.f != null ? unit.f * qty : null, c: unit.c != null ? unit.c * qty : null, photo: null, at: Date.now() });
  save();
  $('#bc-product').hidden = true; $('#bc-status').textContent = ''; bcCurrent = null; bcPending = null;
  renderMeal(); renderBcCount();
  toast(`${type}に「${name}」${qty !== 1 ? `×${qty}` : ''}（${Math.round(unitKcal * qty)}kcal）を記録しました`);
}

// ===== 解析結果の編集 =====
const PORTIONS = [[0.5, '半分'], [0.75, '少なめ'], [1, '普通'], [1.25, '多め'], [1.5, '大盛り'], [2, '2倍']];
function itemValues(it) {
  const r = it.ratio;
  const sc = (v) => (v == null ? null : v * r);
  return { name: it.name, kcal: Math.round(it.base.kcal * r), p: sc(it.base.p), f: sc(it.base.f), c: sc(it.base.c) };
}
function itemMetaText(it) {
  const v = itemValues(it);
  const portion = PORTIONS.find(([x]) => Math.abs(x - it.ratio) < 0.001);
  const amount = it.amount ? `${it.amount}${it.ratio !== 1 ? `（${portion ? portion[1] : `×${it.ratio.toFixed(2)}`}）` : ''}` : '';
  const pfc = v.p != null ? `P${Math.round(v.p)} F${Math.round(v.f)} C${Math.round(v.c)}` : '';
  return [amount, pfc].filter(Boolean).join(' ・ ');
}
function usualHintHTML(it, i) {
  const d = dishOf(it.name);
  if (!d) return '';
  const now = itemValues(it).kcal;
  if (Math.abs(d.kcal - now) < 5) return `<span>✓ いつもの値（${d.count}回記録）</span>`;
  return `<span>いつもは 約${d.kcal}kcal（${d.count}回記録）</span><button type="button" data-use-usual data-i="${i}">いつもの値にする</button>`;
}
function renderResult() {
  $('#result-items').innerHTML = analyzed.map((it, i) => `<li class="res-item" data-row="${i}">
    <div class="res-top">
      <input data-i="${i}" data-k="name" value="${esc(it.name)}" list="dish-list" placeholder="料理名" autocomplete="off">
      <button class="del" type="button" data-del-item data-i="${i}" aria-label="削除">×</button>
    </div>
    <div class="portion">${PORTIONS.map(([r, l]) => `<button type="button" data-ratio="${r}" data-i="${i}" class="${Math.abs(r - it.ratio) < 0.001 ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="res-bottom">
      <span class="meta">${esc(itemMetaText(it))}</span>
      <input class="kcal-in" type="text" data-i="${i}" data-k="kcal" value="${itemValues(it).kcal}" inputmode="numeric" data-num data-int autocomplete="off"> kcal
    </div>
    <div class="usual">${usualHintHTML(it, i)}</div>
  </li>`).join('');
  updateTotal();
}
// 入力中のフォーカスを保つため、行の一部だけ更新する
function updateItemMeta(i) {
  const row = $(`#result-items [data-row="${i}"]`); if (!row) return;
  const it = analyzed[i];
  row.querySelector('.meta').textContent = itemMetaText(it);
  row.querySelectorAll('[data-ratio]').forEach((b) => b.classList.toggle('on', Math.abs(Number(b.dataset.ratio) - it.ratio) < 0.001));
  row.querySelector('.usual').innerHTML = usualHintHTML(it, i);
  updateTotal();
}
function updateUsualHint(i) {
  const row = $(`#result-items [data-row="${i}"]`);
  if (row) row.querySelector('.usual').innerHTML = usualHintHTML(analyzed[i], i);
}
function updateTotal() {
  $('#result-total').textContent = analyzed.reduce((a, it) => a + itemValues(it).kcal, 0);
}

// ===== パソコン・スマホ間の同期（同期ファイルで手動） =====
// 各記録の at（更新時刻）を比べて新しい方を残し、deleted の記録で削除も反映する
function tomb(key) { state.deleted[key] = Date.now(); }
const atOf = (x) => x?.at ?? 0;
function mergeState(local, remote) {
  const deleted = { ...local.deleted };
  for (const [k, t] of Object.entries(remote.deleted ?? {})) deleted[k] = Math.max(deleted[k] ?? 0, t);
  let changed = 0;
  const mergeList = (a = [], b = [], keyOf, prefix) => {
    const map = new Map(a.map((x) => [keyOf(x), x]));
    for (const x of b) {
      const k = keyOf(x), cur = map.get(k);
      if (!cur || atOf(x) > atOf(cur)) {
        // QR同期では食事写真を送らないので、こちらにある写真は残す
        map.set(k, cur?.photo && !('photo' in x) ? { ...x, photo: cur.photo } : x);
        if (!(deleted[prefix + k] >= atOf(x))) changed++;
      }
    }
    return [...map.values()].filter((x) => {
      const gone = deleted[prefix + keyOf(x)] >= atOf(x);
      if (gone && a.some((y) => keyOf(y) === keyOf(x))) changed++;
      return !gone;
    });
  };
  const newer = (a, b) => {
    if (b && (!a || atOf(b) > atOf(a))) { changed++; return b; }
    return a;
  };
  const mergeMap = (a = {}, b = {}) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = newer(out[k], v);
    return out;
  };
  return {
    changed: () => changed,
    state: {
      ...local,
      weights: mergeList(local.weights, remote.weights, (x) => x.date, 'w:'),
      meals: mergeList(local.meals, remote.meals, (x) => x.id, 'm:'),
      exercises: mergeList(local.exercises, remote.exercises, (x) => x.id, 'x:'),
      customExercises: mergeList(local.customExercises, remote.customExercises, (x) => x.name, 'ce:'),
      products: mergeList(local.products, remote.products, (x) => x.code, 'pr:'),
      body: mergeList(local.body, remote.body, (x) => x.id, 'b:'),
      favorites: mergeList(local.favorites, remote.favorites, (x) => x.name, 'f:'),
      habits: mergeMap(local.habits, remote.habits),
      reports: mergeMap(local.reports, remote.reports),
      goal: newer(local.goal, remote.goal),
      profile: newer(local.profile, remote.profile),
      advice: newer(local.advice, remote.advice),
      badgesSeen: [...new Set([...(local.badgesSeen ?? []), ...(remote.badgesSeen ?? [])])],
      deleted,
    },
  };
}
function syncPayload() {
  const { ai, syncInfo, ...data } = state; // APIキーと端末の情報は送らない
  return { type: 'diet-app-sync', version: 1, exportedAt: new Date().toISOString(), data };
}
const fmtTime = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function renderSyncInfo() {
  const i = state.syncInfo ?? {};
  $('#sync-info').textContent = [i.sent && `最後に送った: ${fmtTime(i.sent)}`, i.received && `最後に取り込んだ: ${fmtTime(i.received)}`].filter(Boolean).join(' ／ ') || 'まだ同期していません';
}
async function sendSync() {
  const d = new Date();
  const name = `diet-sync-${ymd(d)}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const file = new File([JSON.stringify(syncPayload())], name, { type: 'application/json' });
  const mobile = matchMedia('(pointer: coarse)').matches;
  try {
    if (mobile && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'ダイエット管理 同期ファイル' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    state.syncInfo = { ...state.syncInfo, sent: Date.now() }; save(); renderSyncInfo();
    toast(mobile ? '同期ファイルを送りました' : '同期ファイルを保存しました。もう一方の端末に送ってください');
  } catch (e) {
    if (e.name !== 'AbortError') { console.error(e); toast('送れませんでした'); }
  }
}
async function receiveSync(file) {
  let payload;
  try { payload = JSON.parse(await file.text()); } catch { toast('ファイルの形式が正しくありません'); return; }
  // 同期ファイル、またはバックアップファイルを受け付ける
  const remote = payload?.type === 'diet-app-sync' ? payload.data : payload;
  if (!remote || !Array.isArray(remote.weights)) { toast('ダイエット管理の同期ファイルではありません'); return; }
  applyRemote(remote);
}
// 受け取った記録をこの端末の記録とまとめる（ファイル・QR共通）
function applyRemote(remote) {
  const m = mergeState(state, remote);
  state = { ...m.state, ai: state.ai, syncInfo: { ...state.syncInfo, received: Date.now() } };
  save(); refreshAll();
  const n = m.changed();
  toast(n ? `取り込みました（${n}件を追加・更新）` : '取り込みました（新しい記録はありませんでした）');
  return n;
}

// ===== QRコードで同期（変わった分だけを、数枚のQRコードに分けて送る） =====
const QR_PREFIX = 'DSY1';
const QR_CHUNK = 380; // 1枚あたりの文字数（カメラで読み取りやすい粗さに抑える）

// since以降に追加・変更・削除された分（since=0 はすべて）。食事写真は大きいので送らない
function buildDelta(since) {
  const recent = (x) => since === 0 || atOf(x) >= since;
  const pick = (arr = []) => arr.filter(recent);
  const pickMap = (obj = {}) => Object.fromEntries(Object.entries(obj).filter(([, v]) => recent(v)));
  const data = {
    weights: pick(state.weights),
    meals: pick(state.meals).map(({ photo, ...m }) => m),
    exercises: pick(state.exercises),
    customExercises: pick(state.customExercises),
    products: pick(state.products),
    favorites: pick(state.favorites),
    body: pick(state.body),
    habits: pickMap(state.habits),
    reports: pickMap(state.reports),
    deleted: Object.fromEntries(Object.entries(state.deleted ?? {}).filter(([, t]) => since === 0 || t >= since)),
    badgesSeen: state.badgesSeen,
  };
  for (const k of ['goal', 'profile', 'advice']) if (state[k] && recent(state[k])) data[k] = state[k];
  const count = data.weights.length + data.meals.length + data.exercises.length + data.favorites.length + data.body.length
    + Object.keys(data.habits).length + Object.keys(data.reports).length + Object.keys(data.deleted).length
    + ['goal', 'profile', 'advice'].filter((k) => data[k]).length;
  return { data, count };
}

const bytesToB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const streamBytes = async (bytes, transform) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());

async function packFrames(payload) {
  let bytes = new TextEncoder().encode(JSON.stringify(payload)), z = 0;
  if ('CompressionStream' in window) { bytes = await streamBytes(bytes, new CompressionStream('deflate-raw')); z = 1; }
  const b64 = bytesToB64(bytes);
  const id = Math.random().toString(36).slice(2, 6);
  const n = Math.max(1, Math.ceil(b64.length / QR_CHUNK));
  return [...Array(n)].map((_, i) => `${QR_PREFIX}|${id}|${z}|${i + 1}|${n}|${b64.slice(i * QR_CHUNK, (i + 1) * QR_CHUNK)}`);
}
async function unpackFrames(z, parts) {
  let bytes = b64ToBytes(parts.join(''));
  if (z === '1') bytes = await streamBytes(bytes, new DecompressionStream('deflate-raw'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// --- 送る側 ---
let qrTimer = null, qrSendTime = 0;
function drawQR(canvas, text, qrcode) {
  const qr = qrcode(0, 'L'); // 画面表示は汚れないので誤り訂正は最小にして粗くする
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, px = Math.max(2, Math.floor(canvas.width / (n + quiet * 2)));
  const size = (n + quiet * 2) * px;
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
}
function qrSinceOf(v) {
  if (v === 'last') return state.syncInfo?.qrSent ?? 0;
  if (v === 'all') return 0;
  return Date.now() - Number(v) * 86400000;
}
async function showQRSend() {
  stopQRSend();
  const sel = $('#qr-range');
  const hasLast = !!state.syncInfo?.qrSent;
  sel.querySelector('[value="last"]').hidden = !hasLast;
  if (!hasLast && sel.value === 'last') sel.value = '7';
  const since = qrSinceOf(sel.value);
  const { data, count } = buildDelta(since);
  qrSendTime = Date.now();
  const info = $('#qr-send-info'), canvas = $('#qr-canvas');
  if (!count) {
    canvas.hidden = true;
    info.textContent = 'この期間に送る変更はありません。期間を広げてください。';
    $('#qr-frame').textContent = '';
    return;
  }
  const { default: qrcode } = await import('./vendor/qrcode.mjs');
  const frames = await packFrames({ type: 'diet-app-sync', version: 1, delta: true, since, data });
  canvas.hidden = false;
  info.textContent = `${count}件の変更 ・ QRコード ${frames.length}枚${frames.length > 1 ? '（自動で切り替わります）' : ''}`;
  let i = 0;
  const show = () => {
    canvas.width = Math.min(360, Math.floor(window.innerWidth * 0.8));
    drawQR(canvas, frames[i], qrcode);
    $('#qr-frame').textContent = frames.length > 1 ? `${i + 1} / ${frames.length}` : '';
    i = (i + 1) % frames.length;
  };
  show();
  if (frames.length > 1) qrTimer = setInterval(show, 650);
}
function stopQRSend() { clearInterval(qrTimer); qrTimer = null; }

// --- 受け取る側 ---
let scanStream = null, scanLoop = null, scanSession = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}
async function startQRScan() {
  const st = $('#qr-scan-status');
  scanSession = null;
  $('#qr-progress').style.width = '0';
  st.textContent = 'カメラを起動しています…';
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e) {
    console.error(e);
    st.textContent = e.name === 'NotAllowedError' ? 'カメラの使用が許可されていません。ブラウザの設定でカメラを許可してください。' : 'カメラを起動できませんでした。';
    return;
  }
  const video = $('#qr-video');
  video.srcObject = scanStream;
  await video.play().catch(() => {});
  let detector = null;
  try {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] });
  } catch { /* 使えなければ jsQR */ }
  if (!detector) await loadScript('vendor/jsQR.js');
  st.textContent = '送る側の画面のQRコードにカメラを向けてください';
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  let busy = false;
  scanLoop = setInterval(async () => {
    if (busy || !video.videoWidth) return;
    busy = true;
    try {
      if (detector) {
        for (const c of await detector.detect(video)) await onQRText(c.rawValue);
      } else {
        const s = Math.min(1, 720 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * s); canvas.height = Math.round(video.videoHeight * s);
        g.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = g.getImageData(0, 0, canvas.width, canvas.height);
        const res = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (res) await onQRText(res.data);
      }
    } catch (e) { console.error(e); }
    busy = false;
  }, 150);
}
async function onQRText(text) {
  const [pre, id, z, iStr, nStr, chunk] = String(text).split('|');
  if (pre !== QR_PREFIX || chunk == null) { $('#qr-scan-status').textContent = 'ダイエット管理のQRコードではありません'; return; }
  const i = Number(iStr), n = Number(nStr);
  if (!scanSession || scanSession.id !== id) scanSession = { id, z, n, parts: new Array(n) };
  scanSession.parts[i - 1] = chunk;
  const got = scanSession.parts.filter((p) => p != null).length;
  $('#qr-progress').style.width = `${(got / n) * 100}%`;
  $('#qr-scan-status').textContent = got < n ? `読み取り中… ${got} / ${n}（そのままカメラを向けてください）` : '取り込み中…';
  if (got < n) return;
  const { z: zz, parts } = scanSession;
  stopQRScan();
  try {
    const payload = await unpackFrames(zz, parts);
    if (payload?.type !== 'diet-app-sync' || !payload.data) throw new Error('bad payload');
    const added = applyRemote(payload.data);
    $('#qr-scan-status').textContent = added ? `取り込みました（${added}件を追加・更新）` : '取り込みました（新しい記録はありませんでした）';
    $('#qr-progress').style.width = '100%';
  } catch (e) {
    console.error(e);
    $('#qr-scan-status').textContent = '読み取ったデータを取り込めませんでした。もう一度お試しください。';
  }
}
function stopQRScan() {
  clearInterval(scanLoop); scanLoop = null;
  scanStream?.getTracks().forEach((t) => t.stop()); scanStream = null;
  const v = $('#qr-video'); if (v) v.srcObject = null;
}
function openQR(mode) {
  $('#qr-modal').hidden = false;
  $('#qr-send').hidden = mode !== 'send';
  $('#qr-scan').hidden = mode !== 'scan';
  document.body.style.overflow = 'hidden';
  if (mode === 'send') showQRSend(); else startQRScan();
}
function closeQR() {
  stopQRSend(); stopQRScan();
  $('#qr-modal').hidden = true;
  document.body.style.overflow = '';
}

// ===== 画面: 設定 =====
// 表示だけを更新する（入力欄の中身は書き換えないので、入力中に消えない）
function renderSettings() {
  renderSyncInfo();
  updatePace();
  const b = bmr(), t = tdee(), tk = targetKcal();
  $('#profile-calc').textContent = b ? `基礎代謝 約${Math.round(b)}kcal ・ 消費 約${Math.round(t)}kcal ・ 推奨摂取 ${tk}kcal/日` : '身長・年齢と体重を入れると推奨摂取カロリーを計算します';
}
// 保存済みの値を入力欄に入れる。画面を開いたとき・データ取り込み後は全部、
// 保存ボタンの後はその欄だけ（ほかの欄の未保存の入力を消さないため）
function fillSettingsForms(parts = ['goal', 'profile', 'ai']) {
  const set = (sel, v) => { const el = $(sel); if (el !== document.activeElement) el.value = v; };
  if (parts.includes('goal')) {
    const g = state.goal, lw = latestWeight();
    set('#g-start', g?.startKg ?? lw?.kg ?? '');
    set('#g-start-date', g?.startDate ?? today());
    set('#g-target', g?.targetKg ?? '');
    set('#g-date', g?.targetDate ?? addDays(today(), 90));
  }
  if (parts.includes('profile')) {
    const p = state.profile;
    set('#p-height', p.heightCm ?? '');
    set('#p-age', p.age ?? '');
    set('#p-sex', p.sex);
    set('#p-activity', String(p.activity));
  }
  if (parts.includes('ai')) {
    set('#ai-provider', state.ai.provider);
    set('#ai-key', state.ai.apiKey);
    set('#ai-model', state.ai.model);
    set('#gm-key', state.ai.geminiKey);
    if (!$('#gm-model').options.length) fillGeminiModels([]);
    showProvider();
  }
  renderSettings();
}
function updatePace() {
  const cur = latestWeight()?.kg ?? numOf('#g-start');
  const tgt = numOf('#g-target'), date = $('#g-date').value;
  if (!cur || !tgt || !date) { $('#goal-pace').textContent = ''; return; }
  const days = daysBetween(today(), date);
  if (days <= 0) { $('#goal-pace').textContent = '目標日は今日より後にしてください'; return; }
  const perWeek = ((cur - tgt) / days) * 7;
  const pctBody = Math.abs(perWeek) / cur * 100;
  $('#goal-pace').innerHTML = `必要ペース: 週 ${Math.abs(perWeek).toFixed(2)}kg ${perWeek >= 0 ? '減' : '増'}` +
    (pctBody > 1 ? ' <span class="up">（体重の1%/週を超えるため無理のない計画がおすすめです）</span>' : '');
}

// ===== ナビゲーション =====
const titles = { home: 'ホーム', weight: '体重', meal: '食事・運動', report: '週間レポート', settings: '目標・設定' };
let currentView = 'home';
function go(view) {
  currentView = view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  $('#page-title').textContent = titles[view];
  render();
  if (view === 'settings') fillSettingsForms();
  window.scrollTo(0, 0);
}
function render() {
  ({ home: renderHome, weight: renderWeight, meal: renderMeal, report: renderReport, settings: renderSettings })[currentView]();
  checkNewBadges();
}
// データが外から入れ替わったとき（取り込み・削除）は設定欄も保存済みの値にそろえる
function refreshAll() {
  render();
  if (currentView === 'settings') fillSettingsForms();
}
// 画面サイズの変化ではグラフだけ描き直す（スマホのキーボード開閉で入力欄を消さない）
function redrawCharts() {
  if (currentView === 'home') drawChart($('#home-chart'), 14, { dots: true });
  if (currentView === 'weight') { drawChart($('#weight-chart'), range); renderBalance(); }
  if (currentView === 'report') drawWeekChart($('#wk-chart'), weekStats(weekStart));
}

// ===== イベント =====
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => go(b.dataset.goto)));

$('#w-date').value = today();
$('#weight-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const date = $('#w-date').value;
  const kg = readNum('#w-kg', '体重', 20, 300, { required: true }); if (kg === undefined) return;
  const fat = readNum('#w-fat', '体脂肪', 1, 70); if (fat === undefined) return;
  state.weights = state.weights.filter((w) => w.date !== date);
  state.weights.push({ date, kg, fat, at: Date.now() });
  if (!state.goal) toast('記録しました。目標も設定してみましょう');
  else toast(`${md(date)} ${kg.toFixed(1)}kg を記録しました`);
  save(); $('#w-kg').value = ''; $('#w-fat').value = ''; render();
});
$('#range-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  range = Number(b.dataset.range);
  document.querySelectorAll('#range-seg button').forEach((x) => x.classList.toggle('on', x === b));
  renderWeight();
});
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t.dataset.delWeight && confirm(`${md(t.dataset.delWeight)} の記録を削除しますか？`)) {
    state.weights = state.weights.filter((w) => w.date !== t.dataset.delWeight); tomb('w:' + t.dataset.delWeight); save(); render();
  }
  if (t.dataset.delMeal && confirm('この食事記録を削除しますか？')) {
    state.meals = state.meals.filter((m) => m.id !== t.dataset.delMeal); tomb('m:' + t.dataset.delMeal); save(); render();
  }
  if (t.dataset.delEx && confirm('この運動記録を削除しますか？')) {
    state.exercises = state.exercises.filter((x) => x.id !== t.dataset.delEx); tomb('x:' + t.dataset.delEx); save(); render();
  }
  if (t.dataset.favMeal) toggleFav(state.meals.find((m) => m.id === t.dataset.favMeal));
  const chip = t.closest('[data-fav-id]');
  if (chip) {
    const f = state.favorites.find((x) => x.id === chip.dataset.favId);
    if (favEditing) {
      state.favorites = state.favorites.filter((x) => x !== f); tomb('f:' + f.name); save();
      if (!state.favorites.length) favEditing = false;
      renderMeal();
    } else {
      const type = $('#m-type').value;
      state.meals.push({ id: crypto.randomUUID(), date: mealDay, type, name: f.name, kcal: f.kcal, p: f.p, f: f.f, c: f.c, photo: null, at: Date.now() });
      save(); renderMeal(); toast(`${type}に「${f.name}」を追加しました`);
    }
  }
});
$('#fav-edit').addEventListener('click', () => { favEditing = !favEditing; renderFavs(); });

// 運動
function renderExTypes() {
  const cur = $('#ex-type').value;
  $('#ex-type').innerHTML = allExercises().map((e) => `<option value="${esc(e.name)}">${e.icon} ${esc(e.name)}</option>`).join('')
    + `<option value="${CUSTOM_EX}">✏️ リストにない運動（AIで計算）</option>`;
  if (cur && [...$('#ex-type').options].some((o) => o.value === cur)) $('#ex-type').value = cur;
}
// 選んだ運動（リストにない運動なら入力された名前）
const exChoice = () => {
  if ($('#ex-type').value !== CUSTOM_EX) return { name: $('#ex-type').value, known: true };
  const name = $('#ex-custom').value.trim();
  const hit = name ? findExercise(name) : null;
  return hit ? { name: hit.name, known: true } : { name, known: false };
};
// カロリーを手入力したら「1分あたり」で覚え、時間を変えると掛け算し直す
let exPerMin = null;
const updateExPlaceholder = () => {
  const custom = $('#ex-type').value === CUSTOM_EX;
  $('#ex-custom').hidden = !custom;
  const min = numOf('#ex-min'), c = exChoice();
  if (exPerMin != null && min) { if ($('#ex-kcal') !== document.activeElement) $('#ex-kcal').value = Math.round(exPerMin * min); return; }
  $('#ex-kcal').placeholder = !min ? 'kcal（自動）' : c.known ? `約${exKcal(c.name, min)}kcal` : 'AIで計算';
};
$('#ex-type').addEventListener('change', () => { exPerMin = null; $('#ex-kcal').value = ''; updateExPlaceholder(); if ($('#ex-type').value === CUSTOM_EX) $('#ex-custom').focus(); });
$('#ex-custom').addEventListener('input', updateExPlaceholder);
$('#ex-min').addEventListener('input', updateExPlaceholder);
$('#ex-kcal').addEventListener('input', () => {
  const v = toNum($('#ex-kcal').value, true), min = numOf('#ex-min');
  exPerMin = v != null && min ? v / min : null;
});
const EX_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: '運動名（日本語・短く）' },
    mets: { type: 'number', description: 'この運動の一般的な強度（METs）' },
    note: { type: 'string', description: '想定した強度の説明（30字以内）' },
  },
  required: ['name', 'mets', 'note'],
  additionalProperties: false,
};
async function exMetsByAI(name) {
  const out = await aiJSON({
    schema: EX_SCHEMA,
    system: 'あなたは運動指導の専門家です。国立健康・栄養研究所「改訂版 身体活動のメッツ表」やCompendium of Physical Activitiesを基準に、運動の一般的な強度（METs）を答えます。',
    text: `次の運動の一般的な強度（METs）を答えてください: ${name}`,
  });
  if (!(out.mets > 0 && out.mets < 25)) throw new Error('強度を推定できませんでした');
  return out;
}
$('#ex-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const c = exChoice(), st = $('#ex-status');
  if (!c.name) { toast('運動の名前を入力してください'); $('#ex-custom').focus(); return; }
  const minutes = readNum('#ex-min', '運動時間（分）', 1, 1440, { required: true }); if (minutes === undefined) return;
  const kcalIn = readNum('#ex-kcal', '消費カロリー', 0, 10000); if (kcalIn === undefined) return;
  let kcal = kcalIn, learned = null;
  if (kcal == null && c.known) kcal = exKcal(c.name, minutes);
  const kg = latestWeight()?.kg ?? 60;
  if (!c.known) {
    if (kcal != null) {
      // 自分で入れたカロリーから強度を逆算して覚える
      learned = { name: c.name, mets: Math.round((kcal / (kg * (minutes / 60) * 1.05)) * 10) / 10 };
    } else {
      if (!aiReady()) { st.textContent = 'リストにない運動は、AIのAPIキーを設定するか、kcalを入力してください'; return; }
      const btn = $('#ex-form button[type=submit]'); btn.disabled = true;
      st.textContent = `「${c.name}」の消費カロリーをAIで計算中…`;
      try {
        const ai = await exMetsByAI(c.name);
        learned = { name: c.name, mets: ai.mets, note: ai.note };
        kcal = Math.round(ai.mets * kg * (minutes / 60) * 1.05);
      } catch (err) { console.error(err); st.textContent = apiErrorText(err); return; }
      finally { btn.disabled = false; }
    }
  }
  if (learned) {
    // 次からはリストに出るようにする
    state.customExercises = [...(state.customExercises ?? []).filter((x) => normFood(x.name) !== normFood(learned.name)), { ...learned, at: Date.now() }];
  }
  state.exercises.push({ id: crypto.randomUUID(), date: mealDay, name: c.name, minutes, kcal, at: Date.now() });
  save();
  st.textContent = learned ? `「${c.name}」は強度 ${learned.mets} METs${learned.note ? `（${learned.note}）` : ''}で計算しました。次からはリストから選べます。` : '';
  $('#ex-min').value = ''; $('#ex-kcal').value = ''; $('#ex-custom').value = ''; exPerMin = null;
  renderExTypes();
  if (learned) $('#ex-type').value = learned.name;
  updateExPlaceholder(); renderMeal();
  toast(`${c.name} ${minutes}分（${kcal}kcal）を記録しました`);
});
renderExTypes();

// アドバイス・レポート
$('#advice-btn').addEventListener('click', askAdvice);
$('#wk-ai-btn').addEventListener('click', askReport);
$('#wk-prev').addEventListener('click', () => { weekStart = addDays(weekStart, -7); renderReport(); });
$('#wk-next').addEventListener('click', () => { if (weekStart < mondayOf(today())) { weekStart = addDays(weekStart, 7); renderReport(); } });

$('#photo-input').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const full = await resizeImage(f, 1280, 0.85);
  const thumb = await resizeImage(f, 160, 0.7);
  photoData = { base64: full.split(',')[1], thumb };
  $('#photo-preview').src = full; $('#photo-preview').hidden = false; $('#photo-hint').hidden = true;
  $('#analyze-btn').disabled = false; $('#analyze-result').hidden = true; $('#analyze-status').textContent = '';
});
$('#analyze-btn').addEventListener('click', analyzePhoto);
$('#result-items').addEventListener('input', (e) => {
  const { i, k } = e.target.dataset; if (i == null) return;
  const it = analyzed[i];
  if (k === 'name') { it.name = e.target.value; updateUsualHint(i); return; }
  // kcalを直接入力したら、量の倍率として扱いPFCも比例させる
  const v = toNum(e.target.value, true) ?? 0;
  if (it.base.kcal > 0) it.ratio = v / it.base.kcal; else { it.base.kcal = v; it.ratio = 1; }
  updateItemMeta(i);
});
$('#result-items').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const i = Number(b.dataset.i);
  if (b.dataset.ratio) { analyzed[i].ratio = Number(b.dataset.ratio); renderResult(); }
  if (b.dataset.useUsual != null) {
    const d = dishOf(analyzed[i].name); if (!d) return;
    analyzed[i].base = { kcal: d.kcal, p: d.p, f: d.f, c: d.c };
    analyzed[i].ratio = 1;
    analyzed[i].amount = 'いつもの量';
    renderResult(); toast('いつもの値にしました');
  }
  if (b.dataset.delItem != null) { analyzed.splice(i, 1); renderResult(); }
});
$('#add-item').addEventListener('click', () => {
  analyzed.push({ name: '', amount: '', ratio: 1, base: { kcal: 0, p: null, f: null, c: null } });
  renderResult();
  $(`#result-items [data-i="${analyzed.length - 1}"][data-k="name"]`)?.focus();
});
$('#save-result').addEventListener('click', () => {
  if (!analyzed?.length) return;
  const type = $('#result-type').value, date = mealDay;
  const items = analyzed.map(itemValues).filter((v) => v.name.trim());
  items.forEach((v, idx) => state.meals.push({
    id: crypto.randomUUID(), date, type, name: v.name.trim(), kcal: v.kcal,
    p: v.p, f: v.f, c: v.c, photo: idx === 0 ? photoData.thumb : null, at: Date.now(),
  }));
  save(); toast(`${type}に ${Math.round(sum(items, 'kcal'))}kcal を記録しました`);
  analyzed = null; photoData = null;
  $('#analyze-result').hidden = true; $('#photo-preview').hidden = true; $('#photo-hint').hidden = false;
  $('#photo-input').value = ''; $('#photo-note').value = ''; $('#analyze-btn').disabled = true; $('#analyze-status').textContent = '';
  renderMeal();
});
$('#m-type').value = guessMealType();
renderMRows();
$('#meal-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveMRows();
});
$('#m-rows').addEventListener('input', (e) => {
  const { r: ri, k } = e.target.dataset; if (ri == null) return;
  const r = mRows[Number(ri)];
  if (k === 'name') {
    r.name = e.target.value;
    applyLookup(r);
    // 前に記録した食べ物は、いつもの数量（例: 餃子6個）を初期値にする（数量を自分で変えていなければ）
    if (r.info && !r.qtyTouched && r.qty !== r.info.qty && r.info.qty > 0) {
      r.qty = r.info.qty;
      const q = $(`#m-rows [data-r="${ri}"][data-k="qty"]`); if (q) q.value = r.qty;
      if (!r.manual) r.kcal = rowKcal(r);
    }
  }
  if (k === 'qty') { r.qtyTouched = true; const q = toNum(e.target.value); r.qty = q > 0 ? q : 1; if (!r.manual) r.kcal = rowKcal(r); }
  if (k === 'kcal') {
    // 手入力したカロリーは「今の数量の分」とみなし、1単位あたりの値にして覚える。以後は数量を変えると自動で掛け算する
    const v = toNum(e.target.value, true);
    if (v == null) { r.manual = false; applyLookup(r); }
    else {
      const prev = r.info, unitKcal = v / (r.qty || 1), k2 = prev?.unitKcal > 0 ? unitKcal / prev.unitKcal : null;
      const sc = (x) => (x != null && k2 != null ? x * k2 : null);
      const unit = prev?.unit || '1人前';
      r.info = { unit, unitKcal, unitP: sc(prev?.unitP), unitF: sc(prev?.unitF), unitC: sc(prev?.unitC), qty: r.qty, src: 'manual', partial: false,
        label: `✏️手入力（${unit}あたり ${Math.round(unitKcal)}kcal。数量を変えると自動で計算します）` };
      r.manual = false; r.kcal = v;
    }
  }
  updateMRow(Number(ri));
});
$('#m-rows').addEventListener('click', (e) => {
  const b = e.target.closest('[data-del-row]'); if (!b) return;
  mRows.splice(Number(b.dataset.delRow), 1);
  if (!mRows.length) mRows.push(blankRow());
  renderMRows();
});
$('#m-add-row').addEventListener('click', () => addMRow());
$('#m-ai').addEventListener('click', aiCalcRows);
$('#freq-list').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-dish]'); if (!chip) return;
  const d = dishOf(chip.dataset.dish); if (!d) return;
  const type = $('#m-type').value;
  state.meals.push({ id: crypto.randomUUID(), date: mealDay, type, name: d.name, qty: d.qty, unit: d.unit, kcal: d.kcal, p: d.p, f: d.f, c: d.c, photo: null, at: Date.now() });
  save(); renderMeal(); toast(`${type}に「${d.name}」を追加しました`);
});
$('#meal-list').addEventListener('click', (e) => {
  const el = e.target.closest('[data-edit-meal]'); if (!el) return;
  const m = state.meals.find((x) => x.id === el.dataset.editMeal); if (!m) return;
  const v = prompt(`「${m.name}」のカロリーを入力してください（いま ${Math.round(m.kcal)}kcal）\n例: 半分なら ${Math.round(m.kcal / 2)}`, Math.round(m.kcal));
  if (v == null || v.trim() === '' || isNaN(Number(v))) return;
  const r = m.kcal > 0 ? Number(v) / m.kcal : 1;
  m.kcal = Number(v);
  if (m.p != null) { m.p *= r; m.f *= r; m.c *= r; }
  m.at = Date.now();
  save(); render(); toast('修正しました');
});
$('#day-prev').addEventListener('click', () => { mealDay = addDays(mealDay, -1); renderMeal(); });
$('#day-next').addEventListener('click', () => { if (mealDay < today()) { mealDay = addDays(mealDay, 1); renderMeal(); } });

['#g-start', '#g-target', '#g-date'].forEach((s) => $(s).addEventListener('input', updatePace));
$('#goal-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const startKg = readNum('#g-start', '開始体重', 20, 300, { required: true }); if (startKg === undefined) return;
  const targetKg = readNum('#g-target', '目標体重', 20, 300, { required: true }); if (targetKg === undefined) return;
  if (!$('#g-start-date').value || !$('#g-date').value) { toast('開始日と目標日を入力してください'); return; }
  if ($('#g-date').value <= $('#g-start-date').value) { toast('目標日は開始日より後にしてください'); $('#g-date').focus(); return; }
  state.goal = { startKg, startDate: $('#g-start-date').value, targetKg, targetDate: $('#g-date').value, at: Date.now() };
  const added = syncGoalWeight();
  save(); toast(added ? '目標を保存し、開始体重を体重の記録にも追加しました' : '目標を保存しました'); fillSettingsForms(['goal']);
});
$('#profile-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const heightCm = readNum('#p-height', '身長', 100, 250); if (heightCm === undefined) return;
  const age = readNum('#p-age', '年齢', 10, 120); if (age === undefined) return;
  state.profile = { heightCm, age, sex: $('#p-sex').value, activity: Number($('#p-activity').value), at: Date.now() };
  save(); toast('プロフィールを保存しました'); fillSettingsForms(['profile']);
});
function showProvider() {
  const g = $('#ai-provider').value === 'gemini';
  $('#ai-gemini').hidden = !g;
  $('#ai-claude').hidden = g;
}
$('#ai-provider').addEventListener('change', showProvider);
async function refreshGeminiModels() {
  const st = $('#ai-status');
  const key = $('#gm-key').value.trim();
  if (!key) { st.textContent = 'Gemini APIキーを入力してください'; return false; }
  const prevKey = state.ai.geminiKey;
  state.ai.geminiKey = key;
  st.textContent = 'キーを確認中…';
  try {
    const models = await loadGeminiModels();
    fillGeminiModels(models);
    st.textContent = `キーを確認できました（使えるモデル ${models.length}件）`;
    return true;
  } catch (e) {
    console.error(e);
    state.ai.geminiKey = prevKey;
    st.textContent = apiErrorText(e);
    return false;
  }
}
$('#gm-refresh').addEventListener('click', refreshGeminiModels);
$('#ai-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const st = $('#ai-status');
  const provider = $('#ai-provider').value;
  const gKey = $('#gm-key').value.trim(), cKey = $('#ai-key').value.trim();
  if (provider === 'claude' && cKey && !isClaudeKey(cKey)) { st.textContent = 'これはAnthropicのキーではありません（Anthropicのキーは sk-ant- で始まります）。Google AI Studioのキーなら「使うAI」をGoogle Geminiにしてください'; return; }
  if (provider === 'gemini' && isClaudeKey(gKey)) { st.textContent = 'これはAnthropic（Claude）のキーです。「使うAI」をAnthropic Claudeにしてください'; return; }
  const keyChanged = gKey !== state.ai.geminiKey;
  state.ai = { provider, apiKey: cKey, model: $('#ai-model').value, geminiKey: gKey, geminiModel: $('#gm-model').value || state.ai.geminiModel };
  save(); toast('AI設定を保存しました');
  st.textContent = '';
  // Geminiキーを入れたら、確認を兼ねて使えるモデル一覧を取得
  if (provider === 'gemini' && gKey && (keyChanged || $('#gm-model').options.length <= GEMINI_PREFERRED.length)) {
    // 一覧に前のモデルが無ければ先頭（おすすめ順）が選ばれる
    await refreshGeminiModels();
    state.ai.geminiModel = $('#gm-model').value;
    save();
  }
});
$('#export-btn').addEventListener('click', () => {
  const { ai, syncInfo, ...data } = state; // APIキーと端末の情報は書き出さない
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `diet-backup-${today()}.json`; a.click();
  URL.revokeObjectURL(a.href);
});
$('#import-input').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.weights)) throw new Error();
    if (!confirm('現在のデータをバックアップの内容で置き換えますか？')) return;
    state = { ...defaultState(), ...data, ai: state.ai }; save(); toast('読み込みました'); refreshAll();
  } catch { toast('ファイルの形式が正しくありません'); }
  e.target.value = '';
});
$('#reset-btn').addEventListener('click', () => {
  if (confirm('すべての記録と設定を削除します。元に戻せません。よろしいですか？')) {
    localStorage.removeItem(KEY); state = defaultState(); idb('readwrite', (s) => s.clear()); refreshAll(); toast('削除しました');
  }
});
// 習慣
document.querySelectorAll('[data-water]').forEach((b) => b.addEventListener('click', () => {
  setHabit(today(), 'water', Math.max(0, (habit(today()).water ?? 0) + Number(b.dataset.water)));
  renderHabits(); checkNewBadges();
}));
$('#h-sleep').addEventListener('change', () => {
  const v = readNum('#h-sleep', '睡眠時間', 0, 24); if (v === undefined) return;
  setHabit(today(), 'sleep', v); renderHabits(); renderAdvice();
});
$('#h-steps').addEventListener('change', () => {
  const v = readNum('#h-steps', '歩数', 0, 200000); if (v === undefined) return;
  setHabit(today(), 'steps', v == null ? null : Math.round(v)); renderHabits(); checkNewBadges();
});

// 体型
$('#b-date').value = today();
$('#b-photo').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  bodyPhoto = await resizeImage(f, 900, 0.8);
  $('#b-photo-label').classList.add('has');
  $('#b-photo-label').firstChild.textContent = '✅ 写真を選択済み（タップで変更）';
});
$('#body-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const vals = {};
  for (const [k, label] of [['waist', 'ウエスト'], ['hip', 'ヒップ'], ['thigh', '太もも'], ['arm', '二の腕']]) {
    const v = readNum(`#b-${k}`, label, 5, 250); if (v === undefined) return;
    vals[k] = v;
  }
  if (!bodyPhoto && Object.values(vals).every((v) => v == null)) { toast('サイズか写真を入力してください'); return; }
  const id = crypto.randomUUID();
  let photoId = null;
  if (bodyPhoto) { photoId = id; await photoPut(id, bodyPhoto); }
  state.body.push({ id, date: $('#b-date').value, ...vals, photoId, at: Date.now() });
  save(); toast('体型を記録しました');
  bodyPhoto = null; $('#b-photo').value = '';
  $('#b-photo-label').classList.remove('has');
  $('#b-photo-label').firstChild.textContent = '📷 体型写真を追加（任意）';
  ['#b-waist', '#b-hip', '#b-thigh', '#b-arm'].forEach((s) => ($(s).value = ''));
  $('#cmp-b').value = id; renderBody(); checkNewBadges();
});
$('#cmp-a').addEventListener('change', renderCompare);
$('#cmp-b').addEventListener('change', renderCompare);
$('#compare').addEventListener('click', async (e) => {
  const id = e.target.dataset.delBody;
  if (!id || !confirm('この体型記録（写真を含む）を削除しますか？')) return;
  const b = state.body.find((x) => x.id === id);
  if (b?.photoId) await photoDel(b.photoId);
  state.body = state.body.filter((x) => x.id !== id); tomb('b:' + id); save(); renderBody();
});

// 同期
$('#sync-send').addEventListener('click', sendSync);
$('#sync-input').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  await receiveSync(f);
  e.target.value = '';
});

// QR同期
$('#qr-send-btn').addEventListener('click', () => openQR('send'));
$('#qr-scan-btn').addEventListener('click', () => openQR('scan'));
$('#qr-close').addEventListener('click', closeQR);
$('#qr-range').addEventListener('change', showQRSend);
$('#qr-done').addEventListener('click', () => {
  // 次回「前回送ってから」を選ぶと、このQRを表示した時点以降の変更だけを送る
  state.syncInfo = { ...state.syncInfo, qrSent: qrSendTime, sent: Date.now() };
  save(); renderSyncInfo(); closeQR(); toast('送信済みにしました');
});

// 数字欄は確定時に半角へ整える（全角で入力しても見た目もそろう）
document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.matches?.('[data-num]') || !el.value.trim()) return;
  const n = toNum(el.value, el.hasAttribute('data-int'));
  if (n != null) el.value = String(n);
}, true);
// 決定・Enterキーでは送信せず次の欄へ進む（最後の欄でだけ送信）。日本語変換の確定は除く
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || ['submit', 'button', 'file', 'checkbox', 'radio'].includes(el.type)) return;
  const form = el.form;
  if (!form) { e.preventDefault(); el.blur(); return; } // フォーム外（水分・睡眠・歩数など）は確定だけ
  const fields = [...form.querySelectorAll('input, select, textarea')]
    .filter((f) => !f.disabled && f.type !== 'hidden' && f.type !== 'file' && f.offsetParent !== null);
  const i = fields.indexOf(el);
  if (i >= 0 && i < fields.length - 1) { e.preventDefault(); fields[i + 1].focus(); }
  // 食事の手入力は行を増やしながら入れるので、最後の欄でも送信せずキーボードを閉じるだけ
  else if (form.dataset.enter === 'next') { e.preventDefault(); el.blur(); }
});

// 次の食事の提案
$('#sg-btn').addEventListener('click', askSuggest);
$('#sg-list').addEventListener('click', (e) => { const b = e.target.closest('[data-sg-save]'); if (b) saveSuggest(Number(b.dataset.sgSave)); });
$('#sg-type').value = guessMealType();
// バーコード
$('#bc-scan-btn').addEventListener('click', openBarcode);
$('#bc-close').addEventListener('click', closeBarcode);
$('#bc-manual-btn').addEventListener('click', () => {
  const code = String(toNum($('#bc-manual').value, true) ?? '').replace(/\D/g, '');
  const raw = $('#bc-manual').value.normalize('NFKC').replace(/\D/g, '');
  const c = raw || code;
  if (!validBarcode(c)) { $('#bc-scan-status').textContent = 'バーコードの数字が正しくないようです（8桁・12桁・13桁）。もう一度確認してください'; return; }
  closeBarcode(); handleBarcode(c);
});
$('#bc-label').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await readLabel(f); });
$('#bc-label-only').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { bcPending = null; await readLabel(f); } });
renderBcCount();

let resizeTimer;
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  // キーボードの開閉は高さだけが変わるので無視し、幅が変わったときだけグラフを描き直す
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  clearTimeout(resizeTimer); resizeTimer = setTimeout(redrawCharts, 150);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
// ===== 歩数計（アプリを開いている間、加速度センサーで歩数を数える） =====
// ブラウザのアプリは閉じている間は動けないため、数えられるのは画面を開いている間だけ
const PEDO_KEY = 'diet-pedo-on';        // この端末だけの設定（同期しない）
const PEDO_FACTOR_KEY = 'diet-pedo-factor'; // 100歩の補正で求めた倍率（端末ごと）
const PEDO_IDLE_MS = 5 * 60 * 1000;         // 5分歩かなければ画面の点灯をやめる
const pedo = {
  on: false, smooth: 9.8, base: 9.8, prevT: null, above: false, peakV: 0, peakT: 0, last: -1e9, streak: 0, ref: 0,
  session: 0, raw: 0, frac: 0, unsaved: 0, got: false, wake: null, uiTimer: null, lastStepAt: 0, idle: false,
  factor: Number(localStorage.getItem(PEDO_FACTOR_KEY)) || 1, calib: null,
};
function renderPedo() {
  const btn = $('#pedo-btn'); if (!btn) return;
  btn.textContent = pedo.on ? '⏸ 歩数計をオフ' : '👣 歩数計をオン';
  btn.classList.toggle('on', pedo.on);
  $('#pedo-calib-box').hidden = !pedo.on;
  const c = pedo.calib;
  $('#pedo-calib').hidden = !!c;
  $('#pedo-calib-run').hidden = !c;
  if (c) $('#pedo-calib-msg').textContent = `いつも通り100歩、心の中で数えながら歩いてください（いま検出 ${pedo.raw - c.raw0}歩）`;
  else $('#pedo-calib-msg').textContent = pedo.factor !== 1 ? `補正済み（×${pedo.factor.toFixed(2)}）` : '';
  if (!pedo.on) return;
  if (pedo.idle) $('#pedo-status').textContent = '5分以上歩いていないので画面の点灯をやめました（画面が消えると数えられません）';
  else if (pedo.got) $('#pedo-status').textContent = `数えています（今回 ${pedo.session.toLocaleString()}歩）。画面を開いたままにしてください`;
  else $('#pedo-status').textContent = '数えています。画面を開いたままにしてください';
}
// n = センサーで検出した歩数。補正の倍率を掛け、端数は持ち越して足す
function addSteps(n) {
  pedo.raw += n; pedo.lastStepAt = Date.now();
  if (pedo.idle) { pedo.idle = false; keepScreenOn(); }
  pedo.frac += n * pedo.factor;
  const whole = Math.floor(pedo.frac); pedo.frac -= whole;
  if (whole > 0) {
    const d = today(), h = habit(d);
    state.habits[d] = { ...h, steps: (h.steps ?? 0) + whole, at: Date.now() };
    pedo.session += whole; pedo.unsaved += whole;
    if (pedo.calib) pedo.calib.added += whole;
    if (pedo.unsaved >= 10) { save(); pedo.unsaved = 0; }
  }
  // 画面の更新は0.5秒に1回まで
  if (!pedo.uiTimer) pedo.uiTimer = setTimeout(() => { pedo.uiTimer = null; if (currentView === 'home') renderHabits(); renderPedo(); }, 500);
}
// 揺れの「山」ごとに1歩かどうかを判定する
// ・歩行中は0.38秒未満の間隔の山は同じ1歩の2つ目の揺れ（着地と蹴り出し）とみなす
// ・最近の歩数の山より明らかに小さい山（75%未満）は数えない
// ・4歩続いて初めて歩行とみなす（置いた・振った等の単発の揺れは数えない）
function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null) return;
  pedo.got = true;
  const now = e.timeStamp || performance.now();
  const dt = pedo.prevT == null ? 1 / 60 : Math.min(0.1, Math.max(0.004, (now - pedo.prevT) / 1000)); pedo.prevT = now;
  const m = Math.hypot(a.x, a.y, a.z);
  pedo.smooth += (dt / (0.05 + dt)) * (m - pedo.smooth); // 細かい揺れをならす（センサーの頻度によらず約0.05秒）
  pedo.base += (dt / (0.6 + dt)) * (m - pedo.base);      // 重力分（ゆっくり追従）
  const v = pedo.smooth - pedo.base;
  if (!pedo.above) { if (v > 0.8) { pedo.above = true; pedo.peakV = v; pedo.peakT = now; } return; }
  if (v > pedo.peakV) { pedo.peakV = v; pedo.peakT = now; }
  if (v >= 0.3) return;
  pedo.above = false; // 山が終わった
  const gap = pedo.peakT - pedo.last;
  if (gap > 2000) { pedo.streak = 0; pedo.ref = 0; } // 2秒以上空いたら歩行の途切れ
  if (gap <= 380) return;
  if (pedo.ref && pedo.peakV < 0.75 * pedo.ref) return;
  pedo.ref = pedo.ref ? Math.max(pedo.peakV, pedo.ref * 0.9) : pedo.peakV;
  pedo.last = pedo.peakT; pedo.streak++;
  if (pedo.streak === 4) addSteps(4); else if (pedo.streak > 4) addSteps(1);
}
// 100歩の補正: 実際の100歩に対してセンサーが何歩と数えたかで倍率を決める
function calibStart() {
  pedo.calib = { raw0: pedo.raw, added: 0 };
  renderPedo();
}
function calibFinish() {
  const c = pedo.calib; if (!c) return;
  const detected = pedo.raw - c.raw0;
  pedo.calib = null;
  if (detected < 30) { toast('歩数をほとんど検出できませんでした。スマホを持って歩いてからもう一度お試しください'); renderPedo(); return; }
  pedo.factor = Math.min(3, Math.max(0.3, Math.round((100 / detected) * 100) / 100));
  localStorage.setItem(PEDO_FACTOR_KEY, String(pedo.factor));
  // 補正中に足した分を、実際の100歩に置き換える
  const d = today(), h = habit(d);
  state.habits[d] = { ...h, steps: Math.max(0, (h.steps ?? 0) - c.added + 100), at: Date.now() };
  pedo.session += 100 - c.added; pedo.frac = 0;
  save(); pedo.unsaved = 0;
  if (currentView === 'home') renderHabits();
  renderPedo();
  toast(`補正しました：100歩を${detected}歩と数えていたので、×${pedo.factor.toFixed(2)}で数えます`);
}
function calibCancel() { pedo.calib = null; renderPedo(); }
async function keepScreenOn() {
  try { if (pedo.on && 'wakeLock' in navigator && !pedo.wake) { pedo.wake = await navigator.wakeLock.request('screen'); pedo.wake.addEventListener('release', () => { pedo.wake = null; }); } } catch { /* 使えない端末もある */ }
}
async function pedoStart(fromUser) {
  if (typeof DeviceMotionEvent === 'undefined') { $('#pedo-status').textContent = 'この端末・ブラウザでは歩数計を使えません'; return; }
  if (typeof DeviceMotionEvent.requestPermission === 'function') { // iPhone は許可が必要
    if (!fromUser) return;
    try { if (await DeviceMotionEvent.requestPermission() !== 'granted') { $('#pedo-status').textContent = 'センサーの使用が許可されませんでした'; return; } }
    catch { return; }
  }
  if (pedo.on) return;
  pedo.on = true; pedo.got = false; pedo.session = 0; pedo.streak = 0; pedo.last = -1e9; pedo.ref = 0; pedo.prevT = null; pedo.idle = false; pedo.lastStepAt = Date.now();
  window.addEventListener('devicemotion', onMotion);
  localStorage.setItem(PEDO_KEY, '1');
  await keepScreenOn();
  renderPedo();
  setTimeout(() => { if (pedo.on && !pedo.got) $('#pedo-status').textContent = 'センサーの値が届きません。この端末では歩数計を使えない可能性があります'; }, 3000);
}
function pedoStop() {
  pedo.on = false; pedo.calib = null;
  window.removeEventListener('devicemotion', onMotion);
  localStorage.removeItem(PEDO_KEY);
  pedo.wake?.release().catch(() => {}); pedo.wake = null;
  if (pedo.unsaved) { save(); pedo.unsaved = 0; }
  $('#pedo-status').textContent = pedo.session ? `今回 ${pedo.session.toLocaleString()}歩を今日の歩数に足しました` : 'アプリを開いている間、スマホのセンサーで歩数を数えて今日の歩数に足します';
  renderPedo();
}
$('#pedo-btn').addEventListener('click', () => (pedo.on ? pedoStop() : pedoStart(true)));
$('#pedo-calib').addEventListener('click', calibStart);
$('#pedo-calib-done').addEventListener('click', calibFinish);
$('#pedo-calib-cancel').addEventListener('click', calibCancel);
// しばらく歩いていなければ画面の点灯をやめて電池の消耗を防ぐ（歩数計はオンのまま）
setInterval(() => {
  if (pedo.on && !pedo.idle && !pedo.calib && Date.now() - pedo.lastStepAt > PEDO_IDLE_MS) {
    pedo.idle = true;
    pedo.wake?.release().catch(() => {}); pedo.wake = null;
    renderPedo();
  }
}, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (pedo.unsaved) { save(); pedo.unsaved = 0; } }
  else if (!pedo.idle) keepScreenOn(); // 戻ってきたら画面の点灯を再び保つ
});
// 前回オンにしていたら、開いたときに自動で再開（Androidは許可不要）
if (localStorage.getItem(PEDO_KEY)) pedoStart(false);

// ===== 外部アプリからの歩数取り込み: ?steps=1234(&date=YYYY-MM-DD) =====
(() => {
  const q = new URLSearchParams(location.search);
  if (!q.has('steps')) return;
  const n = toNum(q.get('steps'), true), d = q.get('date') || today();
  history.replaceState(null, '', location.pathname); // 再読み込みで二重に取り込まない
  if (n == null || n < 0 || n > 200000 || !/^\d{4}-\d{2}-\d{2}$/.test(d)) { toast('歩数を取り込めませんでした'); return; }
  setHabit(d, 'steps', Math.round(n));
  toast(`${md(d)} の歩数 ${Math.round(n).toLocaleString()}歩を取り込みました`);
})();
$('#steps-url').textContent = `${location.origin}${location.pathname}?steps=1234`;

// 目標だけ設定して体重の記録がまだない場合は、開始体重を記録として入れる（以前の版で設定した人向け）
if (state.goal && !state.weights.length && syncGoalWeight()) save();
go('home');
