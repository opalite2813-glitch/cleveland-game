const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
app.use(express.static(path.join(__dirname, "public")));

const tileList = [
  { name: "起点", type: "go" },
  { name: "绿地A", type: "land", price: 150 },
  { name: "机会卡", type: "chance" },
  { name: "绿地B", type: "land", price: 180 },
  { name: "公用事业1", type: "utility" },
  { name: "绿地C", type: "land", price: 200 },
  { name: "火车站", type: "station" },
  { name: "绿地D", type: "land", price: 220 },
  { name: "问号", type: "community" },
  { name: "绿地E", type: "land", price: 240 },
  { name: "监狱", type: "jail" },
  { name: "绿地F", type: "land", price: 260 },
  { name: "机会卡", type: "chance" },
  { name: "绿地G", type: "land", price: 280 },
  { name: "公用事业2", type: "utility" },
  { name: "绿地H", type: "land", price: 300 },
  { name: "免费公园", type: "free" },
  { name: "绿地I", type: "land", price: 320 },
  { name: "问号", type: "community" },
  { name: "绿地J", type: "land", price: 350 },
  { name: "火车站", type: "station" },
  { name: "绿地K", type: "land", price: 380 },
  { name: "机会卡", type: "chance" },
  { name: "绿地L", type: "land", price: 400 },
  { name: "公用事业3", type: "utility" },
  { name: "绿地M", type: "land", price: 420 },
  { name: "终点边", type: "land", price: 450 },
  { name: "税务", type: "tax" }
];

let room = {
  players: [],
  currentPlayerIdx: 0,
  rolledThisTurn: false,
  tileList,
  nextPid: 1
};

function broadcast(payload) {
  const str = JSON.stringify(payload);
  wss.clients.forEach(c => {
    if (c.readyState === WebSocket.OPEN) c.send(str);
  });
}

function syncAll() {
  broadcast({ type: "sync", room });
}

wss.on("connection", ws => {
  const pid = room.nextPid++;
  const newPlayer = {
    id: pid,
    name: `玩家${pid}`,
    money: 1500,
    pos: 0,
    owned: []
  };
  room.players.push(newPlayer);
  syncAll();

  ws.on("message", raw => {
    const data = JSON.parse(raw);
    const meIdx = room.players.findIndex(p => p.id === pid);
    if (meIdx < 0) return;

    switch (data.type) {
      case "rollDice":
        if (room.rolledThisTurn) {
          ws.send(JSON.stringify({ type: "warn", text: "本回合已经掷过骰子，请结束回合！" }));
          return;
        }
        if (meIdx !== room.currentPlayerIdx) {
          ws.send(JSON.stringify({ type: "warn", text: "不是你的回合！" }));
          return;
        }
        room.rolledThisTurn = true;
        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        const step = d1 + d2;
        const p = room.players[meIdx];
        p.pos = (p.pos + step) % tileList.length;
        const tile = tileList[p.pos];
        broadcast({
          type: "rollResult",
          dice: [d1, d2],
          player: p.name,
          tile
        });
        syncAll();
        break;

      case "endTurn":
        if (meIdx !== room.currentPlayerIdx) return;
        room.currentPlayerIdx = (room.currentPlayerIdx + 1) % room.players.length;
        room.rolledThisTurn = false;
        broadcast({ type: "turnSwitch", next: room.players[room.currentPlayerIdx].name });
        syncAll();
        break;
    }
  });

  ws.on("close", () => {
    room.players = room.players.filter(p => p.id !== pid);
    if (room.players.length > 0 && room.currentPlayerIdx >= room.players.length) {
      room.currentPlayerIdx = 0;
    }
    syncAll();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`server listen ${PORT}`);
});