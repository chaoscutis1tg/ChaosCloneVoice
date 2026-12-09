/** baseUrl is the application public base, e.g. "/" or "/studio/". */
export function chaoAsset(relativePath, baseUrl) {
  const base = baseUrl ?? import.meta.env.BASE_URL ?? '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}chaostudio/${relativePath.replace(/^\/+/, '')}`;
}
