import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
DURATION_SEC = 5
N = SR * DURATION_SEC
RNG = np.random.default_rng(42)


def bandpass(sig: np.ndarray, low_hz: float, high_hz: float, order: int = 4) -> np.ndarray:
    sos = butter(order, [low_hz, high_hz], btype="bandpass", fs=SR, output="sos")
    return sosfilt(sos, sig)


def save_wav(filename: str, signal: np.ndarray) -> None:
    peak = np.max(np.abs(signal))
    if peak > 0.95:
        signal = signal / peak * 0.95
    pcm16 = np.int16(np.clip(signal, -1.0, 1.0) * 32767)
    wavfile.write(filename, SR, pcm16)
    print(f"Created {filename}")


def main() -> None:
    t = np.linspace(0, DURATION_SEC, N, endpoint=False)

    # Base Bengaluru street traffic rumble (60–280 Hz)
    raw_traffic = bandpass(RNG.normal(0, 1, N), 60, 280)
    raw_traffic = raw_traffic / (np.std(raw_traffic) + 1e-9) * 0.22
    engine_hum = 0.08 * np.sin(2 * np.pi * 115 * t)
    traffic = raw_traffic + engine_hum

    # 1. Traffic only (no leak -> Low / leak_detected: false)
    save_wav("sample_traffic_only.wav", traffic + RNG.normal(0, 0.005, N))

    # 2. Medium leak (traffic + moderate 750–1250 Hz hiss -> Medium)
    med_hiss = bandpass(RNG.normal(0, 1, N), 750, 1250)
    med_hiss = med_hiss / (np.std(med_hiss) + 1e-9) * 0.16
    save_wav("sample_medium_leak.wav", traffic + med_hiss)

    # 3. High leak (traffic + strong 1150–1850 Hz pressurised hiss -> High)
    high_hiss = bandpass(RNG.normal(0, 1, N), 1150, 1850)
    high_hiss = high_hiss / (np.std(high_hiss) + 1e-9) * 0.34
    pipe_resonance = 0.09 * np.sin(2 * np.pi * 1420 * t)
    save_wav("sample_high_leak.wav", traffic + high_hiss + pipe_resonance)

    # 4. Silent clip (verifies fallback handling)
    save_wav("sample_silent.wav", np.zeros(N, dtype=np.float64))


if __name__ == "__main__":
    main()