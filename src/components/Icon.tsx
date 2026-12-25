import React from 'react';

interface IconProps {
  name: string;
  className?: string;
  size?: number;
  filled?: boolean;
  label?: string;
}

export function Icon({ name, className = '', size, filled = true, label }: IconProps) {
  const style: React.CSSProperties = {
    ...(size ? { fontSize: `${size}px` } : {}),
    fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' ${size ?? 24}`,
  };

  if (label) {
    return (
      <span
        className={`material-symbols-outlined select-none ${className}`}
        style={style}
        role="img"
        aria-label={label}
      >
        {name}
      </span>
    );
  }

  return (
    <span
      className={`material-symbols-outlined select-none ${className}`}
      style={style}
      aria-hidden="true"
    >
      {name}
    </span>
  );
}
