# 文件名: backend/audio_processor.py

import numpy as np
import traceback
from pydub import AudioSegment
from scipy.signal import lfilter
from filters import design_biquad_filter

FUNC_DICT = {
    "BYPASS": ("x", lambda x: x),
    "ASQRT": ("np.sign(x) * np.abs(x)**0.5", lambda x: np.sign(x) * np.abs(x)**0.5),
    "FEXP1": ("np.sign(x)*(1-np.exp(-np.abs(x)))/(1-np.exp(-1))", lambda x: np.sign(x)*(1-np.exp(-np.abs(x)))/(1-np.exp(-1))),
    "FEXP2": ("np.sign(-x)*(1-np.exp(np.abs(x)))/(np.exp(1)-1)", lambda x: np.sign(-x)*(1-np.exp(np.abs(x)))/(np.exp(1)-1)),
    "FEXP1X": ("np.sign(x)*(1-np.exp(-np.abs(x)))/(1-np.exp(-1))-0.4*x", lambda x: np.sign(x)*(1-np.exp(-np.abs(x)))/(1-np.exp(-1))-0.4*x),
    "EXP2": ("(np.exp(1)-np.exp(1-x))/(np.exp(1)-1)", lambda x: (np.exp(1)-np.exp(1-x))/(np.exp(1)-1)),
    "NTANH": ("np.tanh(x) / np.tanh(1)", lambda x: np.tanh(x) / np.tanh(1)),
    "HWR": ("np.maximum(x,0)", lambda x: np.maximum(x,0)),
    "FWR": ("np.abs(x)", lambda x: np.abs(x)),
    "SQL": ("x**2", lambda x: x**2),
    "CLP": ("np.clip(x, -0.5, 0.5)", lambda x: np.clip(x, -0.5, 0.5)),
    "CUBE": ("x**3", lambda x: x**3),
    "NSIG": ("(1 / (1 + np.exp(-x*3)) - 0.5) * 2.2", lambda x: (1 / (1 + np.exp(-x*3)) - 0.5) * 2.2),
    "SQS": ("np.sign(x)*x**2", lambda x: np.sign(x)*x**2),
    "EVENH": ("0.5 * x + 0.5 * np.square(x)", lambda x: 0.5 * x + 0.5 * np.square(x)),
}
FUNC_NAMES = { "BYPASS": "旁通 (Bypass)",
               "ASQRT": "绝对值平方根", 
               "FEXP1": "模糊指数1", 
               "FEXP2": "模糊指数2", 
               
               "FEXP1X": "模糊指数1x",
               "EXP2": "指数2",
               "NTANH": "归一化双曲正切", 
               "HWR": "半波整流",
               "FWR": "全波整流",
                "SQL": "平方律",
                "CLP": "削波器",
                "CUBE": "立方",
                "NSIG": "归一化S型曲线", 
                "SQS": "平方符号",
                "EVENH": "偶次谐波 (Even Harmonics)", }

# 文件: backend/audio_processor.py
def process_audio(audio_path, params):
    try:
        audio = AudioSegment.from_file(audio_path)
        samples = np.array(audio.get_array_of_samples())

        if np.issubdtype(samples.dtype, np.floating):
            normalized_signal = samples.astype(np.float32)
        else:
            max_val = 2**(8 * audio.sample_width - 1)
            normalized_signal = samples.astype(np.float32) / max_val

        dry_signal = normalized_signal
        main_chain_signal = normalized_signal

        if params['bpf_enable']:
            b_bpf, a_bpf = design_biquad_filter('bandpass', params['center_freq'], params['q_value'], audio.frame_rate)
            main_chain_signal = lfilter(b_bpf, a_bpf, main_chain_signal)

        if params['apf_module_enable']:
            b_apf1, a_apf1 = design_biquad_filter('allpass', params['apf1_freq'], params['apf1_q'], audio.frame_rate)
            main_chain_signal = lfilter(b_apf1, a_apf1, main_chain_signal)
            b_apf2, a_apf2 = design_biquad_filter('allpass', params['apf2_freq'], params['apf2_q'], audio.frame_rate)
            main_chain_signal = lfilter(b_apf2, a_apf2, main_chain_signal)

        signal_a = main_chain_signal # 这是处理前的信号

        map_func = FUNC_DICT[params['exciter_func']][1]
        wet_signal_after_exciter = map_func(signal_a) # 这是经过激励器处理后的信号

        gain_linear = 10**(params['harmonic_gain_db'] / 20.0)
        wet_signal_gained = wet_signal_after_exciter * gain_linear

        # ++ 关键修改：计算差分信号 (处理后 - 处理前) ++
        # 我们需要确保数组长度一致才能相减
        min_len = min(len(wet_signal_gained), len(signal_a))
        signal_c = wet_signal_gained[:min_len] - signal_a[:min_len]

        wet_signal = np.clip(np.nan_to_num(wet_signal_gained), -1.0, 1.0)

        delay_ms = params['dry_delay_ms']
        delay_samples = int(delay_ms / 1000 * audio.frame_rate)
        delayed_dry_signal = np.pad(dry_signal, (delay_samples, 0), 'constant')

        target_length = max(len(delayed_dry_signal), len(wet_signal))
        delayed_dry_signal.resize(target_length, refcheck=False)
        wet_signal.resize(target_length, refcheck=False)

        mix_ratio = params['mix_percent'] / 100.0
        mixed_signal = 1 * delayed_dry_signal + mix_ratio * wet_signal

        original_length = len(dry_signal)
        signal_a.resize(original_length, refcheck=False)
        mixed_signal.resize(original_length, refcheck=False)
        signal_c.resize(original_length, refcheck=False)

        # ++ 在返回值中增加 signal_c ++
        return audio, signal_a, mixed_signal, signal_c
    except Exception as e:
        print(f"处理音频时出错: {e}")
        traceback.print_exc()
        return None, None, None, None

def convert_to_segment(signal, params):
    signal = np.clip(signal, -1.0, 1.0)
    max_val_16bit = 2**15 - 1
    int_samples = (signal * max_val_16bit).astype(np.int16)
    return AudioSegment(data=int_samples.tobytes(), sample_width=2, frame_rate=params.frame_rate, channels=params.channels)