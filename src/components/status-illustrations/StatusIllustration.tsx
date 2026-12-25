import { useId } from 'react';
import { ConnectionMode } from '../../shared/types';
import { Icon } from '../Icon';
import {
  PcMonitorSvg,
  SmartphoneSvg,
  UsbCableBottomSvg,
  UsbCableDisconnectedBottomSvg,
} from './DeviceHardwareFrame';

interface StatusIllustrationProps {
  mode: ConnectionMode;
  activeSlot?: 'a' | 'b' | null;
  model?: string | null;
  sideloadPercent?: number | null;
}

interface AccentBadge {
  icon: string;
  leftPct: number;
  topPct: number;
  colorClass: string;
  bgClass: string;
  size?: number;
}

/**
 * Overlay badges stay strictly inside the open gap between PC monitor (right edge ~46.5%)
 * and smartphone (left edge ~69.5%) so they never overlap either hardware frame.
 */
function getAccents(mode: ConnectionMode): AccentBadge[] {
  switch (mode) {
    case 'disconnected':
      return [
        { icon: 'usb_off', leftPct: 58, topPct: 41, colorClass: 'text-red-300', bgClass: 'bg-red-950/95 border-red-400/75', size: 16 },
        { icon: 'link_off', leftPct: 58, topPct: 59, colorClass: 'text-neutral-300', bgClass: 'bg-[#1D1F22]/95 border-neutral-500/55', size: 14 },
      ];
    case 'unauthorized':
      return [
        { icon: 'phonelink_lock', leftPct: 58, topPct: 41, colorClass: 'text-amber-300', bgClass: 'bg-amber-950/95 border-amber-400/75', size: 16 },
        { icon: 'verified_user', leftPct: 58, topPct: 59, colorClass: 'text-sky-300', bgClass: 'bg-sky-950/95 border-sky-400/65', size: 14 },
      ];
    case 'offline':
      return [
        { icon: 'sync_problem', leftPct: 58, topPct: 41, colorClass: 'text-orange-300', bgClass: 'bg-orange-950/95 border-orange-400/75', size: 16 },
        { icon: 'usb', leftPct: 58, topPct: 59, colorClass: 'text-amber-300', bgClass: 'bg-amber-950/95 border-amber-400/65', size: 14 },
      ];
    case 'adb-system':
      return [
        { icon: 'android', leftPct: 58, topPct: 41, colorClass: 'text-emerald-300', bgClass: 'bg-emerald-950/95 border-emerald-400/75', size: 15 },
        { icon: 'usb', leftPct: 58, topPct: 59, colorClass: 'text-emerald-300', bgClass: 'bg-emerald-950/95 border-emerald-400/75', size: 14 },
      ];
    case 'adb-recovery':
      return [
        { icon: 'settings_backup_restore', leftPct: 58, topPct: 41, colorClass: 'text-sky-300', bgClass: 'bg-sky-950/95 border-sky-400/75', size: 15 },
        { icon: 'usb', leftPct: 58, topPct: 59, colorClass: 'text-[#40C4FF]', bgClass: 'bg-sky-950/95 border-sky-400/75', size: 14 },
      ];
    case 'adb-sideload':
      return [
        { icon: 'folder_zip', leftPct: 58, topPct: 41, colorClass: 'text-amber-200', bgClass: 'bg-[#0277BD]/95 border-[#40C4FF]', size: 16 },
        { icon: 'system_update', leftPct: 58, topPct: 59, colorClass: 'text-[#80D8FF]', bgClass: 'bg-sky-950/95 border-sky-400/75', size: 14 },
      ];
    case 'fastboot':
      return [
        { icon: 'bolt', leftPct: 58, topPct: 41, colorClass: 'text-amber-300', bgClass: 'bg-amber-950/95 border-amber-400/80', size: 16 },
        { icon: 'terminal', leftPct: 58, topPct: 59, colorClass: 'text-amber-200', bgClass: 'bg-amber-950/95 border-amber-400/65', size: 14 },
      ];
    case 'fastbootd':
    default:
      return [
        { icon: 'developer_board', leftPct: 58, topPct: 41, colorClass: 'text-orange-300', bgClass: 'bg-orange-950/95 border-orange-400/75', size: 15 },
        { icon: 'bolt', leftPct: 58, topPct: 59, colorClass: 'text-[#40C4FF]', bgClass: 'bg-[#1D2A33]/95 border-orange-400/80', size: 15 },
      ];
  }
}

