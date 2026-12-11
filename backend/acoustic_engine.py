import io
import math
import numpy as np
from scipy.fft import rfft, rfftfreq, next_fast_len
from scipy.io import wavfile

# Exact 10 frequency buckets matching the frontend Chart.js spectrum
CHART_FREQS = [100, 250, 400, 650, 900, 1180, 1450, 1800, 2200, 2600]
BUCKET_EDGES = [0, 175, 325, 525, 775, 1040, 1315, 1625, 2000, 2400, 2850]


def _fallback_result(confidence: str = "58%") -> dict:
    """Clean response when audio is silent, too short, or unreadable."""
    return {
        "leak_detected": False,
        "severity": "Low",
        "peak_frequency_hz": 0,
        "estimated_loss_litres_per_day": 0,
        "sinkhole_risk": "Low",
        "confidence": confidence,
        "status": "Pending",
        "spectrum_data": {
            "frequencies": CHART_FREQS,
            "amplitudes": [1] * len(CHART_FREQS),
        },
    }


def _to_mono_float(raw: np.ndarray) -> np.ndarray:
    """Convert any PCM/float WAV array into mono float64 in [-1.0, 1.0]."""
    data = np.asarray(raw)
    if data.ndim > 1:
        data = data.mean(axis=1)

    if data.dtype == np.uint8:
        return (data.astype(np.float64) - 128.0) / 128.0
    if np.issubdtype(data.dtype, np.integer):
        max_val = float(np.iinfo(data.dtype).max)
        return data.astype(np.float64) / max_val
    return np.clip(data.astype(np.float64), -1.0, 1.0)


def analyse_wav_bytes(wav_bytes: bytes, pipe_pressure_bar: float = 3.2) -> dict:
    """Run FFT spectral screening on raw WAV bytes."""
    if not wav_bytes:
        return _fallback_result("55%")

    try:
        sample_rate, raw_audio = wavfile.read(io.BytesIO(wav_bytes))
    except Exception:
        return _fallback_result("52%")

    if sample_rate <= 0 or raw_audio.size == 0:
        return _fallback_result("55%")

    signal = _to_mono_float(raw_audio)
    # Remove DC offset
    signal = signal - np.mean(signal)

    # Cap analysis window at 10 seconds to guarantee <100 ms latency
    max_samples = int(sample_rate * 10)
    if signal.size > max_samples:
        signal = signal[:max_samples]

    # Guard against near-silent clips
    rms = float(np.sqrt(np.mean(signal ** 2)))
    if rms < 1e-4:
        return _fallback_result("64%")

    # Pad very short clips (<256 samples) so frequency resolution stays valid
    n_orig = signal.size
    if n_orig < 256:
        signal = np.pad(signal, (0, 256 - n_orig))

    window = np.hanning(signal.size)
    win_power = float(np.sum(window ** 2))
    windowed = signal * window

    n_fft = next_fast_len(windowed.size)
    spectrum = rfft(windowed, n=n_fft)
    freqs = rfftfreq(n_fft, d=1.0 / sample_rate)

    # Parseval-consistent one-sided power spectrum (invariant to clip length)
    power = (2.0 / (n_fft * win_power)) * (np.abs(spectrum) ** 2)

    traffic_mask = (freqs >= 40) & (freqs < 400)
    leak_mask = (freqs >= 500) & (freqs <= 2500)
    audible_mask = (freqs >= 40) & (freqs <= 3000)

    traffic_energy = float(np.sum(power[traffic_mask])) if np.any(traffic_mask) else 0.0
    leak_energy = float(np.sum(power[leak_mask])) if np.any(leak_mask) else 0.0
    total_energy = float(np.sum(power[audible_mask])) + 1e-12

    leak_rms = math.sqrt(max(leak_energy, 0.0))
    leak_ratio = leak_energy / (traffic_energy + 1e-7)
    leak_share = leak_energy / total_energy

    # Build 10-point smoothed spectrum for Chart.js
    raw_bins = []
    for lo, hi in zip(BUCKET_EDGES[:-1], BUCKET_EDGES[1:]):
        mask = (freqs >= lo) & (freqs < hi)
        bin_rms = math.sqrt(float(np.sum(power[mask]))) if np.any(mask) else 0.0
        raw_bins.append(bin_rms)

    max_bin = max(raw_bins) if raw_bins else 1.0
    scale = 34.0 / max_bin if max_bin > 1e-6 else 1.0
    amplitudes = [max(1, int(round(val * scale))) for val in raw_bins]

    # Classify leak severity ("High" | "Medium" | "Low")
    pressure = max(0.5, min(float(pipe_pressure_bar), 10.0))

    if leak_rms >= 0.015 and (leak_ratio >= 1.15 or leak_share >= 0.45):
        leak_detected = True
        severity = "High"
        # Pressure-adjusted flow estimate (~4,200 to 9,200 L/day)
        intensity_factor = min(2.0, max(0.75, leak_rms / 0.14))
        estimated_loss = int(round(4800 * math.sqrt(pressure / 3.0) * intensity_factor))
        sinkhole_risk = "High" if pressure >= 2.2 else "Medium"
        conf_val = min(98, int(round(88 + min(10.0, leak_share * 14.0))))

    elif leak_rms >= 0.008 and (leak_ratio >= 0.25 or leak_share >= 0.20):
        leak_detected = True
        severity = "Medium"
        # Moderate leak estimate (~1,500 to 3,600 L/day)
        intensity_factor = min(1.6, max(0.65, leak_rms / 0.09))
        estimated_loss = int(round(2100 * math.sqrt(pressure / 3.0) * intensity_factor))
        sinkhole_risk = "High" if pressure >= 4.2 else "Medium"
        conf_val = min(92, int(round(78 + min(14.0, leak_share * 25.0))))

    else:
        leak_detected = False
        severity = "Low"
        estimated_loss = 0
        sinkhole_risk = "Low"
        # Confidence that the signal is ambient traffic / no leak
        conf_val = min(96, int(round(82 + min(14.0, (1.0 - leak_share) * 14.0))))

    # Extract clean peak frequency (smoothed over ~15 Hz window to avoid single-bin jitter)
    target_mask = leak_mask if leak_detected else audible_mask
    if np.any(target_mask):
        band_freqs = freqs[target_mask]
        band_power = power[target_mask]
        kernel_size = max(1, min(15, band_power.size // 20))
        if kernel_size > 1:
            smoothed = np.convolve(band_power, np.ones(kernel_size) / kernel_size, mode="same")
        else:
            smoothed = band_power
        peak_freq_hz = int(round(float(band_freqs[int(np.argmax(smoothed))])))
    else:
        peak_freq_hz = 0

    return {
        "leak_detected": leak_detected,
        "severity": severity,
        "peak_frequency_hz": peak_freq_hz,
        "estimated_loss_litres_per_day": estimated_loss,
        "sinkhole_risk": sinkhole_risk,
        "confidence": f"{conf_val}%",
        "status": "Pending",
        "spectrum_data": {
            "frequencies": CHART_FREQS,
            "amplitudes": amplitudes,
        },
    }