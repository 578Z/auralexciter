// 文件名: frontend/src/visualizer.js
console.log("--- visualizer.js vFINAL_RESET LOADED ---");

const state = {
    contexts: {},
    elements: {},
    minFreq: 20,
    maxFreq: 22050,
};

const chartConfigs = {
    fft: { xAxisPadding: 15 },
    magnitude: { yMin: -48, yMax: 12, ySteps: 5, lineColor: '#e5c07b', xAxisPadding: 15 },
    phase: { yMin: -180, yMax: 180, ySteps: 4, lineColor: '#61afef', xAxisPadding: 15 },
    groupDelay: { yMin: 0, yMax: 1, ySteps: 5, unit: 'ms', lineColor: '#c678dd', xAxisPadding: 15 }
};

const analysisFreqs = new Float32Array(512);
const phaseResponseUnwrapped = new Float32Array(analysisFreqs.length);

export function init(domElements) {
    state.elements = domElements;
    for (const key in state.elements) {
        if (key.endsWith('Canvas') && state.elements[key]) {
            let ctxKey;
            switch (key) {
                case 'magnitudeCanvas': ctxKey = 'magCtx'; break;
                case 'groupDelayCanvas': ctxKey = 'gdCtx'; break;
                case 'functionCanvas':
                    ctxKey = 'functionCtx';
                    // 设置 functionCanvas 固定像素尺寸
                    state.elements[key].width = 320;
                    state.elements[key].height = 320;
                    break;
                default: ctxKey = key.replace('Canvas', 'Ctx');
            }
            const canvas = state.elements[key];
            if (canvas instanceof HTMLCanvasElement) {
                state.contexts[ctxKey] = canvas.getContext('2d');
                if (!state.contexts[ctxKey]) {
                    console.error(`[visualizer.init] getContext('2d') failed for`, key, canvas);
                }
            } else {
                console.error(`[visualizer.init] Element with key '${key}' is not a canvas!`, canvas);
            }
        }
    }
    // 输出所有 context 初始化结果
    console.log('[visualizer.init] state.contexts:', state.contexts);
}

export function setMaxFrequency(newMaxFreq) { state.maxFreq = newMaxFreq; }

export function updateAnalysisFrequencies() {
    const logMin = Math.log(state.minFreq);
    const logMax = Math.log(state.maxFreq);
    const logRange = logMax - logMin;
    for (let i = 0; i < analysisFreqs.length; i++) {
        analysisFreqs[i] = Math.exp(logMin + logRange * (i / (analysisFreqs.length - 1)));
    }
}

export function resizeAllCanvases() {
    for (const key in state.elements) {
        if (key.endsWith('Canvas') && state.elements[key]) {
            if (key === 'functionCanvas') continue; // 跳过映射图
            const canvas = state.elements[key];
            if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
                canvas.width = canvas.clientWidth;
                canvas.height = canvas.clientHeight;
            }
        }
    }
}

export function drawFunctionPlot(funcName, funcObject) {
    const { functionCanvas, functionNameDisplay } = state.elements;
    if (!functionCanvas || !functionNameDisplay) return;
    const { functionCtx } = state.contexts;
    const w = functionCanvas.width, h = functionCanvas.height;
    functionCtx.clearRect(0, 0, w, h);
    functionCtx.strokeStyle = '#555'; functionCtx.lineWidth = 0.5;
    functionCtx.beginPath(); functionCtx.moveTo(0, h / 2); functionCtx.lineTo(w, h / 2); functionCtx.stroke();
    functionCtx.beginPath(); functionCtx.moveTo(w / 2, 0); functionCtx.lineTo(w / 2, h); functionCtx.stroke();
    functionCtx.strokeStyle = '#e5c07b'; functionCtx.lineWidth = 2;
    functionCtx.beginPath();
    for (let i = 0; i <= w; i++) {
        const x_in = (i / w) * 2 - 1; // x范围[-1,1]
        let y_out = funcObject(x_in);
        // NaN检查和范围裁剪
        if (isNaN(y_out) || !isFinite(y_out)) continue;
        y_out = Math.max(-1, Math.min(1, y_out)); // y范围[-1,1]
        const canvasX = i;
        const canvasY = h - ((y_out + 1) / 2) * h;
        if (i === 0) {
            functionCtx.moveTo(canvasX, canvasY);
        } else {
            functionCtx.lineTo(canvasX, canvasY);
        }
    }
    functionCtx.stroke();
    functionNameDisplay.textContent = funcName;
}

