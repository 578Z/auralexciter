/**
 * Uses OfflineAudioContext and the impulse response method to accurately measure the latency
 * of a Web Audio API processing chain.
 * @param {AudioContext} baseAudioContext - The main AudioContext instance being used.
 * @param {Function} setupWetPath - A function that receives an audioContext and a source node,
 * builds the "wet path" processing graph, and returns the final node of the chain.
 * @returns {Promise<number>} A Promise that resolves to the total latency of the chain in milliseconds.
 */
async function measureWetPathLatency(baseAudioContext, setupWetPath) {
    const sampleRate = baseAudioContext.sampleRate;
    const durationInSeconds = 0.1; 
    const numberOfChannels = 1;
    const bufferLength = durationInSeconds * sampleRate;

    // 1. Create an offline audio environment that renders in the background.
    const offlineCtx = new OfflineAudioContext(numberOfChannels, bufferLength, sampleRate);

    // 2. Create an impulse signal source (a single peak at the start, followed by zeros).
    const impulse = offlineCtx.createBuffer(numberOfChannels, bufferLength, sampleRate);
    const impulseData = impulse.getChannelData(0);
    impulseData[0] = 1.0; // The impulse!
    const impulseSource = offlineCtx.createBufferSource();
    impulseSource.buffer = impulse;

    // 3. Call the user-provided function to build the "wet path" graph.
    const wetPathOutput = setupWetPath(offlineCtx, impulseSource);

    // 4. Connect the final output of the wet path to the offline context's destination.
    wetPathOutput.connect(offlineCtx.destination);
    
    // 5. Start rendering.
    impulseSource.start(0);
    const renderedBuffer = await offlineCtx.startRendering();

    // 6. Analyze the result to find the position of the impulse peak.
    const outputData = renderedBuffer.getChannelData(0);
    let peakIndex = -1;
    let maxVal = 0;
    for (let i = 0; i < outputData.length; i++) {
        if (Math.abs(outputData[i]) > maxVal) {
            maxVal = Math.abs(outputData[i]);
            peakIndex = i;
        }
    }

    // 7. Convert the peak's sample index into milliseconds.
    if (peakIndex === -1) {
        console.error("Could not find impulse in the processed signal. Latency calculation failed.");
        return 0;
    }

    const latencyInSamples = peakIndex;
    const latencyInMs = (latencyInSamples / sampleRate) * 1000;

    console.log(`Auto-detected Wet Path latency: ${latencyInSamples} samples => ${latencyInMs.toFixed(2)} ms`);
    return latencyInMs;
}

// Export the function so other modules can import it.
export { measureWetPathLatency };