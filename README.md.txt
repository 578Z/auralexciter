# Audio Exciter & Analysis Workstation

这是一个基于Web的实时音频效果器和分析工作站。用户可以上传音频文件，通过带通滤波器(BPF)、全通滤波器(APF)和自定义的谐波激励函数来处理音频，并实时观察频谱、响度、频率响应等变化。

## 功能特性

- **音频上传**: 支持常见的音频格式。
- **实时效果处理**:
    - 可开关的带通滤波器 (BPF)，可调中心频率和Q值。
    - 可开关的全通滤波器 (APF)，可调中心频率和Q值。
    - 多种可选的谐波激励函数。
    - 可调的谐波增益。
    - 干/湿信号混合比例控制。
- **实时音频分析**:
    - **频谱分析 (FFT)**: 对比处理前和处理后的频谱。
    - **响度分析 (RMS)**: 显示最终输出信号的响度。
    - **滤波器分析**: 显示当前滤波器组合的频率响应、相位响应和群延迟。
- **A/B对比**: 实时切换试听“仅经过滤波器处理”的信号和“最终混合”的信号。
- **离线处理与下载**: 在后端对整个音频文件进行处理，并下载包含处理前后对比的 `.zip` 文件。

## 技术栈

- **前端**:
    - HTML5 / CSS3 / JavaScript
    - Web Audio API (用于实时处理和分析)
    - Vite (用于前端开发环境)
- **后端**:
    - Flask (Python Web框架)
    - Pydub (音频文件处理)
    - NumPy / SciPy (信号处理和数值计算)

## 项目结构
audio-exciter-workstation/
├── backend/
│   ├── app.py                 # Flask主应用
│   ├── audio_processor.py     # 音频处理模块
│   ├── filters.py            # 滤波器设计模块
│   ├── requirements.txt       # Python依赖
│   └── temp/                 # 临时文件目录
├── frontend/
│   ├── src/
│   │   ├── app.js           # 主应用逻辑
│   │   ├── audioEngine.js   # Web Audio API封装
│   │   ├── visualizer.js    # 可视化模块
│   │   ├── uiController.js  # UI控制模块
│   │   └── apiClient.js     # 后端通信模块
│   ├── assets/
│   │   ├── style.css        # 样式文件
│   │   └── icons/           # 图标资源
│   ├── index.html           # 主页面
│   ├── package.json         # 前端依赖
│   └── vite.config.js       # Vite配置
├── docs/                    # 文档
└── README.md               # 项目说明

## 如何运行

### 1. 后端

```bash
# 进入后端目录
cd backend

# (建议) 创建并激活虚拟环境
python -m venv venv
source venv/bin/activate # on Windows, use `venv\Scripts\activate`

# 安装依赖
pip install -r requirements.txt

# 运行Flask服务器
flask run

# 进入前端目录
cd frontend

# 安装依赖
npm install

# 启动Vite开发服务器
npm run dev


现在，在浏览器中打开 Vite 提供的本地地址 (通常是 http://localhost:5173) 即可访问应用。