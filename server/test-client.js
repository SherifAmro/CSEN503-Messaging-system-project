/**
 * Quick terminal client for testing the server without the React UI.
 *
 * Usage:  node test-client.js <yourName> [json|binary] [serverUrl]
 *   json   = Protocol A (default), binary = Protocol B
 *   The password is "test1234" (or set CHAT_PASSWORD). The first time,
 *   the account is created (register); after that it logs in.
 *
 * Then type:
 *   <user> <message>            one-to-one chat
 *   #<groupId> <message>        group message, e.g.  #1 hello team
 *   /group <name> <u1,u2,...>   create a group
 */

const WebSocket = require("ws");
const readline = require("readline");
const crypto = require("crypto");
const { getCodec } = require("../protocol/index.js");

const me = process.argv[2] || "alice";
const codec = getCodec(process.argv[3] || "json");
const url = process.argv[4] || "ws://localhost:3000";
const password = process.env.CHAT_PASSWORD || "test1234";
const ws = new WebSocket(url);
let triedLogin = false; // register first; if the name is taken, log in instead

function send(obj) {
  ws.send(codec.encode(obj));
}

ws.on("open", () => {
  send({ type: "register", username: me, password, lastSeq: null });
  console.log(`Connected as ${me} using ${codec.name}. Type: <to> <message>`);
});

ws.on("message", (raw) => {
  const msg = codec.decode(raw);
  if (msg.type === "chat" || msg.type === "group_msg") {
    const where = msg.type === "group_msg" ? `[#${msg.groupId}] ` : "";
    console.log(`\n${where}${msg.from}: ${msg.text}`);
    // Tell the sender we got it, so they see "delivered".
    send({ type: "receipt", msgId: msg.msgId, from: msg.from });
  } else if (msg.type === "group_created") {
    console.log(`\n[group_created] #${msg.groupId} "${msg.name}": ${msg.members.join(", ")}`);
  } else if (msg.type === "presence") {
    const list = msg.users.map((u) => `${u.username} ${u.online ? "online" : "offline"}`);
    console.log(`\n[presence] ${list.join(", ")}`);
  } else if (msg.type === "delivered") {
    console.log(`\n[delivered] to ${msg.by}`);
  } else if (msg.type === "auth_error" && !triedLogin) {
    triedLogin = true; // account already exists: log in with the same password
    send({ type: "login", username: me, password, token: null, lastSeq: null });
  } else if (msg.type === "ack") {
    console.log(`\n[ack] seq ${msg.seq}`);
  } else {
    console.log(`\n[${msg.type}]`, msg.reason || msg.username || "");
  }
});

ws.on("close", () => {
  console.log("Disconnected");
  process.exit(0);
});

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const [to, ...rest] = line.trim().split(" ");
  if (!to || rest.length === 0) return;

  if (to === "/group") {
    const [name, memberList = ""] = rest;
    send({ type: "group_create", name, members: memberList.split(",").filter(Boolean) });
    return;
  }

  const base = { msgId: crypto.randomUUID(), text: rest.join(" "), sentAt: Date.now() };
  if (to.startsWith("#")) {
    send({ type: "group_msg", groupId: Number(to.slice(1)), ...base });
  } else {
    send({ type: "chat", to, ...base });
  }
});
