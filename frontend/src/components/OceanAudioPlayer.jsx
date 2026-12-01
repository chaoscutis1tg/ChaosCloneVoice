/**
 * ============================================================================
 * MODULE: components/OceanAudioPlayer.jsx (Trình Phát Âm Thanh Dark Ocean Đồng Bộ)
 * ĐÂY LÀ MODULE GÌ:
 *   Trình phát âm thanh tùy biến đồng bộ hoàn toàn với tông Xanh Biển Nhẹ của Phòng Thu
 *   (thay thế thanh `<audio>` màu trắng chói mặc định của trình duyệt):
 *   - Đảm bảo tại một thời điểm chỉ phát 1 nguồn âm thanh duy nhất (tự dừng câu khác).
 *   - Hỗ trợ tua nhanh trên thanh tiến trình, đổi tốc độ nghe duyệt (1x / 1.25x / 1.5x),
 *     đồng bộ kim chạy Playhead trên biểu đồ Sóng âm và hỗ trợ Phát liên tiếp (Auto-Next).
 *
 * HƯỚNG PHÁT TRIỂN TIẾP:
 *   - Bổ sung phím tắt Spacebar để Play/Pause nhanh câu đang chọn.
 * ============================================================================
 */

import { useEffect, useId, useRef, useState } from 'react';
import { Play, Pause, Volume2 } from 'lucide-react';

const PLAYBACK_RATES = [1.0, 1.25, 1.5, 0.85];

function formatTimeSec(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export default function OceanAudioPlayer({
  src,
  autoPlay = false,
  compact = false,
  playTrigger = 0,
  onProgress,
  onPlayStart,
  onEnded,
}) {
  const playerId = useId();
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rateIdx, setRateIdx] = useState(0);

  // Tự động tạm dừng nếu người dùng bấm phát ở một thẻ âm thanh khác trên trang
  useEffect(() => {
    const handleOtherPlay = (ev) => {
      if (ev.detail !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener('chaos-exclusive-play', handleOtherPlay);
    return () => window.removeEventListener('chaos-exclusive-play', handleOtherPlay);
  }, [playerId]);

  // Kích hoạt phát tự động khi có câu mới tạo xong hoặc khi chạy chế độ "Phát liền mạch tất cả"
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (autoPlay || playTrigger > 0) {
      window.dispatchEvent(new CustomEvent('chaos-exclusive-play', { detail: playerId }));
      el.currentTime = 0;
      el.play().catch(() => {
        // Trình duyệt có thể chặn autoplay nếu chưa tương tác
      });
    }
  }, [src, autoPlay, playTrigger, playerId]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (el.paused) {
      window.dispatchEvent(new CustomEvent('chaos-exclusive-play', { detail: playerId }));
      onPlayStart?.();
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleSeek = (e) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const nextRatio = parseFloat(e.target.value);
    const nextTime = nextRatio * duration;
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
    onProgress?.(nextRatio);
  };

  const cycleRate = () => {
    const nextIdx = (rateIdx + 1) % PLAYBACK_RATES.length;
    setRateIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div className={`ocean-player ${compact ? 'compact' : ''} ${isPlaying ? 'playing' : ''}`}>
      <audio
        ref={audioRef}
        src={src}
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onPlay={() => {
          setIsPlaying(true);
          onPlayStart?.();
        }}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          if (el.duration > 0) {
            onProgress?.(el.currentTime / el.duration);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          onProgress?.(0);
          onEnded?.();
        }}
      />

      <button
        type="button"
        className="ocean-play-btn"
        onClick={togglePlay}
        title={isPlaying ? 'Tạm dừng' : 'Phát âm thanh'}
      >
        {isPlaying ? <Pause size={compact ? 13 : 15} /> : <Play size={compact ? 13 : 15} style={{ marginLeft: '1px' }} />}
      </button>

      <div className="ocean-seek-wrap">
        <div className="ocean-seek-track">
          <div className="ocean-seek-fill" style={{ width: `${progressRatio * 100}%` }} />
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.002"
          value={progressRatio}
          onChange={handleSeek}
          className="ocean-seek-input"
          aria-label="Thanh tua thời gian âm thanh"
        />
      </div>

      <span className="mono ocean-time-label">
        {formatTimeSec(currentTime)} / {formatTimeSec(duration)}
      </span>

      {!compact && (
        <Volume2 size={14} color="#7dd3fc" style={{ flexShrink: 0, opacity: 0.8 }} />
      )}

      <button
        type="button"
        onClick={cycleRate}
        className="ocean-rate-btn mono"
        title="Đổi tốc độ nghe duyệt (không làm thay đổi file tải về)"
      >
        {PLAYBACK_RATES[rateIdx]}x
      </button>
    </div>
  );
}

