// 文件名: frontend/audioEngine.js

const state = {
    audioContext: null,
    analysers: {},
    nodes: {},
    audioBuffer: null,
    sourceNode: null,
    isInitialized: false,
    isPlaying: false,
    isPaused: false,
    startTime: 0,
    pausedAt: 0,
};

const analysisFreqs = new Float32Array(512);
for (let i = 0; i < analysisFreqs.length; i++) {
    analysisFreqs[i] = 20 * Math.pow(1000, i / analysisFreqs.length);
}

/**
 * 测试 mix 节点干/湿信号时间点差异（白噪声法）
 * 输出：干路峰值、湿路峰值、延迟（ms）
 */
/**
 * 测试 mix 节点干/湿信号时间点差异（白噪声法）
 * 输出：干路峰值、湿路峰值、延迟（ms）
 * 用法：
 *   testMixNodeTiming(params, exciterFunc).then(result => {
 *     // result.latencyMs 即延迟值，可用于界面显示
 *   });
 */
async function testMixNodeTiming(params, exciterFunc) {
    if (!state.audioContext) return 0;
    const sampleRate = state.audioContext.sampleRate;
    const offlineCtx = new OfflineAudioContext(2, sampleRate * 0.5, sampleRate);

    // 1. 创建白噪声信号源
    const noiseLength = Math.floor(sampleRate * 0.4); // 0.4秒白噪
    const noiseBuffer = offlineCtx.createBuffer(1, noiseLength, sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) {
        noiseData[i] = (Math.random() * 2 - 1) * 0.7;
    }
    const source = offlineCtx.createBufferSource();
    source.buffer = noiseBuffer;

    // 2. 干路/湿路节点
    const dryGain = offlineCtx.createGain();
    dryGain.gain.value = 1.0;
    const wetGain = offlineCtx.createGain();
    wetGain.gain.value = params ? (params.mixPercent / 100.0) : 1.0;

    // 湿路处理链
    const processorNode = offlineCtx.createScriptProcessor(4096, 1, 1);
    const harmonicGainNode = offlineCtx.createGain();
    harmonicGainNode.gain.value = 1.0;
    processorNode.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        const output = e.outputBuffer.getChannelData(0);
        if (typeof exciterFunc === 'function') {
            for (let i = 0; i < input.length; i++) { output[i] = exciterFunc(input[i]); }
        } else { output.set(input); }
    };

    // 3. 合并到左右声道
    const merger = offlineCtx.createChannelMerger(2);
    merger.connect(offlineCtx.destination);
    // 干路 (左声道): source -> dryGain -> merger[0]
    source.connect(dryGain).connect(merger, 0, 0);
    // 湿路 (右声道): source -> wetGain -> processorNode -> harmonicGainNode -> merger[1]
    source.connect(wetGain).connect(processorNode).connect(harmonicGainNode).connect(merger, 0, 1);

    // 4. 渲染并分析
    source.start(0);
    const renderedBuffer = await offlineCtx.startRendering();
    const dryData = renderedBuffer.getChannelData(0);
    const wetData = renderedBuffer.getChannelData(1);

    // 峰值检测
    function findPeakIndex(arr) {
        let maxVal = -Infinity, maxIdx = 0;
        for (let i = 0; i < arr.length; i++) {
            const val = Math.abs(arr[i]);
            if (val > maxVal) {
                maxVal = val;
                maxIdx = i;
            }
        }
        return maxIdx;
    }
    const dryPeak = findPeakIndex(dryData);
    const wetPeak = findPeakIndex(wetData);
    const totalLatencyInSamples = wetPeak - dryPeak;
    const totalLatencyInMs = Math.round((totalLatencyInSamples / sampleRate) * 1000);
    console.log("--- Mix节点干/湿信号时间点测试（白噪声） ---");
    console.log(`干路峰值: ${dryPeak}, 湿路峰值: ${wetPeak}, 延迟: ${totalLatencyInSamples} samples => ${totalLatencyInMs}ms`);
    console.log("--------------------------------------");
     // 返回 Promise 结果，便于前端界面显示
     return { dryPeak, wetPeak, latencyMs: totalLatencyInMs };
}
export { testMixNodeTiming };

