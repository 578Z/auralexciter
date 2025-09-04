// 文件名: frontend/src/apiClient.js

/**
 * 从后端获取可用的激励函数列表。
 * @returns {Promise<Array>} 函数列表的Promise对象。
 */
export async function getFunctionList() {
    const response = await fetch('/get_func_list');
    if (!response.ok) {
        throw new Error('错误：无法连接到服务器获取函数列表。');
    }
    return await response.json();
}

/**
 * 将音频文件和处理参数发送到后端进行处理，并触发下载。
 * @param {FormData} formData 包含音频文件和所有参数的表单数据。
 * @returns {Promise<string>} 下载的文件名的Promise对象。
 */
export async function processAndDownloadFile(formData) {
    const response = await fetch('/process_file', {
        method: 'POST',
        body: formData,
    });

    if (!response.ok) {
        throw new Error(`服务器错误: ${response.statusText}`);
    }

    const disposition = response.headers.get('Content-Disposition');
    let filename = 'processed_audios.zip';
    if (disposition && disposition.includes('attachment')) {
        const filenameMatch = /filename="?([^"]+)"?/.exec(disposition);
        if (filenameMatch && filenameMatch[1]) {
            filename = filenameMatch[1];
        }
    }
    
    const blob = await response.blob();
    
    // 创建一个隐藏的下载链接并自动点击
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);

    return filename; // 返回文件名，以便UI可以显示成功信息
}

export async function fitApfs(bpfFreq, bpfQ, sampleRate) {
    const response = await fetch('/fit_apfs', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ bpf_freq: bpfFreq, bpf_q: bpfQ, sample_rate: sampleRate }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || '拟合失败');
    }
    return await response.json();
}