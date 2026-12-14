export function formatDurationAndSize(
  duration?: string | null,
  sizeFormatted?: string | null,
  emptyFallback = 'Resolving size...'
): string {
  if (duration && sizeFormatted) {
    return `${duration} · ${sizeFormatted}`;
  }
  if (duration) {
    return duration;
  }
  if (sizeFormatted) {
    return sizeFormatted;
  }
  return emptyFallback;
}
