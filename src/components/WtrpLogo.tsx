interface WtrpLogoProps {
  size?: number;
  className?: string;
  title?: string;
}

/**
 * Official WTRP logo (Windows Terminal Recovery Project).
 * Exact single-source vector geometry matching src/assets/logo.svg.
 */
export function WtrpLogo({
  size = 40,
  className = '',
  title = 'WTRP — Windows Terminal Recovery Project',
}: WtrpLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      role="img"
      aria-label={title}
      className={className}
    >
      <title>{title}</title>
      {/* 背景：右下斜めカットのダークチャコール・タイル */}
      <path d="M 40,40 L 472,40 L 472,384 L 384,472 L 40,472 Z" fill="#242424" />
      {/* 左：上向きのシアン矢印 */}
      <path
        d="M 176,128 L 248,224 L 204,224 L 204,384 L 148,384 L 148,224 L 104,224 Z"
        fill="#0091EA"
      />
      {/* 右：下向きの白矢印 */}
      <path
        d="M 336,384 L 264,288 L 308,288 L 308,128 L 364,128 L 364,288 L 408,288 Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}
