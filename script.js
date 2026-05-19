const cellCanvas = document.getElementById("cellCanvas");
const cellCtx = cellCanvas.getContext("2d");
const hysteresisCanvas = document.getElementById("hysteresisCanvas");
const hysteresisCtx = hysteresisCanvas.getContext("2d");

const storedBitEl = document.getElementById("storedBit");
const stateTextEl = document.getElementById("stateText");
const polValueEl = document.getElementById("polValue");
const voltageValueEl = document.getElementById("voltageValue");
const readSignalEl = document.getElementById("readSignal");
const sliderTextEl = document.getElementById("sliderText");
const voltageSlider = document.getElementById("voltageSlider");
const logList = document.getElementById("logList");
const dataInputEl = document.getElementById("dataInput");
const detectedTypeEl = document.getElementById("detectedType");
const binaryOutputEl = document.getElementById("binaryOutput");
const memoryStripEl = document.getElementById("memoryStrip");

const coerciveVoltage = 2.1;
const remanentPolarization = 1;
let polarization = 1;
let appliedVoltage = 0;
let targetPolarization = 1;
let readPulse = 0;
let animationTime = 0;
let lastTimestamp = 0;
let memoryCells = [];
let activeCellIndex = 0;
let writeTimer = null;
let settleTimer = null;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function addLog(message) {
  const item = document.createElement("li");
  item.textContent = message;
  logList.prepend(item);

  while (logList.children.length > 8) {
    logList.removeChild(logList.lastElementChild);
  }
}

function byteString(value) {
  return value.toString(2).padStart(8, "0");
}

function detectInput(rawValue = dataInputEl.value) {
  const raw = rawValue.trim();
  const compact = raw.replace(/\s+/g, "");

  if (!raw) {
    return { error: "Enter text, an integer, or bits." };
  }

  if (/^[01]+$/.test(compact)) {
    return {
      bits: compact,
      label: `${compact.length} raw bit${compact.length === 1 ? "" : "s"}`,
      type: "Bits"
    };
  }

  if (/^\d+$/.test(raw)) {
    const number = Number.parseInt(raw, 10);
    return { bits: number.toString(2), label: `integer ${number}`, type: "Integer" };
  }

  const bits = Array.from(raw)
    .map((char) => byteString(char.charCodeAt(0)))
    .join("");
  return { bits, label: `text "${raw}"`, type: "Text" };
}

function formatBinary(bits) {
  return bits.match(/.{1,8}/g)?.join(" ") || bits;
}

function makeCell(bit) {
  const numericBit = Number(bit);
  return {
    bit: numericBit,
    polarization: numericBit === 1 ? remanentPolarization : -remanentPolarization,
    target: numericBit === 1 ? remanentPolarization : -remanentPolarization
  };
}

function renderMemoryStrip() {
  memoryStripEl.innerHTML = "";
  memoryCells.forEach((cell, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `memory-cell ${cell.bit === 0 ? "zero" : ""} ${index === activeCellIndex ? "active" : ""}`;
    item.textContent = cell.bit;
    item.title = `Cell ${index + 1}: polarization ${cell.polarization >= 0 ? "up" : "down"}`;
    item.dataset.index = String(index);
    memoryStripEl.appendChild(item);
  });
}

function activeCell() {
  return memoryCells[activeCellIndex] || memoryCells[0];
}

function setActiveCell(index) {
  if (memoryCells.length === 0) return;
  activeCellIndex = clamp(index, 0, memoryCells.length - 1);
  const cell = activeCell();
  polarization = cell.polarization;
  targetPolarization = cell.target;
  appliedVoltage = 0;
  updateText();
  renderMemoryStrip();
}

function setVoltage(voltage, source = "manual") {
  appliedVoltage = clamp(voltage, -5, 5);
  voltageSlider.value = appliedVoltage.toFixed(1);
  sliderTextEl.textContent = `${appliedVoltage.toFixed(1)} V`;

  const cell = activeCell();
  if (!cell) return;

  if (appliedVoltage >= coerciveVoltage) {
    cell.bit = 1;
    cell.target = remanentPolarization;
    targetPolarization = remanentPolarization;
    if (source !== "silent") addLog("Positive write pulse switches domains upward, storing bit 1.");
  } else if (appliedVoltage <= -coerciveVoltage) {
    cell.bit = 0;
    cell.target = -remanentPolarization;
    targetPolarization = -remanentPolarization;
    if (source !== "silent") addLog("Negative write pulse switches domains downward, storing bit 0.");
  }

  updateText();
  renderMemoryStrip();
}

