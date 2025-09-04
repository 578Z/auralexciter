// 文件名: frontend/src/uiController.js

console.log("--- uiController.js vFINAL_RESET LOADED ---");

import * as apiClient from './apiClient.js';
import * as audioEngine from './audioEngine.js';
import * as visualizer from './visualizer.js';

/**
 * 使用 OfflineAudioContext 和脉冲响应法精确测量一个 Web Audio API 处理链路的延迟。
 * @param {AudioContext} baseAudioContext - 当前页面正在使用的主要 AudioContext 实例。
 * @param {Function} setupWetPath - 一个函数，它接收一个 audioContext 和一个输入源 (source)作为参数，
 * 并负责构建完整的“湿路”处理图，最后返回处理链路的末端节点。
 * @returns {Promise<number>} - 返回一个 Promise，最终解析为处理链路的总延迟（单位：毫秒）。
 */
async function measureWetPathLatency(baseAudioContext, setupWetPath) {
    const sampleRate = baseAudioContext.sampleRate;
    // 我们只需要很短的缓冲区来捕获脉冲响应即可
    const durationInSeconds = 0.1; 
    const numberOfChannels = 1;
    const bufferLength = durationInSeconds * sampleRate;

    // 1. 创建一个离线音频环境。它在后台渲染，不发出声音。
    const offlineCtx = new OfflineAudioContext(numberOfChannels, bufferLength, sampleRate);

    // 2. 创建一个脉冲信号源 (一个峰值在最前面，其余都是0)
    const impulse = offlineCtx.createBuffer(numberOfChannels, bufferLength, sampleRate);
    const impulseData = impulse.getChannelData(0);
    impulseData[0] = 1.0; // 脉冲！
    const impulseSource = offlineCtx.createBufferSource();
    impulseSource.buffer = impulse;

    // 3. 调用用户提供的函数来构建“湿路”处理图
    // 这是你项目中 audioEngine.js 里的核心逻辑
    const wetPathOutput = setupWetPath(offlineCtx, impulseSource);

    // 4. 将湿路处理的最终输出连接到离线环境的终点
    wetPathOutput.connect(offlineCtx.destination);
    
    // 5. 开始渲染
    impulseSource.start(0);
    const renderedBuffer = await offlineCtx.startRendering();

    // 6. 分析渲染结果，找到脉冲峰值的位置
    const outputData = renderedBuffer.getChannelData(0);
    let peakIndex = -1;
    let maxVal = 0;
    for (let i = 0; i < outputData.length; i++) {
        if (Math.abs(outputData[i]) > maxVal) {
            maxVal = Math.abs(outputData[i]);
            peakIndex = i;
        }
    }

    // 7. 将峰值位置（采样点索引）转换成毫秒
    if (peakIndex === -1) {
        console.error("无法在处理后的信号中找到脉冲，延迟计算失败。");
        return 0;
    }

    const latencyInSamples = peakIndex;
    const latencyInMs = (latencyInSamples / sampleRate) * 1000;

    console.log(`自动检测到 Wet Path 延迟: ${latencyInSamples} samples => ${latencyInMs.toFixed(2)} ms`);
    return latencyInMs;
}
const elements = {};
const state = {
    originalAudioFile: null,
    isDraggingSlider: false,
    wasPlayingBeforeSeek: false,
    animationFrameId: null,
    listeningMode: 'B', // 'A', 'B', 或 'C'，默认为 'B'
    jsFunctions: {
        BYPASS: x => x,
        ASQRT: x => Math.sign(x) * Math.sqrt(Math.abs(x)),
        FEXP1: x => (Math.sign(x) * (1 - Math.exp(-Math.abs(x))) / (1 - Math.exp(-1))),
        FEXP2: x => Math.sign(-x) * (1 - Math.exp(Math.abs(x))) / (Math.exp(1) - 1),
        EXP2: x => (Math.exp(1) - Math.exp(1 - x)) / (Math.exp(1) - 1),
        NTANH: x => Math.tanh(x) / Math.tanh(1),
        HWR: x => Math.max(x, 0),
        FWR: x => Math.abs(x),
        SQL: x => x * x-x*x,
        CLP: x => Math.min(Math.max(x, -0.5), 0.5),
        CUBE: x => x * x * x,
        NSIG: x => ((1 / (1 + Math.exp(-x * 3))) - 0.5) * 2.2,
        SQS: x => Math.sign(x) * x * x,
        FEXP1X: x => (Math.sign(x) * (1 - Math.exp(-Math.abs(x))) / (1 - Math.exp(-1)))-0.7*x,
    },
    lastFftCanvasWidth: 0,
};