export function drawFFT(frequencyDataA, frequencyDataB) {
    const { fftCanvas } = state.elements;
    if (!fftCanvas) return;
    const { fftCtx } = state.contexts;
    const bufferLength = frequencyDataA.length;
    const config = chartConfigs.fft;
    drawGrid(fftCanvas, config);
    const h = fftCanvas.height;
    // 曲线点坐标
    const pointsA = [], pointsB = [];
    for (let i = 0; i < bufferLength; i++) {
        const freq = i * (state.maxFreq / bufferLength);
        const x = freqToX(freq, fftCanvas, config);
        const valA = frequencyDataA[i] / 255.0;
        const valB = frequencyDataB[i] / 255.0;
        const yA = (1 - valA) * h;
        const yB = (1 - valB) * h;
        pointsA.push({x, y: yA});
        pointsB.push({x, y: yB});
    }
    // 填充差值区域
    fftCtx.save();
    for (let i = 0; i < bufferLength - 1; i++) {
        const a1 = pointsA[i], a2 = pointsA[i+1];
        const b1 = pointsB[i], b2 = pointsB[i+1];
        // 判断区间内 A/B 大小
        if (b1.y < a1.y && b2.y < a2.y) {
            // B > A，填充 B 曲线颜色
            fftCtx.beginPath();
            fftCtx.moveTo(a1.x, a1.y);
            fftCtx.lineTo(a2.x, a2.y);
            fftCtx.lineTo(b2.x, b2.y);
            fftCtx.lineTo(b1.x, b1.y);
            fftCtx.closePath();
            fftCtx.fillStyle = 'rgba(97, 175, 239, 0.3)';
            fftCtx.fill();
        } else if (a1.y < b1.y && a2.y < b2.y) {
            // A > B，填充 A 曲线颜色
            fftCtx.beginPath();
            fftCtx.moveTo(b1.x, b1.y);
            fftCtx.lineTo(b2.x, b2.y);
            fftCtx.lineTo(a2.x, a2.y);
            fftCtx.lineTo(a1.x, a1.y);
            fftCtx.closePath();
            fftCtx.fillStyle = 'rgba(224, 108, 117, 0.3)';
            fftCtx.fill();
        }
    }
    fftCtx.restore();
    // 绘制 A 曲线
    fftCtx.beginPath();
    for (let i = 0; i < pointsA.length; i++) {
        if (i === 0) fftCtx.moveTo(pointsA[i].x, pointsA[i].y);
        else fftCtx.lineTo(pointsA[i].x, pointsA[i].y);
    }
    fftCtx.strokeStyle = 'rgba(224, 108, 117, 1)';
    fftCtx.lineWidth = 2;
    fftCtx.stroke();
    // 绘制 B 曲线
    fftCtx.beginPath();
    for (let i = 0; i < pointsB.length; i++) {
        if (i === 0) fftCtx.moveTo(pointsB[i].x, pointsB[i].y);
        else fftCtx.lineTo(pointsB[i].x, pointsB[i].y);
    }
    fftCtx.strokeStyle = 'rgba(97, 175, 239, 1)';
    fftCtx.lineWidth = 2;
    fftCtx.stroke();
}

export function drawRMS(timeDomainData) {
    const { rmsCanvas, rmsDisplay } = state.elements;
    if (!rmsCanvas || !rmsDisplay) return;
    const { rmsCtx } = state.contexts;
    rmsCtx.fillStyle = 'rgb(20, 20, 20)';
    rmsCtx.fillRect(0, 0, rmsCanvas.width, rmsCanvas.height);
    let sumSquares = 0.0;
    for (const sample of timeDomainData) {
        const normSample = (sample / 128.0) - 1.0;
        sumSquares += normSample * normSample;
    }
    const rms = Math.sqrt(sumSquares / timeDomainData.length);
    const dbfs = 20 * Math.log10(rms);
    rmsDisplay.textContent = (dbfs > -Infinity ? dbfs.toFixed(1) : "-∞") + " dBFS";
    const dbMin = -60;
    const barHeightRms = ((Math.max(dbMin, dbfs) - dbMin) / -dbMin) * rmsCanvas.height;
    const gradient = rmsCtx.createLinearGradient(0, rmsCanvas.height, 0, 0);
    gradient.addColorStop(0, '#1DB954'); gradient.addColorStop(0.8, '#e5c07b'); gradient.addColorStop(1, '#e06c75');
    rmsCtx.fillStyle = gradient;
    if (barHeightRms > 0) {
        rmsCtx.fillRect(0, rmsCanvas.height - barHeightRms, rmsCanvas.width, barHeightRms);
    }
}

