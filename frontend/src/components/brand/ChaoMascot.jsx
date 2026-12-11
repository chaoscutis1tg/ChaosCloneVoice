import { chaoAsset } from './assetPaths.js';

const STATE_LABELS = {
  hero: 'Cáo Chao xanh biển pastel đang chào đón',
  welcome: 'Cáo Chao vẫy tay thân thiện',
  speaking: 'Cáo Chao đang phát thoại âm thanh',
  thinking: 'Cáo Chao đang suy nghĩ (hỏi chấm)',
  loading: 'Cáo Chao đang xử lý âm thanh',
  listening: 'Cáo Chao đang lắng nghe',
  success: 'Cáo Chao vui vẻ khi hoàn tất',
  sleeping: 'Cáo Chao đang nghỉ ngơi',
  quiet: 'Cáo Chao ở trạng thái yên lặng',
  error: 'Cáo Chao báo lỗi cần hỗ trợ',
};

const ILLUSTRATED_STATES = new Set([
  'hero', 'welcome', 'speaking', 'thinking', 'loading',
  'listening', 'success', 'sleeping', 'quiet', 'error',
]);

/**
 * appearance="3d" (mặc định): dùng bộ minh họa Cáo đeo tai nghe xanh biển pastel (WebP 512px trong suốt).
 * appearance="animated": dùng ảnh động WebP quay mượt cho trạng thái loading.
 * appearance="flat": dùng bộ SVG phẳng gọn nhẹ.
 * spin={true}: tự động bật hiệu ứng CSS xoay vòng tròn 360° (mặc định bật khi state="loading").
 * orbit: hiển thị thêm vòng quỹ đạo tròn xoay quanh linh vật khi state="loading" ở kích thước lớn (>= 72px).
 */
export default function ChaoMascot({
  state = 'hero',
  appearance = '3d',
  theme = 'light',
  width = 192,
  height = width,
  spin,
  orbit,
  alt,
  decorative = false,
  loading = 'lazy',
  baseUrl,
  className = '',
  style,
  ...imageProps
}) {
  const flat = appearance === 'flat';
  const animated = appearance === 'animated' && state === 'loading';
  const supported = Object.hasOwn(STATE_LABELS, state) && (flat || ILLUSTRATED_STATES.has(state));
  const resolvedState = supported ? state : 'hero';

  let source = `mascot/3d/chao-${resolvedState}.webp`;
  if (flat) {
    source = `mascot/flat/chao-${resolvedState}.svg`;
  } else if (animated) {
    source = 'mascot/animations/chao-loading-spin.webp';
  }

  const shouldSpin = spin ?? (resolvedState === 'loading' && !animated);
  const showOrbit = orbit ?? (resolvedState === 'loading' && Number(width) >= 72);
  const classes = [className, shouldSpin ? 'cs-mascot-spin' : ''].filter(Boolean).join(' ');

  const imgElement = (
    <img
      {...imageProps}
      src={chaoAsset(source, baseUrl)}
      width={width}
      height={height}
      alt={decorative ? '' : (alt ?? STATE_LABELS[resolvedState])}
      aria-hidden={decorative ? true : undefined}
      data-theme={theme === 'dark' ? 'dark' : 'light'}
      data-mascot-state={resolvedState}
      loading={loading}
      decoding="async"
      className={classes || undefined}
      style={{
        width: typeof width === 'number' ? `${width}px` : width,
        height: typeof height === 'number' ? `${height}px` : height,
        maxWidth: '100%',
        flexShrink: 0,
        objectFit: 'contain',
        borderRadius: shouldSpin ? '50%' : undefined,
        ...style,
      }}
    />
  );

  if (showOrbit) {
    return (
      <div
        className="cs-mascot-orbit-wrap"
        style={{
          width: typeof width === 'number' ? `${width + 24}px` : undefined,
          height: typeof height === 'number' ? `${height + 24}px` : undefined,
          flexShrink: 0,
        }}
      >
        <span className="cs-mascot-orbit-ring" aria-hidden="true" />
        <span className="cs-mascot-orbit-ring-inner" aria-hidden="true" />
        {imgElement}
      </div>
    );
  }

  return imgElement;
}
