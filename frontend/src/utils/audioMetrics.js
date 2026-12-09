/**
 * ============================================================================
 * MODULE: utils/audioMetrics.js (Giải mã Sóng âm, Phổ FFT & Ảnh phổ phía Trình duyệt)
 * ĐÂY LÀ MODULE GÌ:
 *   Sử dụng Web Audio API + thuật toán biến đổi Fourier nhanh (Cooley-Tukey Radix-2 FFT)
 *   để trích xuất dữ liệu hình ảnh độ nét cao từ file WAV mà không tốn băng thông mạng:
 *   1. `waveformPeaks`     : Đường bao biên độ sóng âm (Min/Max) theo trục thời gian.
 *   2. `spectrumBins`      : Đường cong phổ tần số trung bình & đỉnh (dBFS theo Hz).
 *   3. `spectrogramMatrix` : Ma trận ảnh phổ thời gian - tần số (Time-Frequency Heatmap).
 *   4. `fallbackMetrics`   : Tự tính thông số biên độ/tần số dự phòng nếu thiếu Header.
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Có thể xuất dữ liệu phổ ra định dạng CSV/PNG cho báo cáo kỹ thuật âm thanh.
 *   - Mở rộng thêm bộ đo độ ồn tức thời (Short-term Loudness) theo từng giây.
 * ============================================================================
 */

function detectWavHeaderSampleRate(arrayBuffer) {
  try {
    if (!arrayBuffer || arrayBuffer.byteLength < 44) return 0;
    const view = new DataView(arrayBuffer);
    const riff =
      String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave =
      String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    if (riff !== 'RIFF' || wave !== 'WAVE') return 0;
    let offset = 12;
    while (offset + 8 <= arrayBuffer.byteLength) {
      const cid = String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
      );
      const csz = view.getUint32(offset + 4, true);
      if (cid === 'fmt ' && offset + 16 <= arrayBuffer.byteLength) {
        const sr = view.getUint32(offset + 12, true);
        if (sr >= 8000 && sr <= 96000) return sr;
        break;
      }
      offset += 8 + csz + (csz % 2);
    }
  } catch {
    // ignore
  }
  return 0;
}

function createOfflineDecoder(targetSampleRate = 48000) {
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (OfflineCtx) {
    return new OfflineCtx(1, 1, targetSampleRate);
  }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  return new Ctx();
}

/**
 * Biến đổi Fourier nhanh Radix-2 tại chỗ (In-place Cooley-Tukey FFT).
 */
function fftInPlace(real, imag) {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wLenR = Math.cos(angle);
    const wLenI = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = i + k + half;
        const uR = real[evenIdx];
        const uI = imag[evenIdx];
        const vR = real[oddIdx] * wR - imag[oddIdx] * wI;
        const vI = real[oddIdx] * wI + imag[oddIdx] * wR;
        real[evenIdx] = uR + vR;
        imag[evenIdx] = uI + vI;
        real[oddIdx] = uR - vR;
        imag[oddIdx] = uI - vI;
        const nextWR = wR * wLenR - wI * wLenI;
        wI = wR * wLenI + wI * wLenR;
        wR = nextWR;
      }
    }
  }
}

/**
 * Trích xuất toàn bộ dữ liệu biểu đồ Dạng sóng (Waveform), Phổ FFT & Ảnh phổ từ Blob âm thanh.
 */
