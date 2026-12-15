const PEOPLE = 100;
const START = 100;

const dollars = new Array(PEOPLE).fill(START);
let totalSteps = 0;
let playing = false;
let frameId = null;
let selected = null; // index of the person being followed, or null

// Every person keeps the same colour for the whole run. Hues are spread with the
// golden angle so neighbouring people get clearly different colours.
const COLORS = Array.from({ length: PEOPLE }, (_, i) => {
    const hue = (i * 137.508) % 360;
    const light = [42, 55, 66][i % 3];
    return `hsl(${hue.toFixed(1)} 72% ${light}%)`;
});

// Rectangles drawn on each canvas, used to find the person under the mouse.
const hitRects = { dollarsCanvas: [], histCanvas: [] };

const $ = (id) => document.getElementById(id);

// One step: a random giver hands $1 to a different random receiver,
// if the giver has any money.
const transaction = () => {
    const giver = Math.floor(Math.random() * PEOPLE);
    let receiver = Math.floor(Math.random() * (PEOPLE - 1));
    if (receiver >= giver) receiver++;
    if (dollars[giver] > 0) {
        dollars[giver]--;
        dollars[receiver]++;
    }
    totalSteps++;
};

const runSteps = (n) => {
    for (let i = 0; i < n; i++) transaction();
};

// Reads a positive integer from an input; shows an error and returns null otherwise.
const readPositiveInt = (id, name) => {
    const raw = $(id).value.trim();
    const value = Number(raw);
    if (raw === "" || !Number.isInteger(value) || value < 1) {
        setStatus(`${name} must be a whole number of at least 1.`, true);
        $(id).focus();
        return null;
    }
    return value;
};

const setStatus = (message, isError = false) => {
    const status = $("status");
    status.textContent = message;
    status.classList.toggle("error", isError);
    status.hidden = message === "";
};

// Rounds a maximum up to a "nice" value that splits into about `ticks` steps.
const niceScale = (max, ticks = 5) => {
    const raw = Math.max(max, 1) / ticks;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    return { step, max: Math.ceil(max / step) * step || step };
};

// Sizes the canvas backing store to its displayed width and the device pixel ratio.
const prepareCanvas = (canvas) => {
    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth;
    const cssHeight = Number(canvas.getAttribute("height"));
    if (!canvas.dataset.cssHeight) canvas.dataset.cssHeight = cssHeight;
    const h = Number(canvas.dataset.cssHeight);
    canvas.style.height = h + "px";
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, h);
    return { ctx, width: cssWidth, height: h };
};

const PAD = { left: 48, right: 12, top: 12, bottom: 42 };

const drawAxes = (ctx, width, height, yScale, xLabel, yLabel) => {
    const plotW = width - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= yScale.max; v += yScale.step) {
        const y = PAD.top + plotH - (v / yScale.max) * plotH;
        ctx.strokeStyle = v === 0 ? "#93c5fd" : "#e2ecfb";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD.left, Math.round(y) + 0.5);
        ctx.lineTo(PAD.left + plotW, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.fillStyle = "#64748b";
        ctx.fillText(String(v), PAD.left - 6, y);
    }
    ctx.fillStyle = "#334155";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(xLabel, PAD.left + plotW / 2, height - 2);
    ctx.save();
    ctx.translate(12, PAD.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = "middle";
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
    return { plotW, plotH };
};