export function StatusIllustration({
  mode,
  activeSlot,
  model,
  sideloadPercent,
}: StatusIllustrationProps) {
  const clipId = useId();
  const slotText = activeSlot ? activeSlot.toUpperCase() : 'A';
  const shortModel = model ? model.slice(0, 8).toUpperCase() : 'DEVICE';
  const pct =
    typeof sideloadPercent === 'number' && Number.isFinite(sideloadPercent)
      ? Math.max(0, Math.min(100, Math.round(sideloadPercent)))
      : null;

  const accents = getAccents(mode);

  return (
    <div className="relative w-full max-w-full aspect-[400/220] bg-[#121518] border border-[#2E343B] overflow-hidden select-none">
      <svg
        viewBox="0 0 400 220"
        className="w-full h-full block"
        role="img"
        aria-label={`接続状態イラスト: ${mode}`}
      >
        <defs>
          <radialGradient id={`${clipId}-bg`} cx="50%" cy="46%" r="65%">
            <stop offset="0%" stopColor="#1B2229" />
            <stop offset="100%" stopColor="#0F1215" />
          </radialGradient>
          <linearGradient id={`${clipId}-android`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0D4F4A" />
            <stop offset="55%" stopColor="#0D2C3A" />
            <stop offset="100%" stopColor="#0B1922" />
          </linearGradient>
        </defs>

        <rect width="400" height="220" fill={`url(#${clipId}-bg)`} />

        {/* Subtle corner anchor dots */}
        <g fill="#2A333D" opacity="0.45">
          <circle cx="16" cy="14" r="1" />
          <circle cx="232" cy="14" r="1" />
          <circle cx="384" cy="14" r="1" />
          <circle cx="16" cy="206" r="1" />
          <circle cx="384" cy="206" r="1" />
        </g>

        {/* Modern 16:9 desktop PC monitor */}
        <PcMonitorSvg
          dimmed={mode === 'disconnected'}
          accentColor={
            mode === 'fastboot'
              ? '#F59E0B'
              : mode === 'fastbootd'
                ? '#F97316'
                : mode === 'adb-system'
                  ? '#10B981'
                  : mode === 'offline'
                    ? '#D97706'
                    : '#0091EA'
          }
          statusLineColor={
            mode === 'fastboot' || mode === 'fastbootd'
              ? '#FBBF24'
              : mode === 'adb-system'
                ? '#34D399'
                : '#40C4FF'
          }
        />

        {/* Bottom-wired USB Type-C cable (or clearly unplugged in disconnected mode) */}
        {mode === 'disconnected' && <UsbCableDisconnectedBottomSvg />}
        {mode === 'unauthorized' && <UsbCableBottomSvg color="#F59E0B" dashed />}
        {mode === 'offline' && (
          <UsbCableBottomSvg color="#78716C">
            <circle cx="195" cy="208" r="2.8" fill="#FBBF24" />
            <circle cx="209" cy="209" r="2.8" fill="#F59E0B" />
            <circle cx="268" cy="209" r="2.2" fill="#52525B" />
            <circle cx="282" cy="208.5" r="2.2" fill="#52525B" />
          </UsbCableBottomSvg>
        )}
        {mode === 'adb-system' && (
          <UsbCableBottomSvg color="#10B981">
            <circle cx="202" cy="208.5" r="2.4" fill="#6EE7B7" />
            <circle cx="276" cy="208.5" r="2.4" fill="#6EE7B7" />
          </UsbCableBottomSvg>
        )}
        {mode === 'adb-recovery' && <UsbCableBottomSvg color="#0091EA" />}
        {mode === 'adb-sideload' && (
          <UsbCableBottomSvg color="#0091EA" secondaryColor="#7DD3FC">
            {/* Flow arrows along bottom cable toward smartphone */}
            <polygon points="212,205 219,209 212,213" fill="#40C4FF" />
            <polygon points="262,205 269,209 262,213" fill="#40C4FF" />
          </UsbCableBottomSvg>
        )}
        {mode === 'fastboot' && <UsbCableBottomSvg color="#F59E0B" />}
        {mode === 'fastbootd' && (
          <UsbCableBottomSvg color="#0091EA" secondaryColor="#F97316" />
        )}

        {/* Slim ~19.5:9 smartphone (screen x=283..357, y=19..171, center=320) */}
        <SmartphoneSvg clipId={`${clipId}-screen`}>
          {/* 1. disconnected */}
          {mode === 'disconnected' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#0B0C0E" />
              <line x1="298" y1="90" x2="342" y2="90" stroke="#282E36" strokeWidth="1.5" strokeDasharray="3 3" />
              <text x="320" y="106" textAnchor="middle" fill="#525C68" fontSize="6.5" fontFamily="monospace">
                NO DEVICE
              </text>
            </g>
          )}

          {/* 2. unauthorized: Android USB debugging permission dialog */}
          {mode === 'unauthorized' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#172027" />
              <rect x="283" y="19" width="74" height="152" fill="#000000" opacity="0.52" />
              <rect x="287" y="48" width="66" height="90" rx="6" fill="#25292E" stroke="#475569" strokeWidth="0.9" />
              <text x="320" y="61" textAnchor="middle" fill="#F8FAFC" fontSize="5.4" fontWeight="700">
                USB デバッグ許可?
              </text>
              <rect x="292" y="66" width="56" height="18" rx="2" fill="#14181D" />
              <text x="320" y="74" textAnchor="middle" fill="#7DD3FC" fontSize="4.1" fontFamily="monospace">
                RSA 4A:F2:9C:11
              </text>
              <text x="320" y="80.5" textAnchor="middle" fill="#64748B" fontSize="4" fontFamily="monospace">
                C8:0B:33:E1:5A
              </text>
              {/* Blue checked "Always allow" */}
              <rect x="293" y="91" width="6.5" height="6.5" rx="1" fill="#0091EA" />
              <path d="M294.4 94.3 L295.8 95.7 L298.3 92.6" fill="none" stroke="#FFFFFF" strokeWidth="1.1" />
              <text x="303" y="96.2" fill="#CBD5E1" fontSize="4.8">
                常に許可
              </text>
              {/* Buttons */}
              <rect x="292" y="112" width="26" height="13" rx="2.5" fill="#374151" />
              <text x="305" y="120.3" textAnchor="middle" fill="#D1D5DB" fontSize="4.5">
                取消
              </text>
              <rect x="321" y="112" width="27" height="13" rx="2.5" fill="#0091EA" />
              <text x="334.5" y="120.3" textAnchor="middle" fill="#FFFFFF" fontSize="4.8" fontWeight="700">
                許可
              </text>
            </g>
          )}

          {/* 3. offline */}
          {mode === 'offline' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#171411" />
              <circle cx="320" cy="86" r="20" fill="none" stroke="#44403C" strokeWidth="3.5" />
              <path d="M320 66 A20 20 0 0 1 338 78" fill="none" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M320 75 L330 93 H310 Z" fill="#F59E0B" />
              <rect x="319" y="81.5" width="2" height="5.5" rx="0.8" fill="#171411" />
              <circle cx="320" cy="89.5" r="1.2" fill="#171411" />
              <text x="320" y="122" textAnchor="middle" fill="#FBBF24" fontSize="6.8" fontWeight="700" fontFamily="monospace">
                OFFLINE
              </text>
              <text x="320" y="133" textAnchor="middle" fill="#A8A29E" fontSize="4.8">
                USB 再接続を推奨
              </text>
            </g>
          )}

          {/* 4. adb-system: Android Home screen */}
          {mode === 'adb-system' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill={`url(#${clipId}-android)`} />
              {/* Status bar split cleanly around punch-hole */}
              <text x="289" y="26" fill="#E2E8F0" fontSize="4.5" fontFamily="monospace">12:00</text>
              <rect x="342" y="22.3" width="8" height="4" rx="0.7" fill="none" stroke="#E2E8F0" strokeWidth="0.6" />
              <rect x="343" y="23.2" width="4.8" height="2" fill="#34D399" />
              {/* USB debugging notification chip */}
              <rect x="288" y="34" width="64" height="11.5" rx="5.5" fill="#064E3B" stroke="#34D399" strokeWidth="0.6" />
              <circle cx="294" cy="39.8" r="1.8" fill="#34D399" />
              <text x="299" y="41.4" fill="#D1FAE5" fontSize="4.3" fontWeight="600">
                USB デバッグ中
              </text>
              {/* Search pill */}
              <rect x="289" y="54" width="62" height="10" rx="5" fill="#FFFFFF" opacity="0.16" />
              <circle cx="295" cy="59" r="1.9" fill="none" stroke="#E2E8F0" strokeWidth="0.7" />
              {/* 4x2 app icon grid */}
              {[0, 1, 2, 3].map((col) => (
                <g key={col}>
                  <circle cx={294.5 + col * 17} cy={81} r={5.4} fill={['#3B82F6', '#10B981', '#F59E0B', '#EC4899'][col]} opacity="0.92" />
                  <circle cx={294.5 + col * 17} cy={100} r={5.4} fill={['#8B5CF6', '#06B6D4', '#EF4444', '#6366F1'][col]} opacity="0.92" />
                  <circle cx={294.5 + col * 17} cy={119} r={5.4} fill={['#22C55E', '#64748B', '#F97316', '#14B8A6'][col]} opacity="0.85" />
                </g>
              ))}
              {/* Dock */}
              <rect x="287" y="138" width="66" height="17" rx="5" fill="#000000" opacity="0.32" />
              {[0, 1, 2, 3].map((col) => (
                <circle key={`d${col}`} cx={294.5 + col * 17} cy={146.5} r={4.8} fill="#E2E8F0" opacity="0.82" />
              ))}
              {/* Gesture bar */}
              <rect x="308" y="164" width="24" height="1.8" rx="0.9" fill="#FFFFFF" opacity="0.7" />
            </g>
          )}

          {/* 5. adb-recovery: TWRP/WTRP 2x4 chamfered tiles screen (no punch-hole label overlap) */}
          {mode === 'adb-recovery' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#1A1A1A" />
              {/* Black status bar with slot left and REC right of punch-hole */}
              <rect x="283" y="19" width="74" height="11" fill="#000000" />
              <text x="288" y="26.3" fill="#CBD5E1" fontSize="4.6" fontFamily="monospace">
                {slotText}
              </text>
              <text x="352" y="26.3" textAnchor="end" fill="#7DD3FC" fontSize="4.3" fontFamily="monospace">
                REC
              </text>
              {/* Cyan header bar */}
              <rect x="283" y="30" width="74" height="15" fill="#0091EA" />
              <path d="M287 33 H295 V39.5 L292.5 42 H287 Z" fill="#242424" />
              <text x="299" y="39.8" fill="#FFFFFF" fontSize="5.8" fontWeight="700">
                WTRP
              </text>
              {/* 2x4 chamfered grey tiles */}
              {[0, 1, 2, 3].map((row) =>
                [0, 1].map((col) => {
                  const x = 288 + col * 33.5;
                  const y = 52 + row * 24.5;
                  return (
                    <path
                      key={`${row}-${col}`}
                      d={`M${x},${y} H${x + 30.5} V${y + 15.5} L${x + 26},${y + 20} H${x} Z`}
                      fill="#666666"
                    />
                  );
                })
              )}
              {/* Bottom 3-button nav */}
              <rect x="283" y="156" width="74" height="15" fill="#000000" />
              <polygon points="301,160.5 296,163.5 301,166.5" fill="none" stroke="#CBD5E1" strokeWidth="0.9" />
              <path d="M317 163.5 L320 160.5 L323 163.5 V166.5 H317 Z" fill="none" stroke="#CBD5E1" strokeWidth="0.9" />
              <path d="M338 161 H344 M338 163.5 H344 M338 166 H344" stroke="#CBD5E1" strokeWidth="0.9" />
            </g>
          )}

          {/* 6. adb-sideload: live % synced progress bar */}
          {mode === 'adb-sideload' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#151618" />
              <rect x="283" y="19" width="74" height="25" fill="#0091EA" />
              <text x="320" y="34.5" textAnchor="middle" fill="#FFFFFF" fontSize="5.4" fontWeight="700">
                ADB Sideload
              </text>
              <text x="320" y="41.5" textAnchor="middle" fill="#E0F2FE" fontSize="5.3" fontWeight="700" fontFamily="monospace">
                {pct !== null ? `${pct}%` : 'WAIT'}
              </text>
              {/* Log box */}
              <rect x="287" y="50" width="66" height="52" fill="#0B0C0E" stroke="#2D333B" strokeWidth="0.7" />
              <text x="290" y="59" fill="#38BDF8" fontSize="4.1" fontFamily="monospace">Starting sideload</text>
              <text x="290" y="67" fill="#94A3B8" fontSize="3.9" fontFamily="monospace">feature enabled.</text>
              <text x="290" y="79" fill="#E2E8F0" fontSize="4.2" fontFamily="monospace">
                {pct !== null ? `serving (~${pct}%)` : 'waiting zip...'}
              </text>
              <text x="290" y="90" fill="#4ADE80" fontSize="4.2" fontFamily="monospace">
                slot: {slotText}
              </text>
              {/* Progress bar */}
              <rect x="287" y="110" width="66" height="7.5" rx="1" fill="#27323C" />
              <rect
                x="287"
                y="110"
                width={pct !== null ? Math.max(4, (66 * pct) / 100) : 24}
                height="7.5"
                rx="1"
                fill={pct !== null ? '#40C4FF' : '#0284C7'}
              />
              {/* Bottom Cancel chamfer bar */}
              <path d="M287 146 H353 V156 L349 160 H287 Z" fill="#262626" stroke="#525252" strokeWidth="0.7" />
              <path d="M288 147 H306 V156 L303 159 H288 Z" fill="#0091EA" />
              <text x="328" y="155" textAnchor="middle" fill="#D4D4D8" fontSize="4.9">
                Cancel
              </text>
            </g>
          )}

          {/* 7. fastboot */}
          {mode === 'fastboot' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#050608" />
              {/* Right edge key markers */}
              <polygon points="356,56 351.5,59.5 356,63" fill="#F59E0B" />
              <polygon points="356,82 351.5,85.5 356,89" fill="#94A3B8" />
              <rect x="289" y="45" width="58" height="2.6" fill="#F59E0B" />
              <text x="318" y="62" textAnchor="middle" fill="#FBBF24" fontSize="10.2" fontWeight="800" fontFamily="monospace" letterSpacing="0.5">
                FASTBOOT
              </text>
              <rect x="289" y="67" width="58" height="0.9" fill="#4B5563" />
              <text x="290" y="88" fill="#94A3B8" fontSize="4.3" fontFamily="monospace">
                PRD: {shortModel}
              </text>
              <text x="290" y="98" fill="#38BDF8" fontSize="4.3" fontFamily="monospace">
                SLOT: {slotText}
              </text>
              <text x="290" y="108" fill="#4ADE80" fontSize="4.3" fontFamily="monospace">
                BOOTLOADER
              </text>
              <text x="290" y="118" fill="#FBBF24" fontSize="4.3" fontFamily="monospace">
                LOCK: CHECK
              </text>
              <rect x="289" y="148" width="62" height="12" rx="2" fill="#18181B" />
              <text x="320" y="156" textAnchor="middle" fill="#A1A1AA" fontSize="4.1" fontFamily="monospace">
                VOL / PWR
              </text>
            </g>
          )}

          {/* 8. fastbootd */}
          {mode === 'fastbootd' && (
            <g>
              <rect x="283" y="19" width="74" height="152" fill="#0B0D10" />
              <text x="320" y="41" textAnchor="middle" fill="#FB923C" fontSize="9.2" fontWeight="800" fontFamily="monospace">
                fastbootd
              </text>
              <line x1="289" y1="46" x2="351" y2="46" stroke="#F97316" strokeWidth="1" />
              <text x="290" y="57" fill="#94A3B8" fontSize="4" fontFamily="monospace">
                PRD: {shortModel}
              </text>
              <text x="290" y="64" fill="#38BDF8" fontSize="4" fontFamily="monospace">
                SLOT: {slotText}
              </text>
              {/* Blue highlight menu bar */}
              <rect x="286" y="75" width="68" height="14" fill="#0091EA" />
              <text x="291" y="83.7" fill="#FFFFFF" fontSize="4.6" fontWeight="700">
                Reboot system
              </text>
              <text x="291" y="100" fill="#CBD5E1" fontSize="4.5">
                Enter recovery
              </text>
              <text x="291" y="115" fill="#CBD5E1" fontSize="4.5">
                Bootloader
              </text>
              <text x="291" y="130" fill="#CBD5E1" fontSize="4.5">
                Power off
              </text>
              <text x="320" y="157" textAnchor="middle" fill="#64748B" fontSize="3.9" fontFamily="monospace">
                USERSPACE
              </text>
            </g>
          )}
        </SmartphoneSvg>
      </svg>

      {/* Crisp local Material Symbols FILL:1 accent overlays in clear central gap */}
      {accents.map((acc, idx) => (
        <span
          key={`${mode}-${idx}`}
          style={{
            left: `${acc.leftPct}%`,
            top: `${acc.topPct}%`,
            transform: 'translate(-50%, -50%)',
          }}
          className={`pointer-events-none absolute inline-flex h-7 w-7 items-center justify-center rounded-full border shadow-md ${acc.bgClass}`}
          aria-hidden="true"
        >
          <Icon name={acc.icon} size={acc.size ?? 15} className={acc.colorClass} />
        </span>
      ))}
    </div>
  );
}
