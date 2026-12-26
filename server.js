// 联机大富翁 后端：Node http + ws，服务端权威状态，浏览器同房间联机
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- 棋盘定义（标准 Monopoly 简化版，40 格） ----------
const TILE_TYPES = {
  START: 'start', LAND: 'land', CHANCE: 'chance', TAX: 'tax',
  STATION: 'station', JAIL: 'jail', LUCK: 'luck', FREE: 'free', UTIL: 'util'
};

const TYPE_ICON = {
  start: '🚩', land: '🏠', chance: '❓', tax: '💸', station: '🚉',
  jail: '🚔', luck: '✨', free: '☕', util: '💡'
};

function makeBoard() {
  // [名称, 类型, 价格, 租金, 地段色]
  const raw = [
    ['起点', TILE_TYPES.START, 0, 0, '#ffd166'],
    ['绿地 A', TILE_TYPES.LAND, 60, 2, '#8bc34a'],
    ['机会', TILE_TYPES.CHANCE, 0, 0, '#b39ddb'],
    ['绿地 B', TILE_TYPES.LAND, 60, 4, '#8bc34a'],
    ['所得税', TILE_TYPES.TAX, 200, 0, '#ef5350'],
    ['车站 1', TILE_TYPES.STATION, 200, 25, '#90a4ae'],
    ['浅蓝 A', TILE_TYPES.LAND, 100, 6, '#4fc3f7'],
    ['命运', TILE_TYPES.LUCK, 0, 0, '#4fc3f7'],
    ['浅蓝 B', TILE_TYPES.LAND, 100, 8, '#4fc3f7'],
    ['浅蓝 C', TILE_TYPES.LAND, 120, 10, '#4fc3f7'],
    ['监狱', TILE_TYPES.JAIL, 0, 0, '#78909c'],
    ['粉红 A', TILE_TYPES.LAND, 140, 12, '#f48fb1'],
    ['公用事业 1', TILE_TYPES.UTIL, 150, 4, '#26c6da'],
    ['粉红 B', TILE_TYPES.LAND, 140, 14, '#f48fb1'],
    ['粉红 C', TILE_TYPES.LAND, 160, 16, '#f48fb1'],
    ['车站 2', TILE_TYPES.STATION, 200, 25, '#90a4ae'],
    ['橙 A', TILE_TYPES.LAND, 180, 18, '#ffb74d'],
    ['机会', TILE_TYPES.CHANCE, 0, 0, '#b39ddb'],
    ['橙 B', TILE_TYPES.LAND, 180, 20, '#ffb74d'],
    ['橙 C', TILE_TYPES.LAND, 200, 22, '#ffb74d'],
    ['免费休息', TILE_TYPES.FREE, 0, 0, '#81c784'],
    ['红 A', TILE_TYPES.LAND, 220, 24, '#ef5350'],
    ['命运', TILE_TYPES.LUCK, 0, 0, '#4fc3f7'],
    ['红 B', TILE_TYPES.LAND, 220, 26, '#ef5350'],
    ['红 C', TILE_TYPES.LAND, 240, 28, '#ef5350'],
    ['车站 3', TILE_TYPES.STATION, 200, 25, '#90a4ae'],
    ['黄 A', TILE_TYPES.LAND, 260, 30, '#ffd54f'],
    ['黄 B', TILE_TYPES.LAND, 260, 32, '#ffd54f'],
    ['公用事业 2', TILE_TYPES.UTIL, 150, 4, '#26c6da'],
    ['黄 C', TILE_TYPES.LAND, 280, 34, '#ffd54f'],
    ['入狱', TILE_TYPES.JAIL, 100, 0, '#78909c'],
    ['绿 A', TILE_TYPES.LAND, 300, 36, '#66bb6a'],
    ['绿 B', TILE_TYPES.LAND, 300, 38, '#66bb6a'],
    ['命运', TILE_TYPES.LUCK, 0, 0, '#4fc3f7'],
    ['绿 C', TILE_TYPES.LAND, 320, 40, '#66bb6a'],
    ['车站 4', TILE_TYPES.STATION, 200, 25, '#90a4ae'],
    ['深蓝 A', TILE_TYPES.LAND, 350, 45, '#5c6bc0'],
    ['机会', TILE_TYPES.CHANCE, 0, 0, '#b39ddb'],
    ['豪华税', TILE_TYPES.TAX, 100, 0, '#ef5350'],
    ['深蓝 B', TILE_TYPES.LAND, 400, 50, '#5c6bc0'],
  ];
  return raw.map(([name, type, price, rent, group]) => ({
    name, type, price, rent, group,
    icon: TYPE_ICON[type], owner: null, house: 0,
  }));
}

const PLAYER_COLORS = ['#ef5350', '#42a5f5', '#66bb6a', '#ffa726'];
const PLAYER_ICONS = ['🚗', '🎩', '🐰', '🚀'];
const START_MONEY = 1500;
const MAX_PLAYERS = 4;