function settleVoltage(delay = 760) {
  window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => {
    setVoltage(0, "silent");
  }, delay);
}

function writeBit(bit) {
  window.clearInterval(writeTimer);
  readSignalEl.textContent = "Writing";
  setVoltage(bit === 1 ? 4.2 : -4.2);
  addLog(`Write ${bit}: the electric field changes the ferroelectric polarization.`);
  settleVoltage(880);

  window.setTimeout(() => {
    readSignalEl.textContent = "Stored";
    addLog("Voltage removed; polarization remains because the material is ferroelectric.");
  }, 920);
}

function writeEncodedInput() {
  const encoded = detectInput();
  if (encoded.error) {
    readSignalEl.textContent = "Input error";
    addLog(encoded.error);
    return;
  }

  window.clearInterval(writeTimer);
  window.clearTimeout(settleTimer);

  const bits = encoded.bits.slice(0, 64);
  memoryCells = bits.split("").map((bit) => ({
    bit: Number(bit),
    polarization: 0,
    target: bit === "1" ? remanentPolarization : -remanentPolarization
  }));

  binaryOutputEl.textContent = formatBinary(bits);
  detectedTypeEl.textContent = `Detected input: ${encoded.type}`;
  activeCellIndex = 0;
  readPulse = 0;
  readSignalEl.textContent = "Writing data";
  addLog(`Converted ${encoded.label} into ${bits.length} FeRAM cell${bits.length === 1 ? "" : "s"}.`);
  renderMemoryStrip();

  let index = 0;
  const writeNext = () => {
    if (index > 0 && memoryCells[index - 1]) {
      memoryCells[index - 1].polarization = memoryCells[index - 1].target;
    }

    if (index >= memoryCells.length) {
      setVoltage(0, "silent");
      readSignalEl.textContent = "Data stored";
      addLog("All cells written; each layer now holds its bit by remanent polarization.");
      return;
    }

    setActiveCell(index);
    const bit = memoryCells[index].bit;
    setVoltage(bit === 1 ? 4.2 : -4.2, "silent");
    readSignalEl.textContent = `Writing cell ${index + 1}`;
    addLog(`Cell ${index + 1}: bit ${bit} sets polarization ${bit === 1 ? "up" : "down"}.`);
    index += 1;
  };

  writeNext();
  writeTimer = window.setInterval(() => {
    if (index >= memoryCells.length) {
      window.clearInterval(writeTimer);
      writeNext();
    } else {
      writeNext();
    }
  }, 620);
}

function readCell() {
  const bit = polarization >= 0 ? 1 : 0;
  readPulse = bit === 1 ? 1 : -1;
  readSignalEl.textContent = bit === 1 ? "High pulse: 1" : "Low pulse: 0";
  addLog(`Read cell ${activeCellIndex + 1}: sense amplifier detects bit ${bit}.`);

  window.setTimeout(() => {
    readPulse = 0;
    readSignalEl.textContent = "Ready";
  }, 1000);
}

function updateDetectedPreview() {
  const encoded = detectInput();
  detectedTypeEl.textContent = encoded.error ? "Detected input: Waiting" : `Detected input: ${encoded.type}`;
}

function resetSimulation() {
  window.clearInterval(writeTimer);
  window.clearTimeout(settleTimer);
  dataInputEl.value = "Hi";
  const bits = "0100100001101001";
  memoryCells = bits.split("").map(makeCell);
  activeCellIndex = 0;
  polarization = memoryCells[0].polarization;
  targetPolarization = memoryCells[0].target;
  readPulse = 0;
  binaryOutputEl.textContent = formatBinary(bits);
  detectedTypeEl.textContent = "Detected input: Text";
  setVoltage(0, "silent");
  readSignalEl.textContent = "Waiting";
  logList.innerHTML = "<li>Default text Hi is loaded as binary FeRAM cells.</li>";
  updateText();
  renderMemoryStrip();
}

