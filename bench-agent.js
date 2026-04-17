require("dotenv").config();
const ModbusRTU = require("modbus-serial");
const { io } = require("socket.io-client");
const fs = require("fs");
/* ============================
SIMPLE FILE LOGGER
============================ */
console.log("HELLO WORLD – bench agent start");
function log(msg) {
    fs.appendFileSync("bench-agent.log",`[${new Date().toISOString()}] ${msg}\n`);
}
/* ============================
CONFIG
============================ */
const BENCH_ID = Number(process.env.BENCH_ID);
const SOCKET_SERVER_URL = process.env.SOCKET_SERVER_URL;
const SERIAL_PORT = process.env.SERIAL_PORT;
const BAUDRATE = Number(process.env.BAUDRATE || 9600);
/* ============================
SOCKET.IO CLIENT
============================ */
const socket = io(SOCKET_SERVER_URL, {
    transports: ["websocket"],
    reconnection: true,
    reconnectionDelay: 1000,
});
socket.on("connect", () => {
    log("Connected to central server");
    socket.emit("bench:register", { benchId: BENCH_ID });
});
socket.on("disconnect", (reason) => {
    log(`Disconnected from server: ${reason}`);
});
/* ============================
MODBUS SETUP
============================ */
const modbus = new ModbusRTU();
/*
Devices installed on this bench
Change IDs / registers / scales as required
*/
const devices = [
// { id: 1, name: "flow_1", register: 0, scale: 0.01 },
// { id: 2, name: "flow_2", register: 0, scale: 0.01 },
// { id: 4, name: "pressure", register: 0, scale: 0.01 },
    { id: 1, name: "temperature", register: 22,type: "float"},
];
async function connectModbus() {
    await modbus.connectRTUBuffered(SERIAL_PORT, {
    baudRate: BAUDRATE,
    parity: "none",
    dataBits: 8,
    stopBits: 1,
    timeout: 1000,
    });
    log(`Modbus connected on ${SERIAL_PORT}`);
}
/* ============================
POLLING
============================ */
async function pollDevices() {
  const values = {};

  for (const d of devices) {
    try {
      modbus.setID(d.id);

      if (d.type === "float") {
        const res = await modbus.readHoldingRegisters(d.register, 2);

        const buf = Buffer.alloc(4);
        buf.writeUInt16BE(res.data[0], 0);
        buf.writeUInt16BE(res.data[1], 2);

        values[d.name] = buf.readFloatBE(0);
      } else {
        const res = await modbus.readHoldingRegisters(d.register, 1);
        values[d.name] = res.data[0] * (d.scale ?? 1);
      }

    } catch (err) {
      log(`Modbus error device ${d.id}: ${err.message}`);
      values[d.name] = null;
    }
  }

  return values;
}
/* ============================
MAIN LOOP (1 Hz)
============================ */
async function start() {
    try {
        await connectModbus();
    } 
    catch (err) {
    log(`Failed to connect Modbus: ${err.message}`);
        return setTimeout(start, 5000);
    }

    setInterval(async () => {
        const values = await pollDevices();
        console.log("RAW MODBUS VALUES:", values);
        const payload = {
        benchId: BENCH_ID,
        timestamp: Date.now(),
            values,
        };
        if (socket.connected) {
            socket.emit("bench:data", payload);
        }
        log(`Sent data: ${JSON.stringify(payload.values)}`);
    }, 1000);
}
start();