/**
 * 初始化音频引擎，创建AudioContext和分析器。
 */
export function init() {
    state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    state.analysers.analyserA = state.audioContext.createAnalyser();
    state.analysers.analyserB = state.audioContext.createAnalyser();
    state.analysers.analyserA.fftSize = 1024;
    state.analysers.analyserB.fftSize = 1024;
}



// 文件: frontend/audioEngine.js

export function setupAudioGraph() {
    if (state.isInitialized) return;

    const ctx = state.audioContext;
    state.nodes = {
        dryGain: ctx.createGain(), wetGain: ctx.createGain(),
        dryPathDelayNode: ctx.createDelay(0.5), mixBus: ctx.createGain(),
        bpfInlet: ctx.createGain(), bpfBypassGain: ctx.createGain(),
        bpfNode: ctx.createBiquadFilter(), bpfFilterGain: ctx.createGain(),
        bpfJunction: ctx.createGain(),
        apfFilterPathGain: ctx.createGain(), apfModuleBypassGain: ctx.createGain(),
        apfNode1: ctx.createBiquadFilter(), apfNode2: ctx.createBiquadFilter(),
        apfJunction: ctx.createGain(),
        processorNode: ctx.createScriptProcessor(512, 1, 1),
        harmonicGainNode: ctx.createGain(),
        outputA: ctx.createGain(), outputB: ctx.createGain(),
        deltaInvertGain: ctx.createGain(), deltaMixBus: ctx.createGain(),
        mainOutputGain: ctx.createGain(), deltaOutputGain: ctx.createGain(),
        // ++ 为差分路径新增的延迟补偿节点 ++
        deltaDelayNode: ctx.createDelay(0.5),
    };
    
    const { nodes, analysers } = state;
    
    // --- 配置节点 ---
    nodes.deltaInvertGain.gain.value = -1.0;

    // ++ 设置差分路径的延迟时间，使其与 processorNode 的理论延迟精确匹配 ++
    const processorLatency = 4096 / ctx.sampleRate;
    nodes.deltaDelayNode.delayTime.value = processorLatency;
    

    nodes.processorNode.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        const output = e.outputBuffer.getChannelData(0);
        const func = nodes.processorNode.currentExciterFunc;
        if (typeof func !== 'function') { output.set(input); return; }
        // 块间首尾检测
        if (!nodes._lastBlockEnd) nodes._lastBlockEnd = 0;
        let lastOut = nodes._lastBlockEnd;
        const threshold = 0.2;
    // 采样 mixBus 前信号（原始输入）
    const mixInputBuffer = new Float32Array(input.length);
    mixInputBuffer.set(input);
    // 采样 mixBus 后信号（处理后输出）
    const mixOutputBuffer = new Float32Array(input.length);
        for (let i = 0; i < input.length; i++) {
            let processedSample = func(input[i]);
            // Limiter: 限制幅度在 [-1, 1]，防止 clipping 和掉帧
            if (isFinite(processedSample)) {
                if (processedSample > 1.0) processedSample = 1.0;
                else if (processedSample < -1.0) processedSample = -1.0;
                output[i] = processedSample;
            } else {
                output[i] = 0;
            }
            mixOutputBuffer[i] = output[i];
            // 自动检测信号突变（块内）
            if (i > 0) {
                const diff = Math.abs(output[i] - lastOut);
                /*if (diff > threshold) {
                    console.log(`[Popping检测] 块内第${i}点突变: ${lastOut} -> ${output[i]}, 跳变=${diff}`);
                }*/
            }
            lastOut = output[i];
        }

       
        // 工具函数：WAV 编码
        function encodeWAV(samples, sampleRate) {
            const buffer = new ArrayBuffer(44 + samples.length * 2);
            const view = new DataView(buffer);
            // RIFF header
            writeString(view, 0, 'RIFF');
            view.setUint32(4, 36 + samples.length * 2, true);
            writeString(view, 8, 'WAVE');
            // fmt chunk
            writeString(view, 12, 'fmt ');
            view.setUint32(16, 16, true); // PCM
            view.setUint16(20, 1, true); // format = 1
            view.setUint16(22, 1, true); // mono
            view.setUint32(24, sampleRate, true);
            view.setUint32(28, sampleRate * 2, true); // byte rate
            view.setUint16(32, 2, true); // block align
            view.setUint16(34, 16, true); // bits per sample
            // data chunk
            writeString(view, 36, 'data');
            view.setUint32(40, samples.length * 2, true);
            // PCM samples
            let offset = 44;
            for (let i = 0; i < samples.length; i++, offset += 2) {
                let s = Math.max(-1, Math.min(1, samples[i]));
                view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            }
            return buffer;
        }

        function writeString(view, offset, string) {
            for (let i = 0; i < string.length; i++) {
                view.setUint8(offset + i, string.charCodeAt(i));
            }
        }
        // 块间首尾检测
        const blockDiff = Math.abs(output[0] - nodes._lastBlockEnd);
        if (blockDiff > threshold) {
            console.log(`[Popping检测] 块间首尾突变: 上一块末尾${nodes._lastBlockEnd} -> 当前块首${output[0]}, 跳变=${blockDiff}`);
        }
        nodes._lastBlockEnd = output[input.length - 1];
    };

    // --- 连接节点图 ---
    // Dry & Wet Paths -> mixBus (不变)
    nodes.dryGain.connect(nodes.dryPathDelayNode).connect(nodes.mixBus);
    nodes.bpfInlet.connect(nodes.bpfBypassGain).connect(nodes.bpfJunction);
    nodes.bpfInlet.connect(nodes.bpfNode).connect(nodes.bpfFilterGain).connect(nodes.bpfJunction);
    nodes.bpfJunction.connect(nodes.apfModuleBypassGain).connect(nodes.apfJunction);
    nodes.bpfJunction.connect(nodes.apfNode1).connect(nodes.apfNode2).connect(nodes.apfFilterPathGain).connect(nodes.apfJunction);
    
    // Wet Path to MixBus
    nodes.apfJunction.connect(nodes.processorNode).connect(nodes.harmonicGainNode).connect(nodes.wetGain);
    nodes.wetGain.connect(nodes.mixBus);

    // ++ 修正后的 Delta Path ++
    // 1. 处理后的信号 (有延迟) 进入 deltaMixBus
    nodes.harmonicGainNode.connect(nodes.deltaMixBus);
    // 2. 处理前的信号，先经过延迟补偿，再反相，最后进入 deltaMixBus
    nodes.apfJunction.connect(nodes.deltaDelayNode).connect(nodes.deltaInvertGain).connect(nodes.deltaMixBus);

    // 最终输出路由 (不变)
    const mainPath = nodes.mixBus.connect(nodes.mainOutputGain);
    const deltaPath = nodes.deltaMixBus.connect(nodes.deltaOutputGain);
    const pathA = nodes.apfJunction.connect(nodes.outputA);
    mainPath.connect(nodes.outputB);
    nodes.wetGain.connect(analysers.analyserA);
    nodes.outputB.connect(analysers.analyserB).connect(ctx.destination);
    
    state.isInitialized = true;
}