export function initialize() {
    queryDOMElements();
    audioEngine.init();
    visualizer.init(elements);
    bindEventListeners();
    
    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            console.log("Window resized, adjusting canvases and axes...");
            visualizer.resizeAllCanvases();
            visualizer.setupAllAxes();
            onParameterChange();
        }, 150);
    });
    
    apiClient.getFunctionList()
        .then(data => {
            if (!elements.exciterFuncSelect) return;
            elements.exciterFuncSelect.innerHTML = '';
            data.forEach(func => {
                const option = document.createElement('option');
                option.value = func.id;
                option.textContent = func.name;
                elements.exciterFuncSelect.appendChild(option);
            });
            onParameterChange();
        })
        .catch(e => {
            if (elements.status) elements.status.textContent = e.message;
            console.error(e);
        });
}

function queryDOMElements() {
    const ids = [
        'bpf-enable-checkbox', 'bpf-sliders-container', 'center-freq-slider', 'center-freq-value', 'q-value-slider', 'q-value-value',
        'apf-module-enable-checkbox', 'apf-controls-container', 'apf1-freq-slider', 'apf1-freq-value', 'apf1-q-slider', 'apf1-q-value',
        'apf2-freq-slider', 'apf2-freq-value', 'apf2-q-slider', 'apf2-q-value', 'fitApfBtn',
        'exciter-func-select', 'harmonic-gain-slider', 'harmonic-gain-value',
        'mix-percent-slider', 'mix-percent-value',
        'fileInput', 'playBtn', 'abSwitchBtn', 'downloadBtn', 'status',
        'progressBar', 'currentTime', 'totalDuration',
        'functionCanvas', 'functionNameDisplay', 'fftCanvas', 'rmsCanvas', 'rms-display',
        'magnitudeCanvas', 'phaseCanvas', 'groupDelayCanvas',
        'fftYAxis', 'fftXAxis', 'rmsYAxis', 'magnitudeYAxis', 'magnitudeXAxis',
        'phaseYAxis', 'phaseXAxis', 'gdYAxis', 'gdXAxis','autoAlignDelayBtn',
    ];
    ids.forEach(id => {
        const camelCaseId = id.replace(/-([a-z])/g, g => g[1].toUpperCase());
        const element = document.getElementById(id);
        if (!element) {
            console.error(`CRITICAL ERROR: Could not find element with ID: '${id}'.`);
        }
        elements[camelCaseId] = element;
    });
}

function bindEventListeners() {
    elements.fileInput.addEventListener('change', handleFileChange);
    elements.playBtn.addEventListener('click', handlePlayPause);
    elements.downloadBtn.addEventListener('click', handleDownload);
    elements.abSwitchBtn.addEventListener('click', handleABSwitch);
    elements.fitApfBtn.addEventListener('click', handleFitApfs);
    elements.autoAlignDelayBtn.addEventListener('click', handleAutoAlignDelay);

    const checkboxes = [elements.bpfEnableCheckbox, elements.apfModuleEnableCheckbox];
    checkboxes.forEach(checkbox => {
        if (checkbox) {
            checkbox.addEventListener('change', onParameterChange);
        }
    });

    const slidersAndSelects = [
        elements.centerFreqSlider, elements.qValueSlider,
        elements.apf1FreqSlider, elements.apf1QSlider,
        elements.apf2FreqSlider, elements.apf2QSlider,
        elements.exciterFuncSelect, elements.harmonicGainSlider,
        elements.mixPercentSlider,
        
    ];
    slidersAndSelects.forEach(control => {
        if (control) {
            control.addEventListener('input', onParameterChange);
        }
    });

    elements.progressBar.addEventListener('mousedown', () => {
        state.isDraggingSlider = true;
        state.wasPlayingBeforeSeek = audioEngine.getPlaybackState().isPlaying;
        if (state.wasPlayingBeforeSeek) {
            handlePlayPause();
        }
    });

    elements.progressBar.addEventListener('input', () => {
        if (state.isDraggingSlider) {
            elements.currentTime.textContent = formatTime(parseFloat(elements.progressBar.value));
        }
    });
    
    elements.progressBar.addEventListener('mouseup', () => {
        if (state.isDraggingSlider) {
            const seekTime = parseFloat(elements.progressBar.value);
            audioEngine.stopAudio();
            audioEngine.setPausedAt(seekTime);
            if (state.wasPlayingBeforeSeek) {
                handlePlayPause();
            }
        }
        state.isDraggingSlider = false;
    });
}

