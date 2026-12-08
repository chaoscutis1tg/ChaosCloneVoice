/**
 * ============================================================================
 * MODULE: components/VoiceMicRecorder.jsx (Thu Âm Mẫu Giọng Trực Tiếp Từ Micro)
 * ĐÂY LÀ MODULE GÌ:
 *   Cho phép thu âm giọng mẫu trực tiếp trên trình duyệt không cần phần mềm ngoài:
 *   - Tắt bộ lọc nén hội nghị (Echo/Noise/AutoGain) của trình duyệt để lấy trọn dải
 *     âm ngực trầm tự nhiên của Micro phòng thu / tai nghe.
 *   - Hiển thị đồng hồ thời gian (khuyên dùng 5–10 giây) + thanh VU Meter sóng âm
 *     màu Xanh Biển thời gian thực.
 *   - Tự động giải mã và xuất file chuẩn `WAV 24kHz 16-bit Mono PCM` ngay trên trình duyệt,
 *     hỗ trợ nghe thử lại bằng `OceanAudioPlayer` và điền sẵn câu mẫu chuẩn thanh điệu.
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, RotateCcw, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import OceanAudioPlayer from './OceanAudioPlayer';

const SAMPLE_READING_SCRIPT =
  'Xin chào mọi người, hôm nay thời tiết thật dễ chịu, chúc các bạn một ngày làm việc tràn đầy năng lượng.';

function encodePcm16WavBuffer(float32Samples, sampleRate) {
  const numSamples = float32Samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat = 1 (Linear PCM)
  view.setUint16(22, 1, true);  // Mono = 1 channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true);  // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, float32Samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, Math.round(int16), true);
    offset += 2;
  }
  return buffer;
}

export default function VoiceMicRecorder({ onRecordedFile, onApplySamplePrompt }) {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [meterPct, setMeterPct] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [recError, setRecError] = useState('');

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const timerRef = useRef(null);
  const chunksRef = useRef([]);
  const previewUrlRef = useRef('');

  const cleanupActiveStream = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupActiveStream();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const convertBlobToWav24k = async (rawBlob) => {
    const arrayBuf = await rawBlob.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const decodeCtx = new Ctx();
    let decoded;
    try {
      decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    } finally {
      await decodeCtx.close().catch(() => {});
    }

    const targetSr = 24000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetSr));
    let monoSamples;

    if (typeof OfflineAudioContext !== 'undefined') {
      const offline = new OfflineAudioContext(1, frameCount, targetSr);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      monoSamples = rendered.getChannelData(0);
    } else {
      monoSamples = decoded.getChannelData(0);
    }

    const wavBuffer = encodePcm16WavBuffer(monoSamples, targetSr);
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
    const wavFile = new File([wavBuffer], `ThuAm_Micro_${stamp}_24kHz.wav`, {
      type: 'audio/wav',
    });
    return { wavFile, durationSec: monoSamples.length / targetSr };
  };

  const startRecording = async () => {
    setRecError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setRecError(
        'Trình duyệt chặn Micro trên kết nối LAN không HTTPS. Hãy thu trực tiếp trên máy chủ (localhost:5173) hoặc chọn tab "Tải file âm thanh".'
      );
      return;
    }

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = stream;
      chunksRef.current = [];

      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const timeDomain = new Float32Array(analyser.fftSize);
      const updateMeter = () => {
        analyser.getFloatTimeDomainData(timeDomain);
        let sumSq = 0;
        for (let i = 0; i < timeDomain.length; i++) {
          sumSq += timeDomain[i] * timeDomain[i];
        }
        const rms = Math.sqrt(sumSq / timeDomain.length);
        const pct = Math.min(100, Math.round(Math.pow(rms * 4.5, 0.65) * 100));
        setMeterPct(pct);
        rafRef.current = requestAnimationFrame(updateMeter);
      };
      rafRef.current = requestAnimationFrame(updateMeter);

      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : undefined;

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        cleanupActiveStream();
        setIsRecording(false);
        setMeterPct(0);
        if (!chunksRef.current.length) return;

        setIsProcessing(true);
        try {
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          const { wavFile, durationSec } = await convertBlobToWav24k(blob);
          if (durationSec < 0.8) {
            setRecError('Đoạn thu âm quá ngắn (< 1 giây). Vui lòng thu mẫu dài khoảng 5–10 giây.');
            return;
          }
          if (previewUrlRef.current) {
            URL.revokeObjectURL(previewUrlRef.current);
          }
          const nextUrl = URL.createObjectURL(wavFile);
          previewUrlRef.current = nextUrl;
          setPreviewUrl(nextUrl);
          setRecordedDuration(durationSec);
          onRecordedFile?.(wavFile);
        } catch (err) {
          setRecError(`Không thể xử lý bản thu Micro: ${err.message || 'Lỗi giải mã âm thanh'}`);
        } finally {
          setIsProcessing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(150);
      setIsRecording(true);
      setElapsedSec(0);

      const t0 = Date.now();
      timerRef.current = setInterval(() => {
        const sec = (Date.now() - t0) / 1000;
        setElapsedSec(sec);
        if (sec >= 15.0 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 100);
    } catch (err) {
      cleanupActiveStream();
      setRecError(
        err?.name === 'NotAllowedError'
          ? 'Bạn chưa cấp quyền sử dụng Micro trên trình duyệt. Hãy bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép Micro.'
          : `Không mở được Micro: ${err?.message || 'Kiểm tra kết nối thiết bị thu âm'}`
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupActiveStream();
      setIsRecording(false);
    }
  };

  const resetRecording = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreviewUrl('');
    setRecordedDuration(0);
    setElapsedSec(0);
    setRecError('');
    onRecordedFile?.(null);
  };

  const isIdealLength = elapsedSec >= 4.5 && elapsedSec <= 11.5;

  return (
    <div
      className="sub-drawer"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.55rem',
        padding: '0.72rem 0.82rem',
        background: isRecording ? 'rgba(14, 165, 233, 0.10)' : 'rgba(7, 13, 24, 0.78)',
        borderColor: isRecording ? 'rgba(56, 189, 248, 0.45)' : undefined,
      }}
    >
      {/* Gợi ý câu đọc mẫu 6 giây đủ thanh điệu Tiếng Việt */}
      <div
        style={{
          padding: '0.45rem 0.62rem',
          borderRadius: '8px',
          background: 'rgba(14, 165, 233, 0.07)',
          border: '1px dashed rgba(56, 189, 248, 0.25)',
          fontSize: '0.74rem',
          color: '#cbd5e1',
          lineHeight: 1.45,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', marginBottom: '0.2rem' }}>
          <span style={{ fontWeight: 600, color: '#7dd3fc', fontSize: '0.71rem' }}>
            Câu mẫu gợi ý đọc thu âm (6–8 giây):
          </span>
          {onApplySamplePrompt && (
            <button
              type="button"
              onClick={() => onApplySamplePrompt(SAMPLE_READING_SCRIPT)}
              className="tag-pill"
              style={{ fontSize: '0.67rem', padding: '0.12rem 0.48rem' }}
              title="Điền sẵn câu này vào ô Lời thoại mẫu bên dưới để độ giống giọng đạt 100%"
            >
              <Sparkles size={11} color="#2dd4bf" style={{ marginRight: '3px', verticalAlign: 'middle' }} />
              Điền vào lời mẫu
            </button>
          )}
        </div>
        <span style={{ fontStyle: 'italic', color: '#e0f2fe' }}>"{SAMPLE_READING_SCRIPT}"</span>
      </div>

      {/* Nút Thu âm / Dừng + Thanh đo VU Meter trực tiếp */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.55rem', flexWrap: 'wrap' }}>
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            disabled={isProcessing}
            className="btn-secondary"
            style={{
              flex: '1 1 170px',
              justifyContent: 'center',
              background: 'rgba(14, 165, 233, 0.20)',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              color: '#f0f9ff',
              padding: '0.48rem 0.8rem',
            }}
          >
            <Mic size={15} color="#38bdf8" />
            <span>{previewUrl ? 'Thu âm lại mẫu khác' : 'Bắt đầu thu âm Micro (5–10s)'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="btn-secondary"
            style={{
              flex: '1 1 170px',
              justifyContent: 'center',
              background: 'rgba(239, 68, 68, 0.18)',
              borderColor: 'rgba(248, 113, 113, 0.55)',
              color: '#fecaca',
              padding: '0.48rem 0.8rem',
            }}
          >
            <Square size={14} fill="#f87171" color="#f87171" />
            <span>Dừng & Chốt bản thu ({elapsedSec.toFixed(1)}s)</span>
          </button>
        )}

        {previewUrl && !isRecording && (
          <button
            type="button"
            onClick={resetRecording}
            className="btn-secondary"
            style={{ padding: '0.45rem 0.65rem', fontSize: '0.74rem' }}
            title="Hủy bản thu này"
          >
            <RotateCcw size={13} />
            <span>Xóa</span>
          </button>
        )}
      </div>

      {isRecording && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.71rem' }}>
            <span style={{ color: '#7dd3fc', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <span
                className="status-beacon"
                style={{ background: '#ef4444', boxShadow: '0 0 8px #ef4444' }}
              />
              Đang thu trực tiếp 24kHz...
            </span>
            <span className="mono" style={{ color: isIdealLength ? '#34d399' : '#bae6fd', fontWeight: 600 }}>
              {elapsedSec.toFixed(1)}s / 15.0s {isIdealLength ? '• Đạt chuẩn ✓' : ''}
            </span>
          </div>
          <div
            style={{
              height: '7px',
              borderRadius: '999px',
              background: 'rgba(15, 28, 46, 0.9)',
              overflow: 'hidden',
              border: '1px solid rgba(56, 189, 248, 0.2)',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${meterPct}%`,
                transition: 'width 65ms linear',
                background:
                  meterPct > 90
                    ? 'linear-gradient(90deg, #38bdf8, #f59e0b)'
                    : 'linear-gradient(90deg, #0284c7, #38bdf8, #2dd4bf)',
              }}
            />
          </div>
        </div>
      )}

      {previewUrl && !isRecording && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.38rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.72rem', color: '#6ee7b7' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.32rem' }}>
              <CheckCircle2 size={13} color="#10b981" />
              Đã thu chuẩn WAV 24kHz ({recordedDuration.toFixed(1)}s) — Nghe thử trước khi lưu:
            </span>
          </div>
          <OceanAudioPlayer src={previewUrl} compact />
        </div>
      )}

      {recError && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.4rem',
            fontSize: '0.73rem',
            color: '#fca5a5',
            lineHeight: 1.4,
          }}
        >
          <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{recError}</span>
        </div>
      )}
    </div>
  );
}

