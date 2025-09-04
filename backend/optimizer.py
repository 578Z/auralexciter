# 文件名: backend/optimizer.py

import numpy as np
from scipy.optimize import minimize
from scipy.signal import group_delay, freqz
from filters import design_biquad_filter

def calculate_group_delay(b, a, sample_rate):
    """计算给定滤波器系数的群延迟"""
    w, gd = group_delay((b, a), fs=sample_rate)
    return w, gd

def get_combined_group_delay(bpf_params, apf1_params, apf2_params, sample_rate):
    """计算 BPF + APF1 + APF2 组合后的群延迟"""
    # 1. 设计 BPF
    b_bpf, a_bpf = design_biquad_filter('bandpass', bpf_params['freq'], bpf_params['q'], sample_rate)
    
    # 2. 设计两个 APF
    b_apf1, a_apf1 = design_biquad_filter('allpass', apf1_params['freq'], apf1_params['q'], sample_rate)
    b_apf2, a_apf2 = design_biquad_filter('allpass', apf2_params['freq'], apf2_params['q'], sample_rate)

    # 3. 级联滤波器（卷积b系数）
    b_total = np.convolve(np.convolve(b_bpf, b_apf1), b_apf2)
    a_total = np.convolve(np.convolve(a_bpf, a_apf1), a_apf2)
    
    # 4. 计算总的群延迟
    return calculate_group_delay(b_total, a_total, sample_rate)

def find_optimal_apf_params(bpf_freq, bpf_q, sample_rate=44100):
    """
    寻找最优的两个APF参数来拉平BPF的群延迟
    """
    bpf_params = {'freq': bpf_freq, 'q': bpf_q}
    
    # 1. 计算 BPF 自身的群延迟，并确定目标频段
    b_bpf, a_bpf = design_biquad_filter('bandpass', bpf_freq, bpf_q, sample_rate)
    w_bpf, gd_bpf = calculate_group_delay(b_bpf, a_bpf, sample_rate)
    
    bw = bpf_freq / bpf_q
    freq_low = max(20, bpf_freq - bw / 2)
    freq_high = min(sample_rate / 2 * 0.9, bpf_freq + bw / 2)
    
    passband_indices = np.where((w_bpf >= freq_low) & (w_bpf <= freq_high))
    
    # ++ 新增的“预检”步骤 ++
    # 如果根据BPF参数找不到任何可用于优化的频率点，则直接报错
    if passband_indices[0].size == 0:
        raise Exception("优化失败: BPF通带过窄，无法找到用于优化的频率点。请尝试降低Q值或改变中心频率。")

    # 2. 定义目标函数 (Objective Function)
    def objective(params):
        # ++ 新增的日志打印 ++
        # 打印出优化器正在尝试的每一组参数
        print(f"Testing APF params: F1={params[0]:.2f}, Q1={params[1]:.2f}, F2={params[2]:.2f}, Q2={params[3]:.2f}")

        apf1_freq, apf1_q, apf2_freq, apf2_q = params
        apf1_params = {'freq': apf1_freq, 'q': apf1_q}
        apf2_params = {'freq': apf2_freq, 'q': apf2_q}
        
        try:
            _, gd_combined = get_combined_group_delay(bpf_params, apf1_params, apf2_params, sample_rate)
            
            if gd_combined is None or len(gd_combined) == 0:
                return 1e12

            gd_combined_passband = gd_combined[passband_indices]

            if np.isnan(gd_combined_passband).any() or np.isinf(gd_combined_passband).any():
                return 1e12 
            
            return np.var(gd_combined_passband)
        except:
            return 1e12

    # 3. 设置初始猜测值和参数边界
    initial_guess = [
        bpf_freq * 0.8, 1.0,
        bpf_freq * 1.2, 1.0
    ]
    bounds = [
        (20, sample_rate / 2 * 0.9), (0.1, 10),
        (20, sample_rate / 2 * 0.9), (0.1, 10)
    ]

    # 4. 运行优化器
    result = minimize(objective, initial_guess, bounds=bounds, method='Nelder-Mead', 
                  options={'fatol': 1e-3, 'xatol': 1e-3, 'adaptive': True})


    if result.success:
        optimal_params = {
            'apf1_freq': round(result.x[0], 2),
            'apf1_q': round(result.x[1], 2),
            'apf2_freq': round(result.x[2], 2),
            'apf2_q': round(result.x[3], 2),
        }
        return optimal_params
    else:
        # 打印出最终失败时的结果信息，用于诊断
        print("Optimization failed. Final result object:")
        print(result)
        raise Exception("优化失败: " + result.message)