/**
 * 加载并解码音频文件。
 */
export async function loadAudioBuffer(arrayBuffer) {
    // ... (此函数内容不变)
    const buffer = await state.audioContext.decodeAudioData(arrayBuffer);
    state.audioBuffer = buffer;
    if (!state.isInitialized) {
        setupAudioGraph();
    }
    return buffer;
}

/**
 * 播放音频。
 */
export function playAudio(onEndedCallback) {
    // ... (此函数内容不变)
    if (state.isPlaying || !state.audioBuffer) return;
    if(state.audioContext.state === 'suspended') state.audioContext.resume();

    state.sourceNode = state.audioContext.createBufferSource();
    state.sourceNode.buffer = state.audioBuffer;
    
    state.sourceNode.connect(state.nodes.dryGain);
    state.sourceNode.connect(state.nodes.bpfInlet);

    const playOffset = state.pausedAt;
    state.startTime = state.audioContext.currentTime - playOffset;
    state.sourceNode.start(0, playOffset);
    state.isPlaying = true;
    state.isPaused = false;
    
    state.sourceNode.onended = () => {
        if (state.isPlaying && !state.isPaused) {
            state.isPlaying = false;
            state.pausedAt = 0;
            onEndedCallback();
        }
    };
}

/**
 * 暂停音频。
 */
