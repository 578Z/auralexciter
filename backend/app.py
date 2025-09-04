# 文件名: backend/app.py

import os
import io
import zipfile
import traceback
from flask import Flask, request, jsonify, send_file
from audio_processor import process_audio, convert_to_segment, FUNC_NAMES
from optimizer import find_optimal_apf_params

app = Flask(__name__)
TEMP_FOLDER = "temp"
os.makedirs(TEMP_FOLDER, exist_ok=True)

@app.route('/get_func_list', methods=['GET'])
def get_func_list():
    return jsonify([{"id": k, "name": v} for k, v in FUNC_NAMES.items()])

@app.route('/favicon.ico')
def favicon():
    return '', 204

@app.route('/fit_apfs', methods=['POST'])
def fit_apfs():
    if not request.json:
        return jsonify({'status': 'error', 'message': '请求必须是JSON格式'}), 400
    try:
        bpf_freq = float(request.json.get('bpf_freq'))
        bpf_q = float(request.json.get('bpf_q'))
        sample_rate = float(request.json.get('sample_rate', 48000))
        optimal_params = find_optimal_apf_params(bpf_freq, bpf_q, sample_rate)
        return jsonify({'status': 'success', 'params': optimal_params})
    except Exception as e:
        traceback.print_exc()
        return jsonify({'status': 'error', 'message': str(e)}), 500

@app.route('/process_file', methods=['POST'])
def process_file():
    if 'audio' not in request.files:
        return jsonify({'status': 'error', 'message': '未找到音频文件'}), 400
    file = request.files['audio']
    if file.filename == '':
        return jsonify({'status': 'error', 'message': '未选择文件'}), 400

    try:
        params = {
            'center_freq': float(request.form.get('centerFreq')),
            'q_value': float(request.form.get('qValue')),
            'bpf_enable': request.form.get('bpfEnable') == 'true',
            'apf_module_enable': request.form.get('apfModuleEnable') == 'true',
            'apf1_freq': float(request.form.get('apf1Freq')),
            'apf1_q': float(request.form.get('apf1Q')),
            'apf2_freq': float(request.form.get('apf2Freq')),
            'apf2_q': float(request.form.get('apf2Q')),
            'exciter_func': request.form.get('exciterFunc'),
            'harmonic_gain_db': float(request.form.get('harmonicGain')),
            'dry_delay_ms': float(request.form.get('dryDelayMs')),
            'mix_percent': float(request.form.get('mixPercent')),
        }
    except (ValueError, TypeError) as e:
        return jsonify({'status': 'error', 'message': f'参数无效: {e}'}), 400

    temp_path = os.path.join(TEMP_FOLDER, "uploaded_audio_temp")
    file.save(temp_path)

   # 文件: backend/app.py -> /process_file
    try:
        # ++ 接收新增的 signal_c ++
        audio_params, signal_a, signal_b, signal_c = process_audio(temp_path, params)
        if audio_params is None:
            raise Exception("音频处理函数返回了None")

        audio_a = convert_to_segment(signal_a, audio_params)
        audio_b = convert_to_segment(signal_b, audio_params)
        audio_c = convert_to_segment(signal_c, audio_params) # ++ 转换 signal_c ++

        buffer_a, buffer_b, buffer_c = io.BytesIO(), io.BytesIO(), io.BytesIO()
        audio_a.export(buffer_a, format="wav")
        audio_b.export(buffer_b, format="wav")
        audio_c.export(buffer_c, format="wav") # ++ 导出 audio_c ++

        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED, False) as zf:
            zf.writestr('audio_A_pre-exciter.wav', buffer_a.getvalue())
            zf.writestr('audio_B_mixed.wav', buffer_b.getvalue())
            # ++ 将 audio_c 添加到压缩包中 ++
            zf.writestr('audio_C_harmonics_only.wav', buffer_c.getvalue())    
        zip_buffer.seek(0)

        return send_file(zip_buffer, as_attachment=True, download_name='processed_audios.zip', mimetype='application/zip')
    except Exception as e:
        print(f"处理或打包文件时出错: {e}")
        traceback.print_exc()
        return jsonify({'status': 'error', 'message': '处理或打包音频失败'}), 500
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)