// ---------- 房间与状态 ----------
const rooms = new Map(); // code -> room

function newRoom(code) {
  return {
    code,
    players: [], // {id,name,color,money,pos,bankrupt,ready,ws}
    board: makeBoard(),
    current: 0,
    dice: [1, 1],
    started: false,
    pendingBuy: false, // 当前落地是否处于“可购买待确认”状态
    rolledThisTurn: false, // 本回合是否已经掷过骰子（防无限掷骰）
    log: ['欢迎来到联机大富翁'],
    winner: null,
  };
}

function genCode() {
  let code;
  do { code = Math.floor(1000 + Math.random() * 9000).toString(); } while (rooms.has(code));
  return code;
}

function broadcast(room) {
  const snapshot = {
    code: room.code,
    started: room.started,
    current: room.current,
    dice: room.dice,
    pendingBuy: room.pendingBuy,
    rolledThisTurn: room.rolledThisTurn,
    winner: room.winner,
    log: room.log.slice(-30),
    board: room.board,
    players: room.players.map(p => ({
      id: p.id, name: p.name, color: p.color, icon: p.icon, money: p.money,
      pos: p.pos, bankrupt: p.bankrupt, ready: p.ready,
    })),
  };
  for (const p of room.players) {
    if (p.ws && p.ws.readyState === 1) {
      p.ws.send(JSON.stringify({ type: 'state', state: snapshot, meId: p.id }));
    }
  }
}

function addLog(room, text) {
  room.log.push(text);
}

function alivePlayers(room) {
  return room.players.map((p, i) => i).filter(i => !room.players[i].bankrupt);
}

function nextTurn(room) {
  const alive = alivePlayers(room);
  if (alive.length <= 1) {
    room.winner = alive.length === 1 ? room.players[alive[0]].name : '平局';
    addLog(room, `游戏结束，胜者：${room.winner}`);
    room.pendingBuy = false;
    return;
  }
  // 从当前往后找第一个存活玩家
  let idx = room.current;
  for (let step = 0; step < room.players.length; step++) {
    idx = (idx + 1) % room.players.length;
    if (!room.players[idx].bankrupt) break;
  }
  room.current = idx;
  room.pendingBuy = false;
  room.rolledThisTurn = false;
}

function rentFor(tile) {
  return tile.house === 0 ? tile.rent : tile.rent * (2 ** tile.house);
}

function applyTile(room, player) {
  const tile = room.board[player.pos];
  const me = room.players.indexOf(player);

  switch (tile.type) {
    case TILE_TYPES.START:
      player.money += 200;
      addLog(room, `${player.name} 经过起点，+200`);
      break;
    case TILE_TYPES.TAX:
      player.money -= tile.price;
      addLog(room, `${player.name} 交税 ${tile.price}`);
      break;
    case TILE_TYPES.CHANCE:
    case TILE_TYPES.LUCK: {
      const gain = [ -50, 100, -20, 200, -80, 150, 30, -100 ][Math.floor(Math.random() * 8)];
      player.money += gain;
      addLog(room, `${player.name} 抽卡，资金 ${gain >= 0 ? '+' : ''}${gain}`);
      break;
    }
    case TILE_TYPES.JAIL:
      addLog(room, `${player.name} 来到监狱/入狱格`);
      break;
    case TILE_TYPES.FREE:
      addLog(room, `${player.name} 免费休息`);
      break;
    case TILE_TYPES.LAND:
    case TILE_TYPES.STATION:
    case TILE_TYPES.UTIL: {
      if (tile.owner === null) {
        if (player.money >= tile.price) {
          room.pendingBuy = true; // 等待购买确认
          addLog(room, `${player.name} 落在无主地「${tile.name}」，可购买（价格 ${tile.price}）`);
        } else {
          addLog(room, `${player.name} 落在「${tile.name}」，资金不足无法购买`);
        }
      } else if (tile.owner !== me) {
        const rent = rentFor(tile);
        player.money -= rent;
        room.players[tile.owner].money += rent;
        addLog(room, `${player.name} 向 ${room.players[tile.owner].name} 付租金 ${rent}`);
      } else {
        addLog(room, `${player.name} 回到自己的「${tile.name}」`);
      }
      break;
    }
  }

  if (player.money < 0) {
    player.bankrupt = true;
    addLog(room, `${player.name} 破产！`);
    // 清算：名下土地归还无主
    room.board.forEach(t => { if (t.owner === me) { t.owner = null; t.house = 0; } });
  }
}

// ---------- HTTP 静态服务 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.svg': 'image/svg+xml', '.json': 'application/manifest+json' };