export function pauseAudio() {
    // ... (此函数内容不变)
    if (!state.isPlaying || !state.sourceNode) return;
    state.pausedAt = state.audioContext.currentTime - state.startTime;
    try { state.sourceNode.stop(0); } catch(e){}
    state.isPlaying = false;
    state.isPaused = true;
}

/**
 * 完全停止音频。
 */
export function stopAudio() {
    // ... (此函数内容不变)
    if (!state.sourceNode) return;
    try { state.sourceNode.stop(0); } catch(e){}
    state.isPlaying = false;
    state.isPaused = false;
    state.pausedAt = 0;
}


// 文件: audioEngine.js
// 文件: frontend/audioEngine.js

// 文件: audioEngine.js
// 文件: frontend/audioEngine.js

// 文件: frontend/audioEngine.js

// 文件: frontend/audioEngine.js

export function updateAllParameters(params, exciterFunc) {
    if (!state.isInitialized) return;
    const now = state.audioContext.currentTime;
    const { nodes } = state;

    // --- 参数设置 (这部分保持不变) ---
    const rampTime = now + 0.05;
    nodes.dryPathDelayNode.delayTime.cancelScheduledValues(now);
    nodes.dryPathDelayNode.delayTime.linearRampToValueAtTime(params.dryDelayMs / 1000, rampTime);

    nodes.bpfBypassGain.gain.linearRampToValueAtTime(params.bpfEnable ? 0 : 1, rampTime);
    nodes.bpfFilterGain.gain.linearRampToValueAtTime(params.bpfEnable ? 1 : 0, rampTime);
    if(params.bpfEnable) {
        nodes.bpfNode.type = 'bandpass';
        nodes.bpfNode.frequency.linearRampToValueAtTime(params.centerFreq, rampTime);
        nodes.bpfNode.Q.linearRampToValueAtTime(params.qValue, rampTime);
    }
    nodes.apfModuleBypassGain.gain.linearRampToValueAtTime(params.apfModuleEnable ? 0 : 1, rampTime);
    nodes.apfFilterPathGain.gain.linearRampToValueAtTime(params.apfModuleEnable ? 1 : 0, rampTime);
    if (params.apfModuleEnable) {
        nodes.apfNode1.type = 'allpass';
        nodes.apfNode1.frequency.linearRampToValueAtTime(params.apf1Freq, rampTime);
        nodes.apfNode1.Q.linearRampToValueAtTime(params.apf1Q, rampTime);
        nodes.apfNode2.type = 'allpass';
        nodes.apfNode2.frequency.linearRampToValueAtTime(params.apf2Freq, rampTime);
        nodes.apfNode2.Q.linearRampToValueAtTime(params.apf2Q, rampTime);
    }
    nodes.processorNode.currentExciterFunc = exciterFunc;
    // 补偿干/湿信号延时差，确保 dryPathDelayNode 延迟与后端一致
    if (nodes.dryPathDelayNode && typeof params.dryDelayMs === 'number') {
        nodes.dryPathDelayNode.delayTime.cancelScheduledValues(rampTime);
        nodes.dryPathDelayNode.delayTime.linearRampToValueAtTime(params.dryDelayMs / 1000, rampTime);
    }
    const linearGain = Math.pow(10, params.harmonicGain / 20);
    nodes.harmonicGainNode.gain.linearRampToValueAtTime(linearGain, rampTime);
    const mixValue = params.mixPercent / 100.0;
    nodes.dryGain.gain.linearRampToValueAtTime(1.0, rampTime); // 干信号始终0dB
    nodes.wetGain.gain.linearRampToValueAtTime(mixValue, rampTime); // 湿信号按mix百分比

    // --- ++ 最终输出的 A/B/C 统一控制逻辑 (带有诊断日志) ++ ---
    const mode = params.listeningMode;

    const gainA = (mode === 'A') ? 1 : 0;
    const gainB = (mode === 'B') ? 1 : 0;
    const gainC = (mode === 'C') ? 1 : 0;

    // // 打印出我们将要设置的音量值
    // console.log(`--- A/B/C Switch --- Mode: ${mode}`);
    // console.log(`  -> Setting Gain A (Before): ${gainA}`);
    // console.log(`  -> Setting Gain B (Mixed): ${gainB}`);
    // console.log(`  -> Setting Gain C (Difference): ${gainC}`);
    /**
     * 测试 mix 节点干/湿信号时间点差异（白噪声法）
     * 输出：干路峰值、湿路峰值、延迟（ms）
     */
    
    // 应用音量值
    nodes.outputA.gain.setValueAtTime(gainA, now);
    nodes.outputB.gain.setValueAtTime(gainB, now);
    nodes.deltaOutputGain.gain.setValueAtTime(gainC, now);

    // 确保主混合路径只在 B 模式下开启
    nodes.mainOutputGain.gain.setValueAtTime(gainB, now);
    
    console.log('--------------------');
}
/**
 * 获取滤波器的组合频率响应。
 */