const drawDollars = () => {
    const { ctx, width, height } = prepareCanvas($("dollarsCanvas"));
    const order = [...Array(PEOPLE).keys()];
    if ($("chkSorted").checked) order.sort((a, b) => dollars[b] - dollars[a] || a - b);
    const yScale = niceScale(Math.max(...dollars));
    const { plotW, plotH } = drawAxes(ctx, width, height, yScale, "Person", "Dollars");

    const barW = plotW / PEOPLE;
    const gap = barW > 4 ? 1 : 0;
    const rects = [];
    order.forEach((person, i) => {
        const h = (dollars[person] / yScale.max) * plotH;
        const rect = { x: PAD.left + i * barW + gap / 2, y: PAD.top + plotH - h, w: barW - gap, h, person };
        // The hit area covers the full column so people with $0 can still be picked.
        rects.push({ ...rect, y: PAD.top, h: plotH });
        ctx.globalAlpha = selected === null || selected === person ? 1 : 0.18;
        ctx.fillStyle = COLORS[person];
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    });
    ctx.globalAlpha = 1;
    hitRects.dollarsCanvas = rects;

    if (selected !== null) {
        const i = order.indexOf(selected);
        const h = (dollars[selected] / yScale.max) * plotH;
        ctx.strokeStyle = "#0b1530";
        ctx.lineWidth = 2;
        ctx.strokeRect(PAD.left + i * barW, PAD.top + plotH - h, barW, h);
        ctx.lineWidth = 1;
    }

    // Line showing the starting amount, for reference.
    const startY = PAD.top + plotH - (START / yScale.max) * plotH;
    ctx.strokeStyle = "#1e3a8a";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(PAD.left, startY);
    ctx.lineTo(PAD.left + plotW, startY);
    ctx.stroke();
    ctx.setLineDash([]);
};

