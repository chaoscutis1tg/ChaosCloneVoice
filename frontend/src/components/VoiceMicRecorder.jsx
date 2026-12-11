/**
 * ============================================================================
 * MODULE: components/VoiceMicRecorder.jsx
 * Thu Âm Mẫu Giọng Trực Tiếp Từ Micro Chuẩn WAV 24kHz (Pastel Fox v2)
 * ============================================================================
 */

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, RotateCcw, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import { ChaoMascot } from './brand';
import { GUIDED_MIC_SCRIPTS } from '../services/api';
import { useChaoTheme } from '../utils/theme';
import OceanAudioPlayer from './OceanAudioPlayer';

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
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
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
  const { theme } = useChaoTheme();
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [meterPct, setMeterPct] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [recError, setRecError] = useState('');
  const [selectedPromptId, setSelectedPromptId] = useState(GUIDED_MIC_SCRIPTS[0].id);

  const activePrompt =
    GUIDED_MIC_SCRIPTS.find((p) => p.id === selectedPromptId) || GUIDED_MIC_SCRIPTS[0];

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
        'Trình duyệt chặn Micro trên kết nối LAN không HTTPS. Hãy thu trực tiếp trên máy chủ hoặc chọn tab "Tải file".'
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
        gap: '0.6rem',
        background: isRecording ? 'var(--cs-primary-soft)' : 'var(--cs-well-bg)',
        borderColor: isRecording ? 'var(--cs-primary)' : undefined,
      }}
    >
      {/* Kịch bản đọc dẫn đường phân loại theo phong cách + Linh vật Cáo lắng nghe */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.42rem',
          padding: '0.55rem 0.68rem',
          borderRadius: '10px',
          background: 'var(--cs-card-bg)',
          border: '1px dashed var(--cs-border-control)',
          fontSize: '0.76rem',
          lineHeight: 1.48,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.28rem', flexWrap: 'wrap' }}>
            {GUIDED_MIC_SCRIPTS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => setSelectedPromptId(pr.id)}
                className={`tag-pill ${selectedPromptId === pr.id ? 'pause' : ''}`}
                style={{
                  fontSize: '0.68rem',
                  padding: '0.12rem 0.44rem',
                  borderColor: selectedPromptId === pr.id ? 'var(--cs-primary)' : undefined,
                  color: selectedPromptId === pr.id ? 'var(--cs-primary-ink)' : undefined,
                  fontWeight: selectedPromptId === pr.id ? 700 : 600,
                }}
              >
                {pr.label}
              </button>
            ))}
          </div>

          {onApplySamplePrompt && (
            <button
              type="button"
              onClick={() => onApplySamplePrompt(activePrompt.text)}
              className="tag-pill"
              style={{ fontSize: '0.69rem', padding: '0.13rem 0.48rem' }}
              title="Điền sẵn câu này vào ô Lời thoại mẫu bên dưới để độ giống giọng đạt tối đa"
            >
              <Sparkles size={11} />
              <span>Điền lời mẫu</span>
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <ChaoMascot
            state={recError ? 'error' : isRecording ? 'listening' : previewUrl ? 'success' : 'welcome'}
            theme={theme}
            width={48}
            height={48}
            decorative
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <span style={{ fontStyle: 'italic', color: 'var(--cs-text)', fontSize: '0.78rem' }}>
              &ldquo;{activePrompt.text}&rdquo;
            </span>
          </div>
        </div>
      </div>

      {/* Nút Thu âm / Dừng */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.55rem', flexWrap: 'wrap' }}>
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            disabled={isProcessing}
            className="btn-generate"
            style={{ flex: '1 1 180px', minHeight: '42px', fontSize: '0.84rem' }}
          >
            <Mic size={16} />
            <span>{previewUrl ? 'Thu âm lại mẫu khác' : 'Bắt đầu thu âm Micro (5–10s)'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="btn-secondary"
            style={{
              flex: '1 1 180px',
              minHeight: '42px',
              background: 'var(--cs-error-surface)',
              borderColor: 'var(--cs-error)',
              color: 'var(--cs-error)',
              fontWeight: 700,
            }}
          >
            <Square size={14} fill="currentColor" />
            <span>Dừng & Chốt bản thu ({elapsedSec.toFixed(1)}s)</span>
          </button>
        )}

        {previewUrl && !isRecording && (
          <button
            type="button"
            onClick={resetRecording}
            className="btn-secondary"
            style={{ minHeight: '42px' }}
            title="Hủy bản thu này"
          >
            <RotateCcw size={14} />
            <span>Xóa</span>
          </button>
        )}
      </div>

      {isRecording && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', flexWrap: 'wrap', gap: '0.3rem' }}>
            <span style={{ color: 'var(--cs-primary-ink)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.38rem' }}>
              <span className="status-beacon" style={{ background: 'var(--cs-error)' }} />
              <span>
                {meterPct < 12
                  ? 'Hơi nhỏ • Đưa gần Mic hơn'
                  : meterPct > 88
                    ? 'Hơi sát Mic • Dễ bị rè'
                    : 'Âm lượng chuẩn phòng thu ✓'}
              </span>
            </span>
            <span className="mono" style={{ color: isIdealLength ? 'var(--cs-success)' : 'var(--cs-text-muted)', fontWeight: 700 }}>
              {elapsedSec.toFixed(1)}s / 15.0s {isIdealLength ? '• Đủ độ dài ✓' : ''}
            </span>
          </div>
          <div className="job-progress-track">
            <div
              style={{
                height: '100%',
                width: `${meterPct}%`,
                transition: 'width 65ms linear',
                background: meterPct > 90 ? 'var(--cs-warning)' : 'var(--cs-cta-gradient)',
              }}
            />
          </div>
        </div>
      )}

      {previewUrl && !isRecording && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--cs-success)', fontWeight: 650 }}>
            <CheckCircle2 size={14} />
            <span>Đã thu chuẩn WAV 24kHz ({recordedDuration.toFixed(1)}s) — Nghe thử trước khi lưu:</span>
          </div>
          <OceanAudioPlayer src={previewUrl} compact />
        </div>
      )}

      {recError && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.42rem',
            fontSize: '0.76rem',
            color: 'var(--cs-error)',
            lineHeight: 1.45,
          }}
        >
          <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{recError}</span>
        </div>
      )}
    </div>
  );
}
