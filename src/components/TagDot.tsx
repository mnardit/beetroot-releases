import "../styles/TagDot.css";

/**
 * A tag's colour as a small dot before its name. Nothing for a tag without a colour, or an
 * outlined dot of the same size with `reserve`, so names in a list stay aligned. The name
 * always shows next to it, so the dot is hidden from screen readers.
 */
export function TagDot({
  color,
  size,
  reserve = false,
}: {
  color: number | null | undefined;
  size: 6 | 8;
  reserve?: boolean;
}) {
  if (color == null)
    return reserve ? (
      <span className={`tag-dot tag-dot--${size} tag-dot--blank`} aria-hidden="true" />
    ) : null;
  return (
    <span
      className={`tag-dot tag-dot--${size}`}
      style={{ background: `var(--tag-${color})` }}
      aria-hidden="true"
    />
  );
}