const drawHistogram = () => {
    const { ctx, width, height } = prepareCanvas($("histCanvas"));
    const maxValue = Math.max(...dollars);
    const binW = niceScale(Math.max(maxValue, 2 * START), 30).step;
    const bins = Math.floor(maxValue / binW) + 1;
    const xMax = Math.max(bins * binW, 3 * START);
    const counts = new Array(Math.ceil(xMax / binW)).fill(0);
    dollars.forEach((v) => counts[Math.floor(v / binW)]++);

    // Expected count per bin under an exponential distribution with mean START.
    const expected = (x0) => PEOPLE * (Math.exp(-x0 / START) - Math.exp(-(x0 + binW) / START));

    const yScale = niceScale(Math.max(...counts, expected(0)));
    const { plotW, plotH } = drawAxes(ctx, width, height, yScale, "Dollars held", "People");
    const xPos = (x) => PAD.left + (x / xMax) * plotW;
    const yPos = (c) => PAD.top + plotH - (c / yScale.max) * plotH;

    // Stack the people in each bin, poorest at the bottom, one coloured block each.
    const members = counts.map(() => []);
    dollars.forEach((v, person) => members[Math.floor(v / binW)].push(person));
    const unitH = plotH / yScale.max;
    const sep = unitH >= 4 ? 1 : 0;
    const rects = [];
    members.forEach((people, i) => {
        people.sort((a, b) => dollars[a] - dollars[b] || a - b);
        const x0 = xPos(i * binW) + 1;
        const w = xPos((i + 1) * binW) - 1 - x0;
        people.forEach((person, k) => {
            const rect = { x: x0, y: yPos(k + 1), w, h: unitH, person };
            rects.push(rect);
            ctx.globalAlpha = selected === null || selected === person ? 1 : 0.18;
            ctx.fillStyle = COLORS[person];
            ctx.fillRect(rect.x, rect.y + sep, rect.w, rect.h - sep);
        });
    });
    ctx.globalAlpha = 1;
    hitRects.histCanvas = rects;

    const sel = rects.find((r) => r.person === selected);
    if (sel) {
        ctx.strokeStyle = "#0b1530";
        ctx.lineWidth = 2;
        ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
        ctx.lineWidth = 1;
    }

    ctx.strokeStyle = "#1e3a8a";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    counts.forEach((_, i) => {
        const x = xPos((i + 0.5) * binW);
        const y = yPos(expected(i * binW));
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;

    // x-axis tick labels
    const xScale = niceScale(xMax, 6);
    ctx.fillStyle = "#64748b";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let v = 0; v <= xMax; v += xScale.step) {
        ctx.fillText(String(v), xPos(v), PAD.top + plotH + 4);
    }
};

const gini = (sortedAsc) => {
    const n = sortedAsc.length;
    const total = sortedAsc.reduce((a, b) => a + b, 0);
    if (total === 0) return 0;
    const weighted = sortedAsc.reduce((acc, v, i) => acc + (i + 1) * v, 0);
    return (2 * weighted) / (n * total) - (n + 1) / n;
};

const updateStats = () => {
    const sorted = [...dollars].sort((a, b) => a - b);
    const mid = PEOPLE / 2;
    const median = PEOPLE % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
    $("statSteps").textContent = totalSteps.toLocaleString();
    $("statMin").textContent = "$" + sorted[0];
    $("statMedian").textContent = "$" + median;
    $("statMax").textContent = "$" + sorted[PEOPLE - 1];
    $("statBroke").textContent = sorted.filter((v) => v === 0).length;
    $("statGini").textContent = gini(sorted).toFixed(3);
};

const printDollars = () => {
    $("txtOutput").value = dollars.join(", ");
};

const rankOf = (person) => 1 + dollars.filter((v, j) => v > dollars[person] || (v === dollars[person] && j < person)).length;

const updateFollow = () => {
    const box = $("follow");
    if (selected === null) {
        box.innerHTML = "Hover a bar to see who it is. Click a person to follow them; click again to stop.";
        return;
    }
    box.innerHTML = `<span class="swatch" style="background:${COLORS[selected]}"></span>` +
        `Following <strong>person #${selected + 1}</strong>: <strong>$${dollars[selected]}</strong>, ` +
        `rank <strong>${rankOf(selected)}</strong> of ${PEOPLE} (1 = richest).`;
};

const drawCharts = () => {
    drawDollars();
    drawHistogram();
    updateFollow();
};

const render = () => {
    drawCharts();
    updateStats();
    printDollars();
};

// Tooltip and click-to-follow on both charts.
const personAt = (canvas, event) => {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const hit = hitRects[canvas.id].find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    return hit ? hit.person : null;
};

const attachPointer = (canvas) => {
    const tip = $("tooltip");
    canvas.addEventListener("mousemove", (event) => {
        const person = personAt(canvas, event);
        canvas.style.cursor = person === null ? "default" : "pointer";
        if (person === null) {
            tip.hidden = true;
            return;
        }
        tip.innerHTML = `<span class="swatch" style="background:${COLORS[person]}"></span>` +
            `Person #${person + 1}: <strong>$${dollars[person]}</strong> (rank ${rankOf(person)})`;
        tip.hidden = false;
        const pad = 14;
        const left = Math.min(event.clientX + pad, window.innerWidth - tip.offsetWidth - 8);
        tip.style.left = left + "px";
        tip.style.top = event.clientY + pad + "px";
    });
    canvas.addEventListener("mouseleave", () => (tip.hidden = true));
    canvas.addEventListener("click", (event) => {
        const person = personAt(canvas, event);
        selected = person === null || person === selected ? null : person;
        drawCharts();
    });
};

const simulate = () => {
    const steps = readPositiveInt("txtStep", "Steps per run");
    if (steps === null) return;
    setStatus("");
    runSteps(steps);
    render();
};

const frame = () => {
    const speed = readPositiveInt("txtSpeed", "Steps per frame");
    if (speed === null) {
        stop();
        return;
    }
    runSteps(speed);
    render();
    frameId = requestAnimationFrame(frame);
};

const play = () => {
    if (readPositiveInt("txtSpeed", "Steps per frame") === null) return;
    setStatus("");
    playing = true;
    $("btnPlay").textContent = "Pause";
    $("btnSimulate").disabled = true;
    frameId = requestAnimationFrame(frame);
};

const stop = () => {
    playing = false;
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    $("btnPlay").textContent = "Play";
    $("btnSimulate").disabled = false;
};

const reset = () => {
    stop();
    dollars.fill(START);
    totalSteps = 0;
    setStatus("");
    render();
};

const init = () => {
    $("btnSimulate").addEventListener("click", simulate);
    $("btnPlay").addEventListener("click", () => (playing ? stop() : play()));
    $("btnReset").addEventListener("click", reset);
    $("chkSorted").addEventListener("change", drawCharts);
    attachPointer($("dollarsCanvas"));
    attachPointer($("histCanvas"));
    window.addEventListener("resize", drawCharts);
    setStatus("");
    render();
};

init();