function updateText() {
  const cell = activeCell();
  if (!cell) return;

  const bit = polarization >= 0 ? 1 : 0;
  storedBitEl.textContent = bit;
  stateTextEl.textContent = `Cell ${activeCellIndex + 1}: polarization points ${bit === 1 ? "upward" : "downward"}`;
  polValueEl.textContent = `${polarization >= 0 ? "+" : ""}${polarization.toFixed(2)}`;
  voltageValueEl.textContent = `${appliedVoltage.toFixed(1)} V`;
  cell.polarization = polarization;
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function arrow(ctx, x, y, length, direction, color) {
  const endY = y - direction * length;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, endY);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, endY);
  ctx.lineTo(x - 9, endY + direction * 18);
  ctx.lineTo(x + 9, endY + direction * 18);
  ctx.closePath();
  ctx.fill();
}

function drawCell() {
  const ctx = cellCtx;
  const width = cellCanvas.width;
  const height = cellCanvas.height;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#f9fbfd";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "#c7d1df";
  ctx.lineWidth = 2;
  for (let x = 40; x < width; x += 52) {
    ctx.beginPath();
    ctx.moveTo(x, 28);
    ctx.lineTo(x, height - 28);
    ctx.stroke();
  }

  ctx.fillStyle = "#17212f";
  ctx.font = "700 18px Inter, sans-serif";
  ctx.fillText("Bit Line", 104, 58);
  ctx.fillText("Word Line", 408, 382);
  ctx.fillText("Sense Amplifier", 590, 94);
  ctx.fillText(`Active FeRAM Cell ${activeCellIndex + 1}`, 328, 126);

  ctx.strokeStyle = "#17212f";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(140, 82);
  ctx.lineTo(140, 350);
  ctx.stroke();

  ctx.strokeStyle = "#d97706";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(140, 238);
  ctx.lineTo(356, 238);
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 5;
  drawRoundedRect(ctx, 340, 152, 150, 160, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e8f4f2";
  ctx.fillRect(360, 176, 110, 22);
  ctx.fillRect(360, 262, 110, 22);
  ctx.fillStyle = "#0f766e";
  ctx.fillRect(360, 214, 110, 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 13px Inter, sans-serif";
  ctx.fillText("Ferroelectric", 374, 236);

  const arrowColor = polarization >= 0 ? "#0f766e" : "#b42318";
  const direction = Math.sign(polarization) || 1;
  for (let x = 382; x <= 448; x += 28) {
    arrow(ctx, x, 252, 46 * Math.abs(polarization), direction, arrowColor);
  }

  ctx.fillStyle = arrowColor;
  ctx.font = "800 18px Inter, sans-serif";
  ctx.fillText(polarization >= 0 ? "Bit 1: domains up" : "Bit 0: domains down", 335, 340);

  ctx.fillStyle = "#17212f";
  ctx.font = "700 16px Inter, sans-serif";
  ctx.fillText("Access Transistor", 270, 382);
  ctx.strokeStyle = "#17212f";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(280, 350);
  ctx.lineTo(420, 350);
  ctx.stroke();
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(326, 330);
  ctx.lineTo(376, 330);
  ctx.stroke();

  ctx.strokeStyle = "#17212f";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(490, 238);
  ctx.lineTo(630, 238);
  ctx.lineTo(630, 132);
  ctx.stroke();

  drawRoundedRect(ctx, 570, 80, 178, 74, 8);
  ctx.fillStyle = readPulse === 0 ? "#ffffff" : readPulse > 0 ? "#e8f4f2" : "#fff1f0";
  ctx.strokeStyle = readPulse === 0 ? "#c7d1df" : readPulse > 0 ? "#0f766e" : "#b42318";
  ctx.lineWidth = 3;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#17212f";
  ctx.font = "700 15px Inter, sans-serif";
  ctx.fillText(readPulse === 0 ? "idle" : readPulse > 0 ? "detects 1" : "detects 0", 620, 122);

  if (Math.abs(appliedVoltage) > 0.05) {
    const pulseColor = appliedVoltage > 0 ? "#0f766e" : "#b42318";
    ctx.strokeStyle = pulseColor;
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 9]);
    ctx.beginPath();
    ctx.arc(140, 238, 48 + Math.sin(animationTime * 6) * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = pulseColor;
    ctx.font = "800 18px Inter, sans-serif";
    ctx.fillText(`${appliedVoltage.toFixed(1)} V`, 82, 220);
  }
}

function drawHysteresis() {
  const ctx = hysteresisCtx;
  const width = hysteresisCanvas.width;
  const height = hysteresisCanvas.height;
  const pad = 54;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const x0 = pad;
  const y0 = height - pad;
  const graphW = width - pad * 2;
  const graphH = height - pad * 2;
  const mapX = (v) => x0 + ((v + 5) / 10) * graphW;
  const mapY = (p) => y0 - ((p + 1.25) / 2.5) * graphH;

  ctx.strokeStyle = "#d8dee8";
  ctx.lineWidth = 1;
  for (let v = -4; v <= 4; v += 2) {
    ctx.beginPath();
    ctx.moveTo(mapX(v), pad);
    ctx.lineTo(mapX(v), y0);
    ctx.stroke();
  }
  for (let p = -1; p <= 1; p += 0.5) {
    ctx.beginPath();
    ctx.moveTo(x0, mapY(p));
    ctx.lineTo(width - pad, mapY(p));
    ctx.stroke();
  }

  ctx.strokeStyle = "#17212f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, mapY(0));
  ctx.lineTo(width - pad, mapY(0));
  ctx.moveTo(mapX(0), pad);
  ctx.lineTo(mapX(0), y0);
  ctx.stroke();

  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let i = 0; i <= 160; i += 1) {
    const v = -5 + (i / 160) * 10;
    const p = Math.tanh((v - coerciveVoltage) * 1.2);
    i === 0 ? ctx.moveTo(mapX(v), mapY(p)) : ctx.lineTo(mapX(v), mapY(p));
  }
  for (let i = 0; i <= 160; i += 1) {
    const v = 5 - (i / 160) * 10;
    const p = Math.tanh((v + coerciveVoltage) * 1.2);
    ctx.lineTo(mapX(v), mapY(p));
  }
  ctx.stroke();

  ctx.fillStyle = "#b42318";
  ctx.beginPath();
  ctx.arc(mapX(appliedVoltage), mapY(polarization), 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#17212f";
  ctx.font = "700 15px Inter, sans-serif";
  ctx.fillText("Polarization", 18, 28);
  ctx.fillText("Voltage", width - 112, height - 18);
  ctx.fillText("+Ps", width - pad + 10, mapY(1) + 5);
  ctx.fillText("-Ps", width - pad + 10, mapY(-1) + 5);
  ctx.fillText("-Vc", mapX(-coerciveVoltage) - 16, y0 + 28);
  ctx.fillText("+Vc", mapX(coerciveVoltage) - 16, y0 + 28);
}

function animate(timestamp) {
  const delta = Math.min(0.04, (timestamp - lastTimestamp) / 1000 || 0.016);
  lastTimestamp = timestamp;
  animationTime += delta;
  polarization += (targetPolarization - polarization) * (1 - Math.pow(0.025, delta));

  updateText();
  drawCell();
  drawHysteresis();
  requestAnimationFrame(animate);
}

document.getElementById("writeOneBtn").addEventListener("click", () => writeBit(1));
document.getElementById("writeZeroBtn").addEventListener("click", () => writeBit(0));
document.getElementById("readBtn").addEventListener("click", readCell);
document.getElementById("resetBtn").addEventListener("click", resetSimulation);
document.getElementById("encodeBtn").addEventListener("click", writeEncodedInput);
voltageSlider.addEventListener("input", (event) => setVoltage(Number(event.target.value)));
dataInputEl.addEventListener("input", updateDetectedPreview);
memoryStripEl.addEventListener("click", (event) => {
  const button = event.target.closest(".memory-cell");
  if (!button) return;
  setActiveCell(Number(button.dataset.index));
});

resetSimulation();
requestAnimationFrame(animate);
