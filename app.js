// photos.js (loaded in step 3) must set window.SMILE_URLS and window.FROWN_URLS
// before this script runs.

// ── STATE ──────────────────────────────────────────────────────────────────
const state = {
  cfg: {},
  trials: [],          // [{phase, isGo}]
  results: [],         // [{phase, isGo, responded, rt}]
  current: 0,
  phase: 'idle',       // 'idle' | 'waiting' | 'stimulus' | 'done'
  stimulusStart: 0,
  stimulusTimeout: null,
  nextTimeout: null,
  smilePool: [],       // preloaded HTMLImageElement[]
  frownPool: [],
};

// ── DOM REFS ───────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const screens = {
  settings: $('screen-settings'),
  preload:  $('screen-preload'),
  test:     $('screen-test'),
  results:  $('screen-results'),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ── CONFIG PARSING ─────────────────────────────────────────────────────────
function parseCfg() {
  const int = id => parseInt($('cfg-' + id).value, 10);
  return {
    trials:   int('trials'),
    ratio:    int('ratio') / 100,
    duration: int('duration'),
    minItvl:  int('min'),
    maxItvl:  int('max'),
  };
}

// ── TRIAL SEQUENCE ─────────────────────────────────────────────────────────
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildTrials(cfg) {
  const total      = cfg.trials;
  const shapeCount = Math.max(1, Math.round(total / 3));
  const faceCount  = total - shapeCount;

  function makeBlock(count, phase) {
    const goCount = Math.round(count * cfg.ratio);
    const block = [
      ...Array(goCount).fill({ phase, isGo: true }),
      ...Array(count - goCount).fill({ phase, isGo: false }),
    ];
    return shuffle(block.map(t => ({ ...t }))); // copy objects
  }

  return [...makeBlock(shapeCount, 'shape'), ...makeBlock(faceCount, 'face')];
}

// ── PRELOADING ─────────────────────────────────────────────────────────────
function preloadPool(urls, onEach) {
  return new Promise(resolve => {
    if (!urls || urls.length === 0) { resolve([]); return; }
    const imgs = [];
    let done = 0;
    const finish = img => {
      if (img && img.naturalWidth > 0) imgs.push(img);
      done++;
      onEach();
      if (done === urls.length) resolve(imgs);
    };
    urls.forEach(url => {
      const img = new Image();
      img.onload  = () => finish(img);
      img.onerror = () => finish(null);
      img.src = url;
    });
  });
}

async function runPreload() {
  showScreen('preload');
  const bar   = $('progress-bar');
  const label = $('preload-label');

  const smileUrls = window.SMILE_URLS || [];
  const frownUrls = window.FROWN_URLS || [];
  const total = smileUrls.length + frownUrls.length;

  if (total === 0) {
    bar.style.width = '100%';
    state.smilePool = [];
    state.frownPool = [];
    return;
  }

  let done = 0;
  const tick = () => {
    done++;
    bar.style.width = (done / total * 100) + '%';
    label.textContent = `Loading images… ${Math.round(done / total * 100)}%`;
  };

  [state.smilePool, state.frownPool] = await Promise.all([
    preloadPool(smileUrls, tick),
    preloadPool(frownUrls, tick),
  ]);
  state.smilePool = shuffle(state.smilePool);
  state.frownPool = shuffle(state.frownPool);
}

// ── STIMULUS DISPLAY ────────────────────────────────────────────────────────
const stage = $('stage');

function clearStage() { stage.innerHTML = ''; }

function showShape(isGo) {
  clearStage();
  if (isGo) {
    const el = document.createElement('div');
    el.className = 'stim-circle';
    stage.appendChild(el);
  } else {
    const el = document.createElement('div');
    el.className = 'stim-x';
    el.textContent = '✕';
    stage.appendChild(el);
  }
}

function pickRandom(pool, fallback) {
  if (pool.length === 0) return fallback;
  return pool[Math.floor(Math.random() * pool.length)];
}

function showFace(isGo) {
  clearStage();
  const pool = isGo ? state.smilePool : state.frownPool;
  if (pool.length === 0) { showShape(isGo); return; } // fallback

  const img = pickRandom(pool, null);
  const el  = img.cloneNode();
  el.className = 'stim-face ' + (isGo ? 'face-go' : 'face-nogo');
  el.draggable = false;
  stage.appendChild(el);
}

// ── RESPONSE HANDLER ───────────────────────────────────────────────────────
function registerResponse() {
  if (state.phase !== 'stimulus') return;
  const rt = performance.now() - state.stimulusStart;
  recordResult(true, rt);
  endStimulus();
}

