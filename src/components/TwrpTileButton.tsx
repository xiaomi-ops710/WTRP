import { Icon } from './Icon';

interface TwrpTileButtonProps {
  icon: string;
  label: string;
  subtitle?: string;
  badge?: string;
  title?: string;
  variant?: 'default' | 'accent' | 'danger' | 'muted';
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

export function TwrpTileButton({
  icon,
  label,
  subtitle,
  badge,
  title,
  variant = 'default',
  onClick,
  disabled = false,
  className = '',
}: TwrpTileButtonProps) {
  const variantClass =
    variant === 'accent'
      ? 'twrp-tile--accent'
      : variant === 'danger'
        ? 'twrp-tile--danger'
        : variant === 'muted'
          ? 'twrp-tile--muted'
          : '';

  return (
    <div className={`twrp-tile-shell ${className}`}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        className={`twrp-tile ${variantClass} flex flex-col items-center justify-center gap-1.5 px-2.5 py-3 text-center`}
      >
        {badge && (
          <span className="absolute top-1.5 right-2 bg-black/45 px-1.5 py-0.5 text-[9.5px] font-medium tracking-wide text-neutral-200">
            {badge}
          </span>
        )}
        <Icon
          name={icon}
          size={28}
          className={variant === 'muted' ? 'text-neutral-400/75' : 'text-white'}
        />
        <span
          className={`text-[19px] font-normal tracking-wide leading-tight truncate max-w-full ${
            variant === 'muted' ? 'text-neutral-300/80' : 'text-white'
          }`}
        >
          {label}
        </span>
        {subtitle && (
          <span className="text-[10.5px] text-neutral-200/80 leading-snug truncate max-w-full px-1">
            {subtitle}
          </span>
        )}
      </button>
    </div>
  );
}
