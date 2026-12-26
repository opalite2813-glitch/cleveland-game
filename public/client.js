let ws = null;
let state = null;
let meId = null;
let lastDice = null;
let audioCtx = null;

const $ = (id) => document.getElementById(id);

// ---------- 骰子音效（Web Audio 兜底，无需音频文件） ----------
function getAudioCtx() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

// 一声短促“咔哒”
function diceClick(when, freq) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain); gain.connect(ctx.destination);
  osc.type = 'square';
  osc.frequency.value = freq || 180 + Math.random() * 120;
  gain.gain.setValueAtTime(0.12, when);
  gain.gain.exponentialRampToValueAtTime(0.001, when + 0.08);
  osc.start(when); osc.stop(when + 0.09);
}

function playDiceSound() {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const t = ctx.currentTime;
  // 连续 4 下碰撞声，模拟摇动骰子
  for (let i = 0; i < 4; i++) diceClick(t + i * 0.07);
}

function shakeDice() {
  document.querySelectorAll('#dice .die').forEach(el => el.classList.add('shaking'));
  playDiceSound();
}
function stopShake() {
  document.querySelectorAll('#dice .die').forEach(el => el.classList.remove('shaking'));
}

// 40 格 -> 11x11 棋盘坐标（外圈一圈，顺时针）
function cellPos(i) {
  if (i <= 10) return { col: i + 1, row: 11 };        // 0-10 底边：左→右
  if (i <= 19) return { col: 11, row: 21 - i };       // 11-19 右边：下→上（行10..2）
  if (i <= 30) return { col: 31 - i, row: 1 };        // 20-30 顶边：右→左（列11..1）
  return { col: 1, row: i - 29 };                     // 31-39 左边：上→下（行2..10）
}

// 四角格（起点/监狱/免费休息/入狱）
const CORNER_INDEX = new Set([0, 10, 20, 30]);

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'error') { $('lobbyMsg').textContent = msg.text; return; }
    if (msg.type === 'state') {
      state = msg.state; meId = msg.meId;
      render();
    }
  };
  ws.onclose = () => {
    if (state) { $('statusMsg').textContent = '连接已断开，刷新页面即可重连'; }
    else { $('lobbyMsg').textContent = '连接已断开，刷新重试'; }
  };
}

function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

// ---------- 渲染 ----------
function render() {
  if (!state) return;
  $('lobby').classList.add('hidden');
  $('game').classList.remove('hidden');
  $('roomCode').textContent = state.code;

  // 玩家列表（高亮当前回合），每人显示当前余额
  const currentId = state.players[state.current] && state.players[state.current].id;
  $('players').innerHTML = state.players.map(p => {
    const tag = p.bankrupt ? '破产' : (p.id === meId ? '我' : (p.id === currentId ? '回合' : ''));
    return `
    <div class="player-chip ${p.id === currentId ? 'active' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
      <span class="picon" style="color:${p.color}">${p.icon}</span>
      <span class="pinfo">
        <span class="pname">${p.name}${tag ? ` <em>${tag}</em>` : ''}</span>
        <span class="pmoney">💰${p.money}</span>
      </span>
    </div>`;
  }).join('');

  // 骰子两个点数块
  const diceEls = document.querySelectorAll('#dice .die');
  const diceChanged = !lastDice || lastDice[0] !== state.dice[0] || lastDice[1] !== state.dice[1];
  if (diceChanged) {
    stopShake();
    diceEls.forEach((el, i) => { el.textContent = state.dice[i] ?? '–'; });
    lastDice = state.dice.slice();
  }

  renderBoard();
  renderControls();

  // 日志
  $('log').innerHTML = state.log.map(l => `<div>${l}</div>`).join('');
  $('log').scrollTop = $('log').scrollHeight;
}

function renderBoard() {
  const boardEl = $('board');
  boardEl.innerHTML = '';

  // 中心
  const center = document.createElement('div');
  center.className = 'center';
  center.innerHTML = `<div class="big">大富翁</div><small>房间 ${state.code}</small>`;
  boardEl.appendChild(center);

  state.board.forEach((tile, i) => {
    const { col, row } = cellPos(i);
    const isCorner = CORNER_INDEX.has(i);
    const cell = document.createElement('div');
    cell.className = `cell t-${tile.type}${isCorner ? ' corner' : ''}`;
    cell.style.gridColumn = col;
    cell.style.gridRow = row;

    const owner = tile.owner !== null ? state.players[tile.owner] : null;

    // 地产/车站/公用事业：顶部地段色条 + 价格
    const isProperty = ['land', 'station', 'util'].includes(tile.type);
    const priceText = isProperty && tile.price ? `$${tile.price}` : '';

    cell.innerHTML = `
      ${isProperty ? `<div class="group-bar" style="background:${tile.group}"></div>` : '<div class="group-bar-empty"></div>'}
      <div class="tile-icon">${tile.icon}</div>
      <div class="cname">${tile.name}</div>
      ${priceText ? `<div class="price">${priceText}</div>` : ''}
      ${tile.house > 0 ? `<div class="houses">${'🏠'.repeat(Math.min(tile.house, 4))}${tile.house > 4 ? '🏨' : ''}</div>` : ''}
      <div class="own-bar" style="background:${owner ? owner.color : 'transparent'}"></div>
      <div class="tokens"></div>`;

    // 落在该格的玩家角色棋子
    const tokens = cell.querySelector('.tokens');
    const currentId = state.players[state.current] && state.players[state.current].id;
    const here = state.players.filter(p => p.pos === i && !p.bankrupt);
    here.forEach((p, k) => {
      const t = document.createElement('div');
      const isMe = p.id === meId;
      const isTurn = p.id === currentId;
      t.className = 'token' + (isMe ? ' me-token' : '') + (isTurn ? ' turn-token' : '');
      // 徽章内显示名字首字，hover 显示全名
      const label = /[\u4e00-\u9fa5]/.test(p.name) ? p.name.charAt(0) : p.name.slice(0, 2).toUpperCase();
      t.textContent = label;
      t.style.background = p.color;
      t.title = `${p.name}（${isMe ? '我' : isTurn ? '当前回合' : ''}）`;
      // 多人同格：分成两列，自动错开
      const col = k % 2;
      const row = Math.floor(k / 2);
      t.style.left = `${22 + col * 16}%`;
      t.style.top = `${28 + row * 26}%`;
      tokens.appendChild(t);
    });

    boardEl.appendChild(cell);
  });
}