function endStimulus(responded = false) {
  if (state.phase !== 'stimulus') return;
  state.phase = 'waiting';
  clearTimeout(state.stimulusTimeout);
  clearStage();
  if (!responded) recordResult(false, null);
  scheduleNext();
}

function recordResult(responded, rt) {
  // Guard: only record once per trial
  if (state.results.length > state.current) return;
  const trial = state.trials[state.current];
  state.results.push({ phase: trial.phase, isGo: trial.isGo, responded, rt });
}

// ── TRIAL LOOP ─────────────────────────────────────────────────────────────
function scheduleNext() {
  state.current++;
  if (state.current >= state.trials.length) {
    state.phase = 'done';
    setTimeout(showResults, 400);
    return;
  }
  updateCounter();
  const { minItvl, maxItvl } = state.cfg;
  const delay = minItvl + Math.random() * (maxItvl - minItvl);
  state.nextTimeout = setTimeout(runTrial, delay);
}

function runTrial() {
  if (state.phase === 'done') return;
  const trial = state.trials[state.current];
  state.phase = 'stimulus';
  state.stimulusStart = performance.now();

  if (trial.phase === 'shape') showShape(trial.isGo);
  else                         showFace(trial.isGo);

  state.stimulusTimeout = setTimeout(() => endStimulus(false), state.cfg.duration);
}

function updateCounter() {
  $('trial-current').textContent = state.current + 1;
  $('trial-total').textContent   = state.trials.length;
}

// ── RESULTS ────────────────────────────────────────────────────────────────
function calcStats(results) {
  const goTrials   = results.filter(r => r.isGo);
  const nogoTrials = results.filter(r => !r.isGo);
  const hits       = goTrials.filter(r => r.responded).length;
  const commission = nogoTrials.filter(r => r.responded).length;
  // RT = only successful Go hits; omissions and commission errors excluded
  const rts   = goTrials.filter(r => r.responded && r.rt != null).map(r => r.rt);
  const avgRt = rts.length
    ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length)
    : null;
  return { hits, goTotal: goTrials.length, commission, nogoTotal: nogoTrials.length, avgRt };
}

function frac(hits, total) {
  if (total === 0) return '—';
  const p = Math.round((hits / total) * 1000) / 10; // 1 decimal
  return `${hits} / ${total}`;
}
function hitPct(hits, total) {
  if (total === 0) return '';
  return Math.round((hits / total) * 100) + '%';
}
function ms(v) { return v == null ? '—' : v + ' ms'; }

function fillCard(prefix, s) {
  $(prefix + '-hits-frac').textContent  = frac(s.hits, s.goTotal);
  $(prefix + '-hits-pct').textContent   = hitPct(s.hits, s.goTotal);
  $(prefix + '-comm-frac').textContent  = frac(s.commission, s.nogoTotal);
  $(prefix + '-comm-pct').textContent   = hitPct(s.commission, s.nogoTotal);
  $(prefix + '-rt').textContent         = ms(s.avgRt);
}

function showResults() {
  fillCard('r-shape', calcStats(state.results.filter(r => r.phase === 'shape')));
  fillCard('r-face',  calcStats(state.results.filter(r => r.phase === 'face')));
  fillCard('r-total', calcStats(state.results));
  showScreen('results');
}

// ── INIT ───────────────────────────────────────────────────────────────────
async function startTest() {
  state.cfg     = parseCfg();
  state.trials  = buildTrials(state.cfg);
  state.results = [];
  state.current = 0;
  state.phase   = 'idle';

  await runPreload();

  showScreen('test');
  updateCounter();

  // Short countdown before first trial
  const { minItvl, maxItvl } = state.cfg;
  const delay = minItvl + Math.random() * (maxItvl - minItvl);
  state.phase = 'waiting';
  state.nextTimeout = setTimeout(runTrial, delay);
}

function resetAll() {
  clearTimeout(state.stimulusTimeout);
  clearTimeout(state.nextTimeout);
  state.phase = 'idle';
  clearStage();
  showScreen('settings');
}

// ── EVENT LISTENERS ────────────────────────────────────────────────────────
$('btn-start').addEventListener('click', startTest);
$('btn-restart').addEventListener('click', resetAll);

// Keyboard
document.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    registerResponse();
  }
});

// Tap / click anywhere on page during test
document.addEventListener('pointerdown', e => {
  if (e.target.closest('button, select, input, label, a')) return;
  if (state.phase === 'stimulus') e.preventDefault();
  registerResponse();
});