function handleFileChange(event) {
    const file = event.target.files[0];
    if (!file) return;

    state.originalAudioFile = file;
    elements.status.textContent = `正在加载: ${file.name}...`;
    setControlsEnabled(false);
    audioEngine.stopAudio();
    
    const reader = new FileReader();
    reader.onload = (e) => {
        audioEngine.loadAudioBuffer(e.target.result)
            .then(buffer => {
                visualizer.resizeAllCanvases();
                visualizer.setMaxFrequency(20000);
                visualizer.updateAnalysisFrequencies();
                elements.progressBar.max = buffer.duration;
                elements.totalDuration.textContent = formatTime(buffer.duration);
                elements.status.textContent = `已就绪: ${file.name}`;
                setControlsEnabled(true, ['playBtn', 'abSwitchBtn', 'downloadBtn']);
                visualizer.setupAllAxes();
                onParameterChange();
            })
            .catch(error => {
                elements.status.textContent = `解码失败: ${error.message}`;
                console.error(error);
            });
    };
    reader.readAsArrayBuffer(file);
}

function handlePlayPause() {
    const { isPlaying } = audioEngine.getPlaybackState();
    if (isPlaying) {
        audioEngine.pauseAudio();
        elements.playBtn.textContent = '播放';
        stopVisualizerLoop();
    } else {
        audioEngine.playAudio(onPlaybackEnded);
        elements.playBtn.textContent = '暂停';
        startVisualizerLoop();
    }
}

async function handleFitApfs() {
    const audioState = audioEngine.getPlaybackState();
    if (!audioState.audioBuffer) {
        elements.status.textContent = '请先加载一个音频文件。';
        return;
    }
    elements.fitApfBtn.disabled = true;
    elements.status.textContent = '正在计算最佳参数...';

    try {
        const bpfFreq = parseFloat(elements.centerFreqSlider.value);
        const bpfQ = parseFloat(elements.qValueSlider.value);
        const sampleRate = audioState.audioBuffer.sampleRate;
        const result = await apiClient.fitApfs(bpfFreq, bpfQ, sampleRate);

        if (result.status === 'success') {
            const { apf1_freq, apf1_q, apf2_freq, apf2_q } = result.params;
            elements.apf1FreqSlider.value = apf1_freq;
            elements.apf1QSlider.value = apf1_q;
            elements.apf2FreqSlider.value = apf2_freq;
            elements.apf2QSlider.value = apf2_q;
            onParameterChange();
            elements.status.textContent = '参数拟合成功！';
        } else {
            throw new Error(result.message);
        }
    } catch (error) {
        elements.status.textContent = `拟合失败: ${error.message}`;
    } finally {
        onParameterChange();
    }
}

function handleDownload() {
    if (!state.originalAudioFile) {
        alert('请先加载并处理一个音频文件。');
        return;
    }
    const formData = new FormData();
    const params = getCurrentParams();
    formData.append('audio', state.originalAudioFile);
    Object.keys(params).forEach(key => formData.append(key, params[key]));

    elements.status.textContent = '正在后台处理并准备下载...';
    elements.downloadBtn.disabled = true;

    apiClient.processAndDownloadFile(formData)
        .then(filename => {
            elements.status.textContent = `下载 "${filename}" 已开始！`;
        })
        .catch(error => {
            elements.status.textContent = `下载失败: ${error.message}`;
        })
        .finally(() => {
            elements.downloadBtn.disabled = false;
        });
}