function renderControls() {
  const me = state.players.find(p => p.id === meId);
  const myTurn = state.players[state.current] && state.players[state.current].id === meId;
  const alive = me && !me.bankrupt;

  const readyBtn = $('readyBtn'), rollBtn = $('rollBtn'), buyBtn = $('buyBtn'),
        skipBtn = $('skipBtn'), endBtn = $('endBtn');

  // 隐藏全部，按条件显示
  [readyBtn, rollBtn, buyBtn, skipBtn, endBtn].forEach(b => b.classList.add('hidden'));

  if (state.winner) {
    $('statusMsg').textContent = `🏆 游戏结束，胜者：${state.winner}`;
    return;
  }

  if (!state.started) {
    readyBtn.classList.remove('hidden');
    readyBtn.textContent = me && me.ready ? '取消准备' : '准备';
    const need = state.players.length < 2 ? '（至少 2 人）' : '等待所有人准备';
    $('statusMsg').textContent = `等待开局… ${need}`;
    return;
  }

  const cur = state.players[state.current];
  if (!myTurn) {
    $('statusMsg').textContent = `等待 ${cur.name} 行动…`;
    return;
  }
  if (!alive) { $('statusMsg').textContent = '你已破产'; return; }

  if (state.pendingBuy) {
    buyBtn.classList.remove('hidden');
    skipBtn.classList.remove('hidden');
    $('statusMsg').textContent = `是否购买「${state.board[me.pos].name}」？`;
  } else if (state.rolledThisTurn) {
    // 本回合已掷骰，只保留结束回合，禁止再次掷骰
    endBtn.classList.remove('hidden');
    $('statusMsg').textContent = '已掷骰，处理完地块后可结束回合。';
  } else {
    rollBtn.classList.remove('hidden');
    endBtn.classList.remove('hidden');
    $('statusMsg').textContent = '轮到你了，点击掷骰子。';
  }
}

// ---------- 事件 ----------
$('joinBtn').onclick = () => {
  const name = $('nameInput').value.trim() || '玩家';
  const code = $('codeInput').value.trim();
  if (!ws || ws.readyState !== 1) { connect(); }
  // 等待连接打开再发
  const doJoin = () => send({ type: 'join', name, code });
  if (ws.readyState === 1) doJoin(); else ws.onopen = doJoin;
};

$('readyBtn').onclick = () => send({ type: 'ready' });
$('rollBtn').onclick = () => { shakeDice(); send({ type: 'roll' }); };
$('buyBtn').onclick = () => send({ type: 'buy' });
$('skipBtn').onclick = () => send({ type: 'skipBuy' });
$('endBtn').onclick = () => send({ type: 'end' });

$('copyBtn').onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); $('copyBtn').textContent = '已复制'; }
  catch { $('copyBtn').textContent = location.href; }
};

connect();

// ---------- 素材探测：背景图 / 音乐存在才启用，缺失时静默降级 ----------
(async () => {
  let assets = { bg: null, audio: null };
  try {
    const r = await fetch('/api/assets');
    if (r.ok) assets = await r.json();
  } catch { /* 忽略 */ }

  if (assets.bg) {
    document.documentElement.style.setProperty('--bg-image', `url("${assets.bg}")`);
    document.body.classList.add('has-bg');
  }

  const bgm = document.getElementById('bgm');
  const musicBtn = $('musicBtn');
  if (bgm && assets.audio) {
    const src = bgm.querySelector('source');
    if (src) src.setAttribute('src', assets.audio);
    bgm.volume = 0.45;
    bgm.load();

    let muted = localStorage.getItem('monoMusicMuted') === '1';
    const updateBtn = () => {
      if (!musicBtn) return;
      musicBtn.classList.remove('hidden');
      musicBtn.textContent = muted || bgm.paused ? '🔇' : '🔊';
    };

    bgm.addEventListener('error', () => console.warn('[BGM] 音频加载失败，检查文件是否存在/格式是否损坏：', assets.audio));
    bgm.addEventListener('playing', updateBtn);

    const tryPlay = () => {
      if (!muted) bgm.play().catch((e) => console.warn('[BGM] 自动播放被拦截或失败：', e));
      updateBtn();
    };
    document.addEventListener('pointerdown', tryPlay, { once: true });

    if (musicBtn) {
      musicBtn.onclick = (e) => {
        e.stopPropagation();
        muted = !muted;
        localStorage.setItem('monoMusicMuted', muted ? '1' : '0');
        if (muted) { bgm.pause(); } else { bgm.play().catch(() => {}); }
        updateBtn();
      };
    }
    updateBtn();
  }
})();
