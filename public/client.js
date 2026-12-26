const ws = new WebSocket(location.origin.replace("http", "ws"));

const rollBtn = document.getElementById("rollBtn");
const endBtn = document.getElementById("endBtn");
const rollBtnPc = document.getElementById("rollBtnPc");
const endBtnPc = document.getElementById("endBtnPc");

const logArea = document.getElementById("logArea");
const logAreaPc = document.getElementById("logAreaPc");
const playerRow = document.getElementById("playerRow");
const board = document.getElementById("board");

function addLog(text) {
  const div = document.createElement("div");
  div.className = "log-line";
  div.textContent = text;
  if (logArea) {
    logArea.appendChild(div.cloneNode(true));
    logArea.scrollTop = logArea.scrollHeight;
  }
  if (logAreaPc) {
    logAreaPc.appendChild(div);
    logAreaPc.scrollTop = logAreaPc.scrollHeight;
  }
}

function renderBoard(tiles) {
  board.innerHTML = "";
  tiles.forEach(t => {
    const d = document.createElement("div");
    d.className = `tile ${t.type}`;

    const name = document.createElement("div");
    name.textContent = t.name;
    d.appendChild(name);

    if (t.price) {
      const price = document.createElement("small");
      price.textContent = `$${t.price}`;
      d.appendChild(price);
    }
    board.appendChild(d);
  });
}

function renderPlayers(list) {
  playerRow.innerHTML = "";
  list.forEach(p => {
    const span = document.createElement("div");
    span.className = "player-chip";
    span.textContent = `${p.name} $${p.money}`;
    playerRow.appendChild(span);
  });
}

function sendRoll() {
  ws.send(JSON.stringify({ type: "rollDice" }));
}
function sendEnd() {
  ws.send(JSON.stringify({ type: "endTurn" }));
}

rollBtn.onclick = sendRoll;
endBtn.onclick = sendEnd;
if (rollBtnPc) rollBtnPc.onclick = sendRoll;
if (endBtnPc) endBtnPc.onclick = sendEnd;

ws.onmessage = e => {
  const msg = JSON.parse(e.data);
  switch (msg.type) {
    case "sync":
      renderBoard(msg.room.tileList);
      renderPlayers(msg.room.players);
      const disable = msg.room.rolledThisTurn;
      rollBtn.disabled = disable;
      if (rollBtnPc) rollBtnPc.disabled = disable;
      break;
    case "rollResult":
      addLog(`${msg.player} 掷出 ${msg.dice[0]} + ${msg.dice[1]}，走到【${msg.tile.name}】`);
      break;
    case "turnSwitch":
      addLog(`👉 轮到 ${msg.next}`);
      break;
    case "warn":
      addLog(`⚠️ ${msg.text}`);
      break;
  }
};

ws.onopen = () => addLog("✅ 连接成功");
ws.onclose = () => addLog("❌ 连接断开");