export function drawMagnitudeResponse(magnitude) {
    const { magnitudeCanvas } = state.elements;
    if (!magnitudeCanvas) {
        console.error('[drawMagnitudeResponse] magnitudeCanvas is null or undefined!');
        return;
    }
    const { magCtx } = state.contexts;
    if (!magCtx) {
        console.error('[drawMagnitudeResponse] magCtx is undefined! magnitudeCanvas:', magnitudeCanvas);
        return;
    }
    const h = magnitudeCanvas.height;
    const config = chartConfigs.magnitude;
    const yRange = config.yMax - config.yMin;
    drawGrid(magnitudeCanvas, config);
    magCtx.strokeStyle = config.lineColor;
    magCtx.lineWidth = 2;
    magCtx.beginPath();
    for (let i = 0; i < magnitude.length; i++) {
        const x = freqToX(analysisFreqs[i], magnitudeCanvas, config);
        let db = 20 * Math.log10(magnitude[i]);
        if (!isFinite(db)) db = config.yMin;
        db = Math.max(config.yMin, Math.min(config.yMax, db));
        const y = h - ((db - config.yMin) / yRange) * h;
        if (i === 0) magCtx.moveTo(x, y);
        else magCtx.lineTo(x, y);
    }
    magCtx.stroke();
    console.log('magCtx:', magCtx, 'magnitudeCanvas:', magnitudeCanvas);
}

export function drawPhaseResponse(phase) {
    const { phaseCanvas } = state.elements;
    if (!phaseCanvas) return;
    const { phaseCtx } = state.contexts;
    const h = phaseCanvas.height;
    const config = chartConfigs.phase;
    const yRange = config.yMax - config.yMin;
    drawGrid(phaseCanvas, config);
    phaseCtx.strokeStyle = config.lineColor;
    phaseCtx.lineWidth = 2;
    phaseCtx.beginPath();
    for (let i = 0; i < phase.length; i++) {
        const x = freqToX(analysisFreqs[i], phaseCanvas, config);
        const phaseDegrees = phase[i] * 180 / Math.PI;
        const y = h - ((phaseDegrees - config.yMin) / yRange) * h;
        if (i === 0) phaseCtx.moveTo(x, y);
        else phaseCtx.lineTo(x, y);
    }
    phaseCtx.stroke();
}

export function drawGroupDelay(phase) {
    const { groupDelayCanvas } = state.elements;
        if (!groupDelayCanvas) {
            console.error('[drawGroupDelay] groupDelayCanvas is null or undefined!');
            return;
        }
    const { gdCtx } = state.contexts;
        if (!gdCtx) {
            console.error('[drawGroupDelay] gdCtx is undefined! groupDelayCanvas:', groupDelayCanvas);
            return;
        }
    const groupDelayMs = new Float32Array(analysisFreqs.length - 1);
    if (phase.length === 0) return;
    let lastPhase = phase[0];
    phaseResponseUnwrapped[0] = lastPhase;
    for (let i = 1; i < phase.length; i++) {
        let p = phase[i];
        let deltaPhase = p - lastPhase;
        while (deltaPhase <= -Math.PI) deltaPhase += 2 * Math.PI;
        while (deltaPhase > Math.PI) deltaPhase -= 2 * Math.PI;
        phaseResponseUnwrapped[i] = phaseResponseUnwrapped[i - 1] + deltaPhase;
        lastPhase = p;
    }
    for (let i = 0; i < groupDelayMs.length; i++) {
        const deltaPhaseUnwrapped = phaseResponseUnwrapped[i + 1] - phaseResponseUnwrapped[i];
        const deltaOmega = (analysisFreqs[i + 1] - analysisFreqs[i]) * 2 * Math.PI;
        const gd = (deltaOmega === 0) ? 0 : -deltaPhaseUnwrapped / deltaOmega;
        groupDelayMs[i] = Math.max(0, gd * 1000);
    }
    const h = groupDelayCanvas.height;
    const config = chartConfigs.groupDelay;
    const yMax = config.yMax;
    drawGrid(groupDelayCanvas, config);
    gdCtx.strokeStyle = config.lineColor;
    gdCtx.lineWidth = 2;
    gdCtx.beginPath();
    for (let i = 0; i < groupDelayMs.length; i++) {
        const x = freqToX(analysisFreqs[i], groupDelayCanvas, config);
        let y = h - (groupDelayMs[i] / yMax) * h;
        y = Math.max(0, Math.min(h, y));
        if (i === 0) gdCtx.moveTo(x, y);
        else gdCtx.lineTo(x, y);
    }
    gdCtx.stroke();
}