// 文件: audioEngine.js
export function getCombinedFrequencyResponse() {
    if (!state.isInitialized || !state.nodes.bpfNode || !state.nodes.apfNode1 || !state.nodes.apfNode2) {
        return {
            magnitude: new Float32Array(analysisFreqs.length).fill(1.0),
            phase: new Float32Array(analysisFreqs.length).fill(0.0)
        };
    }

    const magTotal = new Float32Array(analysisFreqs.length).fill(1.0);
    const phaseTotal = new Float32Array(analysisFreqs.length).fill(0.0); // 修正了初始相位为 0
    const tempMag = new Float32Array(analysisFreqs.length);
    const tempPhase = new Float32Array(analysisFreqs.length);

    // 1. 检查 BPF 是否启用，如果启用则叠加其效果
    if (state.nodes.bpfFilterGain && state.nodes.bpfFilterGain.gain.value > 0.5) {
        state.nodes.bpfNode.getFrequencyResponse(analysisFreqs, tempMag, tempPhase);
        for (let i = 0; i < analysisFreqs.length; i++) {
            magTotal[i] *= tempMag[i];
            phaseTotal[i] += tempPhase[i];
        }
    }

    // 2. ++ 关键修正：检查 APF 的滤波路径是否被激活 ++
    // 只有在 APF 模块启用时 (即滤波路径的音量大于0.5)，才叠加 APF 的效果
    if (state.nodes.apfFilterPathGain && state.nodes.apfFilterPathGain.gain.value > 0.5) {
        // 获取 APF 1 的响应
        state.nodes.apfNode1.getFrequencyResponse(analysisFreqs, tempMag, tempPhase);
        for (let i = 0; i < analysisFreqs.length; i++) {
            magTotal[i] *= tempMag[i];
            phaseTotal[i] += tempPhase[i];
        }

        // 获取 APF 2 的响应
        state.nodes.apfNode2.getFrequencyResponse(analysisFreqs, tempMag, tempPhase);
        for (let i = 0; i < analysisFreqs.length; i++) {
            magTotal[i] *= tempMag[i];
            phaseTotal[i] += tempPhase[i];
        }
    }

    return { magnitude: magTotal, phase: phaseTotal };
}

/**
 * 从分析器获取实时音频数据。
 */
export function getAnalyserData() {
    // ... (此函数内容不变)
    const bufferLength = state.analysers.analyserA.frequencyBinCount;
    const frequencyDataA = new Uint8Array(bufferLength);
    const frequencyDataB = new Uint8Array(bufferLength);
    const timeDomainDataB = new Uint8Array(bufferLength);
    state.analysers.analyserA.getByteFrequencyData(frequencyDataA);
    state.analysers.analyserB.getByteFrequencyData(frequencyDataB);
    state.analysers.analyserB.getByteTimeDomainData(timeDomainDataB);
    return { frequencyDataA, frequencyDataB, timeDomainDataB };
}