// 在 uiController.js 中
function handleABSwitch() {
    // A -> B -> C -> A 循环切换
    if (state.listeningMode === 'A') {
        state.listeningMode = 'B';
        elements.abSwitchBtn.textContent = '对比: 混合后 (B)';
    } else if (state.listeningMode === 'B') {
        state.listeningMode = 'C';
        elements.abSwitchBtn.textContent = '对比: 仅谐波 (C)';
    } else { // state.listeningMode === 'C'
        state.listeningMode = 'A';
        elements.abSwitchBtn.textContent = '对比: 处理前 (A)';
    }
    onParameterChange();
}

function onParameterChange() {
    updateParameterDisplays();
    const params = getCurrentParams();
    const selectedFunc = state.jsFunctions[params.exciterFunc];
    
    audioEngine.updateAllParameters(params, selectedFunc);
    
    visualizer.setupAllAxes();

    const { magnitude, phase } = audioEngine.getCombinedFrequencyResponse();
    visualizer.drawMagnitudeResponse(magnitude);
    visualizer.drawPhaseResponse(phase);
    visualizer.drawGroupDelay(phase);

    if (elements.exciterFuncSelect && elements.exciterFuncSelect.options.length > 0) {
        const selectedOptionText = elements.exciterFuncSelect.options[elements.exciterFuncSelect.selectedIndex].text;
        if (typeof selectedFunc === 'function') {
            visualizer.drawFunctionPlot(selectedOptionText, selectedFunc);
        }
    }
}

function getCurrentParams() {
    return {

    bpfEnable: elements.bpfEnableCheckbox ? elements.bpfEnableCheckbox.checked : false,
    centerFreq: elements.centerFreqSlider ? parseFloat(elements.centerFreqSlider.value) : 0,
    qValue: elements.qValueSlider ? parseFloat(elements.qValueSlider.value) : 0,
    apfModuleEnable: elements.apfModuleEnableCheckbox ? elements.apfModuleEnableCheckbox.checked : false,
    apf1Freq: elements.apf1FreqSlider ? parseFloat(elements.apf1FreqSlider.value) : 0,
    apf1Q: elements.apf1QSlider ? parseFloat(elements.apf1QSlider.value) : 0,
    apf2Freq: elements.apf2FreqSlider ? parseFloat(elements.apf2FreqSlider.value) : 0,
    apf2Q: elements.apf2QSlider ? parseFloat(elements.apf2QSlider.value) : 0,
    exciterFunc: elements.exciterFuncSelect ? elements.exciterFuncSelect.value : '',
    harmonicGain: elements.harmonicGainSlider ? parseFloat(elements.harmonicGainSlider.value) : 0,
    mixPercent: elements.mixPercentSlider ? parseFloat(elements.mixPercentSlider.value) : 0,
    listeningMode: state.listeningMode,
    dryDelayMs: elements.dryDelaySlider ? parseFloat(elements.dryDelaySlider.value) : 0,
        
    };
}