function drawYAxis(axisElement, config) {
    if (!axisElement) return;
    axisElement.innerHTML = '';
    const yRange = config.yMax - config.yMin;
    for (let i = 0; i <= config.ySteps; i++) {
        const label = document.createElement('div');
        const value = config.yMin + (i / config.ySteps) * yRange;
        label.textContent = `${value.toFixed(config.unit === 'ms' ? 1 : 0)}`;
        label.style.top = `${100 - (i / config.ySteps * 100)}%`;
        axisElement.appendChild(label);
    }
}

export function setupAllAxes() {
    const { fftCanvas, fftXAxis, fftYAxis, magnitudeCanvas, magnitudeXAxis, magnitudeYAxis, phaseCanvas, phaseXAxis, phaseYAxis, groupDelayCanvas, gdXAxis, gdYAxis } = state.elements;
    updateFreqAxis(fftXAxis, fftCanvas, chartConfigs.fft);
    updateFreqAxis(magnitudeXAxis, magnitudeCanvas, chartConfigs.magnitude);
    updateFreqAxis(phaseXAxis, phaseCanvas, chartConfigs.phase);
    updateFreqAxis(gdXAxis, groupDelayCanvas, chartConfigs.groupDelay);
    if (fftYAxis) {
        fftYAxis.innerHTML = '';
        for (let db = 0; db >= -100; db -= 20) {
            const label = document.createElement('div');
            label.textContent = `${db}`;
            label.style.top = `${(-db / 100) * 100}%`;
            fftYAxis.appendChild(label);
        }
    }
    drawYAxis(magnitudeYAxis, chartConfigs.magnitude);
    drawYAxis(phaseYAxis, chartConfigs.phase);
    drawYAxis(gdYAxis, chartConfigs.groupDelay);
}

function freqToX(freq, canvas, config) {
    const padding = (config && config.xAxisPadding) ? config.xAxisPadding : 0;
    const plotWidth = canvas.clientWidth - (padding * 2);
    if (freq <= state.minFreq) return padding;
    if (freq > state.maxFreq) return padding + plotWidth;
    const logMin = Math.log10(state.minFreq);
    const logMax = Math.log10(state.maxFreq);
    const logRange = logMax - logMin;
    if (logRange === 0) return padding;
    const positionRatio = (Math.log10(freq) - logMin) / logRange;
    return padding + (positionRatio * plotWidth);
}

function updateFreqAxis(axisElement, canvas, config) {
    if (!axisElement || canvas.clientWidth <= 0) return;
    axisElement.innerHTML = '';
    const potentialPoints = [20, 30, 50, 70, 100, 200, 300, 500, 700, 1000, 2000, 3000, 5000, 7000, 10000, 15000, 20000];
    const minPixelSpacing = 40;
    let lastX = -Infinity;
    potentialPoints.forEach(freq => {
        if (freq < state.minFreq || freq > state.maxFreq) return;
        const x = freqToX(freq, canvas, config);
        if (x - lastX > minPixelSpacing && x < canvas.clientWidth - ((config && config.xAxisPadding) ? config.xAxisPadding : 0)) {
            const label = document.createElement('div');
            label.textContent = freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
            label.style.left = `${x}px`;
            axisElement.appendChild(label);
            lastX = x;
        }
    });
}

function drawGrid(canvas, config) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 5; i++) {
        const y = (i / 5) * h;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    const potentialPoints = [20, 30, 50, 70, 100, 200, 300, 500, 700, 1000, 2000, 3000, 5000, 7000, 10000, 15000, 20000];
    const minPixelSpacing = 40;
    let lastX = -Infinity;
    potentialPoints.forEach(freq => {
        if (freq < state.minFreq || freq > state.maxFreq) return;
        const x = freqToX(freq, canvas, config);
        if (x - lastX > minPixelSpacing) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
            lastX = x;
        }
    });
}

function drawSpectrumLine(dataArray, color, canvas, config) {
    const { fftCtx } = state.contexts;
    const bufferLength = dataArray.length;
    const h = canvas.height;
    fftCtx.lineWidth = 1.5;
    fftCtx.strokeStyle = color;
    fftCtx.beginPath();
    for (let i = 1; i < bufferLength; i++) {
        const freq = i * (state.maxFreq / bufferLength);
        const x = freqToX(freq, canvas, config);
        const v = dataArray[i] / 255.0;
        const y = (1 - v) * h;
        if (i === 1) { fftCtx.moveTo(x, y); }
        else { fftCtx.lineTo(x, y); }
    }
    fftCtx.stroke();
}

// 初始化入口请在 app.js 或主入口文件调用 uiController.initialize()

