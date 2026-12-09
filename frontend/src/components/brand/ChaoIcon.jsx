import { useId } from 'react';
import { chaoAsset } from './assetPaths.js';
import { CHAO_ICON_LABELS } from './iconLabels.js';

/** Inline SVG using the same-origin external sprite. The surrounding button owns its action label. */
export default function ChaoIcon({
  name = 'waveform',
  width = 20,
  height = width,
  label,
  decorative,
  baseUrl,
  className,
  style,
  ...svgProps
}) {
  const titleId = useId();
  const resolvedName = Object.hasOwn(CHAO_ICON_LABELS, name) ? name : 'help';
  const hidden = decorative ?? !label;
  const title = label || CHAO_ICON_LABELS[resolvedName];
  const reference = `${chaoAsset('icons.svg', baseUrl)}#cs-${resolvedName}`;

  return (
    <svg
      {...svgProps}
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      role={hidden ? undefined : 'img'}
      aria-hidden={hidden ? true : undefined}
      aria-labelledby={hidden ? undefined : titleId}
      focusable="false"
      className={className}
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
    >
      {!hidden && <title id={titleId}>{title}</title>}
      <use href={reference} />
    </svg>
  );
}