function updateParameterDisplays() {

    if (elements.centerFreqValue && elements.centerFreqSlider)
        elements.centerFreqValue.textContent = `${elements.centerFreqSlider.value} Hz`;
    if (elements.qValueValue && elements.qValueSlider)
        elements.qValueValue.textContent = parseFloat(elements.qValueSlider.value).toFixed(1);
    if (elements.apf1FreqValue && elements.apf1FreqSlider)
        elements.apf1FreqValue.textContent = `${elements.apf1FreqSlider.value} Hz`;
    if (elements.apf1QValue && elements.apf1QSlider)
        elements.apf1QValue.textContent = parseFloat(elements.apf1QSlider.value).toFixed(1);
    if (elements.apf2FreqValue && elements.apf2FreqSlider)
        elements.apf2FreqValue.textContent = `${elements.apf2FreqSlider.value} Hz`;
    if (elements.apf2QValue && elements.apf2QSlider)
        elements.apf2QValue.textContent = parseFloat(elements.apf2QSlider.value).toFixed(1);
    if (elements.harmonicGainValue && elements.harmonicGainSlider)
        elements.harmonicGainValue.textContent = `${parseFloat(elements.harmonicGainSlider.value).toFixed(1)} dB`;
    if (elements.mixPercentValue && elements.mixPercentSlider)
        elements.mixPercentValue.textContent = `${elements.mixPercentSlider.value} %`;
    if (elements.dryDelayValue && elements.dryDelaySlider)
        elements.dryDelayValue.textContent = `${elements.dryDelaySlider.value} ms`;

    const apfModuleEnabled = elements.apfModuleEnableCheckbox && elements.apfModuleEnableCheckbox.checked;
    if (elements.apfControlsContainer)
        elements.apfControlsContainer.style.display = apfModuleEnabled ? 'block' : 'none';
    if (elements.fitApfBtn)
        elements.fitApfBtn.disabled = !apfModuleEnabled;
    if (elements.bpfSlidersContainer && elements.bpfEnableCheckbox)
        elements.bpfSlidersContainer.style.display = elements.bpfEnableCheckbox.checked ? 'block' : 'none';
}

function startVisualizerLoop() {
    if (state.animationFrameId) cancelAnimationFrame(state.animationFrameId);

    function loop() {
        const fftWidth = elements.fftCanvas.clientWidth;
        if (fftWidth !== state.lastFftCanvasWidth) {
            visualizer.resizeAllCanvases();
            visualizer.setupAllAxes();
            state.lastFftCanvasWidth = fftWidth;
        }

        const { frequencyDataA, frequencyDataB, timeDomainDataB } = audioEngine.getAnalyserData();
        visualizer.drawFFT(frequencyDataA, frequencyDataB);
        visualizer.drawRMS(timeDomainDataB);
        
        updateProgressBar();
        state.animationFrameId = requestAnimationFrame(loop);
    }
    loop();
}

function stopVisualizerLoop() {
    if (state.animationFrameId) {
        cancelAnimationFrame(state.animationFrameId);
        state.animationFrameId = null;
    }
}

function onPlaybackEnded() {
    elements.playBtn.textContent = '播放';
    stopVisualizerLoop();
    updateProgressBar();
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function updateProgressBar() {
    if (!state.isDraggingSlider) {
        const { currentTime } = audioEngine.getPlaybackState();
        elements.progressBar.value = currentTime;
        elements.currentTime.textContent = formatTime(currentTime);
    }
}

function setControlsEnabled(isEnabled, controlIds = []) {
    if (controlIds.length === 0) {
        controlIds = ['playBtn', 'abSwitchBtn', 'downloadBtn'];
    }
    controlIds.forEach(id => {
        if (elements[id]) {
            elements[id].disabled = !isEnabled;
        }
    });
}

// 文件名: frontend/uiController.js

/**
 * ++ 新增函数：处理自动对齐延迟按钮的点击事件 ++
 */
async function handleAutoAlignDelay() {
    if (!state.originalAudioFile) {
        elements.status.textContent = '请先加载一个音频文件。';
        return;
    }

    elements.status.textContent = '正在测量信号延迟...';
    elements.autoAlignDelayBtn.disabled = true;

    try {
        // 获取当前所有参数
        const currentParams = getCurrentParams();
        // 调用 audioEngine 的测量函数
        // 在 handleAutoAlignDelay 函数中
        const selectedFunc = state.jsFunctions[currentParams.exciterFunc];
        const measuredLatencyMs = await audioEngine.measureLatency(currentParams, selectedFunc);

        // 将测量结果写入UI滑块
        elements.dryDelaySlider.value = measuredLatencyMs;

        // 触发一次参数更新，让延迟立即生效
        onParameterChange();

        elements.status.textContent = `延迟自动对齐成功！补偿值: ${measuredLatencyMs} ms`;

    } catch (error) {
        elements.status.textContent = `延迟测量失败: ${error.message}`;
        console.error(error);
    } finally {
        elements.autoAlignDelayBtn.disabled = false;
    }
}