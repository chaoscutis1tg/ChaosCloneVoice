import { chaoAsset } from './assetPaths.js';

const VARIANTS = {
  horizontal: { ratio: 527 / 108, width: 176 },
  mark: { ratio: 1, width: 40 },
  stacked: { ratio: 400 / 350, width: 180 },
};

/** Transparent logo. Pass decorative when adjacent text already names ChaoStudio. */
export default function ChaoLogo({
  theme = 'light',
  variant = 'horizontal',
  width,
  height,
  alt = 'ChaoStudio',
  decorative = false,
  baseUrl,
  className,
  style,
  ...imageProps
}) {
  const resolvedVariant = Object.hasOwn(VARIANTS, variant) ? variant : 'horizontal';
  const dimensions = VARIANTS[resolvedVariant];
  const resolvedTheme = theme === 'dark' ? 'dark' : 'light';
  const resolvedWidth = width ?? dimensions.width;
  const resolvedHeight = height ?? Math.round(Number(resolvedWidth) / dimensions.ratio);
  const source = `brand/logo-${resolvedVariant}-on-${resolvedTheme}.svg`;

  return (
    <img
      {...imageProps}
      src={chaoAsset(source, baseUrl)}
      width={resolvedWidth}
      height={resolvedHeight}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? true : undefined}
      decoding="async"
      className={className}
      style={{ maxWidth: '100%', height: 'auto', ...style }}
    />
  );
}