export async function analyzeAudioBlobForCharts(blob, serverMetrics = null, waveformColumns = 220) {
  const arrayBuffer = await blob.arrayBuffer();
  const wavSr = detectWavHeaderSampleRate(arrayBuffer);
  const targetSr = serverMetrics?.sample_rate || wavSr || 48000;
  const ctx = createOfflineDecoder(targetSr);
  let audioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    if (typeof ctx.close === 'function') {
      await ctx.close().catch(() => {});
    }
  }

  const sr = audioBuffer.sampleRate;
  const duration = audioBuffer.duration;
  const rawChannel = audioBuffer.getChannelData(0);
  const totalSamples = rawChannel.length;

  // 1. Tính đường bao biên độ Dạng sóng (Waveform Min/Max + RMS mỗi cột)
  const waveform = [];
  const blockSize = Math.max(1, Math.floor(totalSamples / waveformColumns));
  let globalPeak = 0;
  let globalSumSq = 0;

  for (let col = 0; col < waveformColumns; col++) {
    const start = col * blockSize;
    const end = col === waveformColumns - 1 ? totalSamples : Math.min(totalSamples, start + blockSize);
    let minVal = 0;
    let maxVal = 0;
    let sumSq = 0;
    const count = Math.max(1, end - start);

    for (let i = start; i < end; i++) {
      const v = rawChannel[i];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      const absV = Math.abs(v);
      if (absV > globalPeak) globalPeak = absV;
      sumSq += v * v;
    }
    globalSumSq += sumSq;
    waveform.push({
      min: minVal,
      max: maxVal,
      rms: Math.sqrt(sumSq / count),
    });
  }

  // 2. Tính Phổ tần số FFT (N = 2048 cho 48kHz / 1024 cho 24kHz) và Ma trận Ảnh phổ nhiệt (Spectrogram)
  const fftSize = sr >= 44100 ? 2048 : 1024;
  const halfFft = fftSize >> 1;
  const nyquist = sr / 2;
  const displayMaxHz = Math.min(nyquist, 16000);
  const maxDisplayBin = Math.max(8, Math.min(halfFft - 1, Math.round((displayMaxHz / nyquist) * (halfFft - 1))));
  const numTimeFrames = 96;
  const numFreqBands = 56;

  const windowFunc = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    windowFunc[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const avgMagBins = new Float64Array(halfFft);
  const peakMagBins = new Float64Array(halfFft);
  const spectrogram = [];

  const maxStart = Math.max(0, totalSamples - fftSize);
  const stepSamples = numTimeFrames > 1 ? maxStart / (numTimeFrames - 1) : 0;
  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);

  let validFrames = 0;
  for (let frameIdx = 0; frameIdx < numTimeFrames; frameIdx++) {
    const startIdx = Math.min(maxStart, Math.floor(frameIdx * stepSamples));
    real.fill(0);
    imag.fill(0);

    for (let i = 0; i < fftSize && startIdx + i < totalSamples; i++) {
      real[i] = rawChannel[startIdx + i] * windowFunc[i];
    }

    fftInPlace(real, imag);
    validFrames++;

    const frameMags = new Float32Array(halfFft);
    for (let b = 0; b < halfFft; b++) {
      const mag = (Math.hypot(real[b], imag[b]) * 2) / fftSize;
      frameMags[b] = mag;
      avgMagBins[b] += mag;
      if (mag > peakMagBins[b]) peakMagBins[b] = mag;
    }

    // Gom nhóm về 56 dải tần (0 -> Nyquist) theo thang dB chuẩn hóa [0..1] cho Spectrogram
    const colBands = new Float32Array(numFreqBands);
    for (let band = 0; band < numFreqBands; band++) {
      // Ánh xạ phi tuyến nhẹ ưu tiên độ chi tiết vùng giọng nói (0 - 6 kHz)
      const r0 = Math.pow(band / numFreqBands, 1.35);
      const r1 = Math.pow((band + 1) / numFreqBands, 1.35);
      const b0 = Math.max(1, Math.floor(r0 * maxDisplayBin));
      const b1 = Math.max(b0 + 1, Math.ceil(r1 * maxDisplayBin));
      let sum = 0;
      for (let b = b0; b < b1; b++) sum += frameMags[b];
      const meanMag = sum / (b1 - b0);
      const db = 20 * Math.log10(Math.max(meanMag, 1e-5));
      // Chuẩn hóa dải [-85 dB .. -5 dB] -> [0 .. 1]
      colBands[band] = Math.min(1, Math.max(0, (db + 85) / 80));
    }
    spectrogram.push(colBands);
  }

  // Rút gọn đường cong phổ FFT thành 120 mốc tần số mượt từ 40 Hz -> displayMaxHz (16,000 Hz ở bản 48 kHz)
  const numSpectrumPoints = 120;
  const spectrum = [];

  for (let i = 0; i < numSpectrumPoints; i++) {
    const ratio = i / (numSpectrumPoints - 1);
    const freqHz = 40 + ratio * (displayMaxHz - 40);
    const exactBin = (freqHz / nyquist) * (halfFft - 1);
    const bLow = Math.max(1, Math.floor(exactBin));
    const bHigh = Math.min(halfFft - 1, bLow + 1);
    const frac = exactBin - bLow;

    const avgMag =
      ((1 - frac) * avgMagBins[bLow] + frac * avgMagBins[bHigh]) / Math.max(1, validFrames);
    const pkMag = (1 - frac) * peakMagBins[bLow] + frac * peakMagBins[bHigh];

    spectrum.push({
      freqHz: Math.round(freqHz),
      meanDb: Math.max(-90, 20 * Math.log10(Math.max(avgMag, 1e-5))),
      peakDb: Math.max(-90, 20 * Math.log10(Math.max(pkMag, 1e-5))),
    });
  }

  // 3. Hợp nhất thông số từ Backend (hoặc tính dự phòng phía Client nếu không có)
  const globalRms = Math.sqrt(globalSumSq / Math.max(1, totalSamples));
  const peakDb = 20 * Math.log10(Math.max(globalPeak, 1e-6));
  const rmsDb = 20 * Math.log10(Math.max(globalRms, 1e-6));

  const mergedMetrics = {
    duration_sec: Number(duration.toFixed(2)),
    sample_rate: sr,
    channels: audioBuffer.numberOfChannels,
    bit_depth: 16,
    peak_amplitude: Number(globalPeak.toFixed(4)),
    peak_dbfs: Number(peakDb.toFixed(2)),
    rms_amplitude: Number(globalRms.toFixed(4)),
    rms_dbfs: Number(rmsDb.toFixed(2)),
    crest_factor_db: Number(Math.max(0, peakDb - rmsDb).toFixed(2)),
    snr_db: 40.0,
    f0_mean_hz: 0,
    f0_min_hz: 0,
    f0_max_hz: 0,
    spectral_centroid_hz: 0,
    spectral_bandwidth_hz: 0,
    spectral_rolloff_hz: 0,
    band_low_pct: 25,
    band_mid_pct: 60,
    band_high_pct: 15,
    ...(serverMetrics || {}),
  };

  return {
    metrics: mergedMetrics,
    waveform,
    spectrum,
    spectrogram,
    nyquistHz: displayMaxHz,
  };
}