/**
 * 获取当前的播放状态和时间。
 */
export function getPlaybackState() {
    // ... (此函数内容不变)
    const currentTime = state.isPlaying ? state.audioContext.currentTime - state.startTime : state.pausedAt;
    return {
        isPlaying: state.isPlaying,
        currentTime: currentTime,
        pausedAt: state.pausedAt,
        audioBuffer: state.audioBuffer
    };
}

/**
 * 从外部设置暂停时间点。
 */
export function setPausedAt(time) {
    // ... (此函数内容不变)
    state.pausedAt = time;
}

/**
 * 获取浏览器音频上下文的基础采样率。
 */
export function getAudioContextSampleRate() {
    return state.audioContext ? state.audioContext.sampleRate : null;
}



// 文件名: frontend/audioEngine.js

// 文件名: frontend/audioEngine.js

// 文件名: frontend/audioEngine.js

export async function measureLatency(params, exciterFunc) {
    if (!state.audioContext) return 0;
    const sampleRate = state.audioContext.sampleRate;
    const offlineCtx = new OfflineAudioContext(2, sampleRate * 0.5, sampleRate);

    // --- 1. 创建白噪声信号源 ---
    const noiseLength = Math.floor(sampleRate * 0.4); // 0.4秒白噪
    const noiseBuffer = offlineCtx.createBuffer(1, noiseLength, sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) {
        noiseData[i] = (Math.random() * 2 - 1) * 0.7; // 白噪声幅度0.7
    }
    const source = offlineCtx.createBufferSource();
    source.buffer = noiseBuffer;

    // --- 2. 仅创建湿路中产生主要延迟的节点 ---
    const processorNode = offlineCtx.createScriptProcessor(4096, 1, 1);
    const harmonicGainNode = offlineCtx.createGain();

    processorNode.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        const output = e.outputBuffer.getChannelData(0);
        if (typeof exciterFunc === 'function') {
            for (let i = 0; i < input.length; i++) { output[i] = exciterFunc(input[i]); }
        } else { output.set(input); }
    };
    
    // 在测量时，强制增益为1.0，确保信号强度
    harmonicGainNode.gain.value = 1.0;
    
    // --- 3. 创建并连接干/湿两条路径 (修正版) ---
    const merger = offlineCtx.createChannelMerger(2);
    merger.connect(offlineCtx.destination);

    // 干路 (左声道): 信号源直接连接到 merger 的输入0
    source.connect(merger, 0, 0);

    // 湿路 (右声道): ++ 信号源绕过滤波器，直接连接到 processorNode ++
    const wetBus = offlineCtx.createGain();
    source.connect(wetBus);
    
    wetBus.connect(processorNode);
    processorNode.connect(harmonicGainNode);
    harmonicGainNode.connect(merger, 0, 1);
    
    // --- 4. 开始渲染并分析结果 ---
    source.start(0);
    const renderedBuffer = await offlineCtx.startRendering();

    const dryData = renderedBuffer.getChannelData(0);
    const wetData = renderedBuffer.getChannelData(1);

    // --- 使用最大能量峰值对齐法自动检测延迟 ---
    function findPeakIndex(arr) {
        let maxVal = -Infinity, maxIdx = 0;
        for (let i = 0; i < arr.length; i++) {
            const val = Math.abs(arr[i]);
            if (val > maxVal) {
                maxVal = val;
                maxIdx = i;
            }
        }
        return maxIdx;
    }
    const dryPeak = findPeakIndex(dryData);
    const wetPeak = findPeakIndex(wetData);
    const totalLatencyInSamples = wetPeak - dryPeak;
    const totalLatencyInMs = Math.round((totalLatencyInSamples / sampleRate) * 1000);
    console.log("--- 自动延迟测量诊断 (峰值对齐法) ---");
    console.log(`干路峰值: ${dryPeak}, 湿路峰值: ${wetPeak}, 延迟: ${totalLatencyInSamples} samples => ${totalLatencyInMs}ms`);
    console.log("--------------------------");
    return totalLatencyInMs;
}