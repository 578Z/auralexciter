# 文件名: backend/filters.py

import numpy as np

def design_biquad_filter(filter_type, center_freq, Q, sample_rate):
    """
    设计一个二阶IIR滤波器 (Biquad Filter)。
    """
    if center_freq >= sample_rate / 2:
        center_freq = sample_rate / 2 * 0.99
    if center_freq <= 0:
        center_freq = 1.0
    if Q <= 0:
        Q = 0.01

    w0 = 2 * np.pi * center_freq / sample_rate
    alpha = np.sin(w0) / (2 * Q)
    cos_w0 = np.cos(w0)
    b, a = [], []

    if filter_type == 'bandpass':
        b0, b1, b2 = alpha, 0, -alpha
        a0, a1, a2 = 1 + alpha, -2 * cos_w0, 1 - alpha
        b, a = [b0/a0, b1/a0, b2/a0], [1, a1/a0, a2/a0]
    elif filter_type == 'allpass':
        b0, b1, b2 = 1 - alpha, -2 * cos_w0, 1 + alpha
        a0, a1, a2 = 1 + alpha, -2 * cos_w0, 1 - alpha
        b, a = [b0/a0, b1/a0, b2/a0], [1, a1/a0, a2/a0]
        
    return b, a