// 探测可选素材（背景图/音乐）是否存在，避免前端 404 报错
function detectAssets() {
  const bgNames = ['monopoly_bg.jpg', 'monopoly_bg.png', 'monopoly_bg.jpeg', 'monopoly_bg.webp'];
  const bg = bgNames.find(n => fs.existsSync(path.join(PUBLIC_DIR, n))) || null;
  const audioNames = ['opalite.mp3', 'opalite.m4a', 'opalite.wav'];
  const audio = audioNames.find(n => fs.existsSync(path.join(PUBLIC_DIR, n))) || null;
  return { bg, audio };
}

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);

  if (urlPath === '/api/assets') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(detectAssets()));
  }

  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let myRoom = null;
  let meId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'join') {
      let code = msg.code && msg.code.trim();
      if (code) {
        if (!rooms.has(code)) {
          ws.send(JSON.stringify({ type: 'error', text: '房间不存在' }));
          return;
        }
        myRoom = rooms.get(code);
      } else {
        code = genCode();
        myRoom = newRoom(code);
        rooms.set(code, myRoom);
      }
      if (myRoom.players.length >= MAX_PLAYERS) {
        ws.send(JSON.stringify({ type: 'error', text: '房间已满' }));
        return;
      }
      meId = 'p' + Math.random().toString(36).slice(2, 8);
      const player = {
        id: meId,
        name: (msg.name || '玩家').slice(0, 10),
        color: PLAYER_COLORS[myRoom.players.length % PLAYER_COLORS.length],
        icon: PLAYER_ICONS[myRoom.players.length % PLAYER_ICONS.length],
        money: START_MONEY,
        pos: 0,
        bankrupt: false,
        ready: false,
        ws,
      };
      myRoom.players.push(player);
      addLog(myRoom, `${player.name} 加入房间 ${myRoom.code}`);
      broadcast(myRoom);
      return;
    }

    if (!myRoom) return;
    const player = myRoom.players.find(p => p.id === meId);
    if (!player) return;

    switch (msg.type) {
      case 'ready': {
        player.ready = !player.ready;
        const allReady = myRoom.players.length >= 2 && myRoom.players.every(p => p.ready);
        if (allReady && !myRoom.started) {
          myRoom.started = true;
          addLog(myRoom, '游戏开始！');
        }
        broadcast(myRoom);
        break;
      }
      case 'roll': {
        if (!myRoom.started || myRoom.winner) return;
        if (myRoom.players[myRoom.current].id !== meId) return;
        if (myRoom.pendingBuy) return;
        if (myRoom.rolledThisTurn) return; // 本回合已掷过，拒绝重复掷骰
        const d1 = 1 + Math.floor(Math.random() * 6);
        const d2 = 1 + Math.floor(Math.random() * 6);
        myRoom.rolledThisTurn = true;
        myRoom.dice = [d1, d2];
        const step = d1 + d2;
        const oldPos = player.pos;
        player.pos = (player.pos + step) % myRoom.board.length;
        // 绕圈经过起点
        if (player.pos < oldPos) { player.money += 200; addLog(myRoom, `${player.name} 经过起点，+200`); }
        addLog(myRoom, `${player.name} 掷出 ${d1}+${d2}=${step}，走到「${myRoom.board[player.pos].name}」`);
        applyTile(myRoom, player);
        broadcast(myRoom);
        break;
      }
      case 'buy': {
        if (!myRoom.pendingBuy) return;
        const tile = myRoom.board[player.pos];
        if (tile.owner !== null) return;
        if (player.money < tile.price) { addLog(myRoom, '资金不足，购买失败'); break; }
        player.money -= tile.price;
        tile.owner = myRoom.players.indexOf(player);
        addLog(myRoom, `${player.name} 买下「${tile.name}」`);
        myRoom.pendingBuy = false;
        broadcast(myRoom);
        break;
      }
      case 'skipBuy': {
        if (myRoom.pendingBuy) { myRoom.pendingBuy = false; addLog(myRoom, `${player.name} 放弃购买「${myRoom.board[player.pos].name}」`); }
        broadcast(myRoom);
        break;
      }
      case 'end': {
        if (!myRoom.started || myRoom.winner) return;
        if (myRoom.players[myRoom.current].id !== meId) return;
        if (myRoom.pendingBuy) return;
        nextTurn(myRoom);
        broadcast(myRoom);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (myRoom) {
      const idx = myRoom.players.findIndex(p => p.id === meId);
      if (idx >= 0) {
        const name = myRoom.players[idx].name;
        // 归还其土地
        myRoom.board.forEach(t => { if (t.owner === idx) { t.owner = null; t.house = 0; } });
        // 后续玩家 owner 下标前移修正
        myRoom.players.splice(idx, 1);
        myRoom.board.forEach(t => { if (t.owner !== null && t.owner > idx) t.owner -= 1; });
        addLog(myRoom, `${name} 离开房间`);
        if (myRoom.players.length === 0) { rooms.delete(myRoom.code); return; }
        if (myRoom.current >= myRoom.players.length) myRoom.current = 0;
        broadcast(myRoom);
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`联机大富翁已启动: http://localhost:${PORT}`);
});
