import React from 'react';

/**
 * Modern 16:9 slim-bezel desktop monitor on viewBox 400x220.
 * Features an underside USB port at (156, 129) for clean bottom-wired cable routing.
 */
export function PcMonitorSvg({
  accentColor = '#0091EA',
  statusLineColor = '#40C4FF',
  dimmed = false,
}: {
  accentColor?: string;
  statusLineColor?: string;
  dimmed?: boolean;
}) {
  return (
    <g>
      {/* Subtle stand shadow */}
      <ellipse cx="100" cy="156" rx="44" ry="4" fill="#000000" opacity="0.45" />
      {/* Stand neck */}
      <rect x="92" y="122" width="16" height="28" rx="1.5" fill="#2B3036" stroke="#474E57" strokeWidth="1" />
      {/* Thin modern flat stand base */}
      <path d="M62 150 H138 L142 155 H58 Z" fill="#3A4048" stroke="#565E68" strokeWidth="1" />
      {/* Underside USB hub port block (x=156) */}
      <rect x="149" y="122" width="14" height="7" rx="1.5" fill="#23272C" stroke="#4E5660" strokeWidth="1" />
      {/* Outer slim-bezel 16:9 monitor frame */}
      <rect x="14" y="24" width="172" height="100" rx="5.5" fill="#252A30" stroke="#58616B" strokeWidth="1.5" />
      {/* Screen display area (164 x 86 ≈ 1.9:1 / 16:9) */}
      <rect x="18" y="28" width="164" height="86" rx="2.5" fill={dimmed ? '#0F1215' : '#12161B'} />
      {/* Mini WTRP title header inside PC monitor */}
      <rect
        x="18"
        y="28"
        width="164"
        height="13"
        rx="2"
        fill={dimmed ? '#1E2730' : accentColor}
        opacity={dimmed ? 0.55 : 0.96}
      />
      {/* Tiny WTRP chamfer logo mark */}
      <path d="M23 30.5 H31 V36.5 L28.5 39 H23 Z" fill="#242424" />
      <rect x="35" y="33" width="26" height="3" rx="1" fill="#FFFFFF" opacity={dimmed ? 0.35 : 0.92} />
      {/* Tiny window controls in mock PC titlebar */}
      <rect x="163" y="33.5" width="4" height="1.4" fill="#FFFFFF" opacity="0.65" />
      <rect x="170" y="31.5" width="5" height="5" fill="none" stroke="#FFFFFF" strokeWidth="0.9" opacity="0.65" />
      {/* Clean terminal/status lines */}
      <rect x="25" y="48" width="76" height="3" rx="1" fill={statusLineColor} opacity={dimmed ? 0.25 : 0.8} />
      <rect x="25" y="56" width="112" height="2.6" rx="1" fill="#7D8793" opacity={dimmed ? 0.22 : 0.65} />
      <rect x="25" y="63" width="88" height="2.6" rx="1" fill="#7D8793" opacity={dimmed ? 0.18 : 0.5} />
      <rect x="25" y="70" width="124" height="2.6" rx="1" fill="#7D8793" opacity={dimmed ? 0.18 : 0.46} />
      <rect x="25" y="78" width="64" height="2.6" rx="1" fill={statusLineColor} opacity={dimmed ? 0.15 : 0.55} />
      {/* Mini bottom chamfered bar inside PC screen */}
      <path d="M25 94 H116 V101 L112.5 104.5 H25 Z" fill="#2D333B" />
      <rect
        x="25"
        y="94"
        width="24"
        height="10.5"
        fill={dimmed ? '#283642' : accentColor}
        opacity={dimmed ? 0.45 : 0.88}
      />
      {/* Monitor chin power LED */}
      <circle cx="176" cy="119" r="1.5" fill={dimmed ? '#525252' : '#4ADE80'} />
    </g>
  );
}

/**
 * Modern slim ~19.5:9 smartphone (84x162) on viewBox 400x220.
 * Includes centered punch-hole camera, side hardware buttons, and bottom-center USB Type-C port.
 */
export function SmartphoneSvg({
  clipId,
  children,
}: {
  clipId: string;
  children: React.ReactNode;
}) {
  return (
    <g>
      {/* Subtle grounded shadow */}
      <ellipse cx="320" cy="181" rx="28" ry="3.2" fill="#000000" opacity="0.38" />
      {/* Right-side hardware buttons (volume & power) */}
      <rect x="362" y="48" width="2.6" height="24" rx="1.2" fill="#5D6670" />
      <rect x="362" y="79" width="2.6" height="13" rx="1.2" fill="#5D6670" />
      {/* Outer slim metallic chassis */}
      <rect
        x="278"
        y="14"
        width="84"
        height="162"
        rx="13"
        fill="#272C32"
        stroke="#66707B"
        strokeWidth="1.5"
      />
      {/* Inner bezel sheen */}
      <rect
        x="280"
        y="16"
        width="80"
        height="158"
        rx="11.2"
        fill="none"
        stroke="#15181C"
        strokeWidth="1.3"
      />
      {/* Tiny speaker slit */}
      <rect x="311" y="16.4" width="18" height="1.6" rx="0.8" fill="#0F1114" />
      {/* Clipped display viewport (74 x 152) */}
      <defs>
        <clipPath id={clipId}>
          <rect x="283" y="19" width="74" height="152" rx="9.5" />
        </clipPath>
      </defs>
      <rect x="283" y="19" width="74" height="152" rx="9.5" fill="#101316" />
      <g clipPath={`url(#${clipId})`}>{children}</g>
      {/* Tiny centered punch-hole camera */}
      <circle cx="320" cy="23.5" r="1.8" fill="#090A0C" stroke="#2D333B" strokeWidth="0.6" />
      {/* Bottom-center USB Type-C port receptacle (x=312..328, center=320) */}
      <rect
        x="312"
        y="174"
        width="16"
        height="3.2"
        rx="1.5"
        fill="#0E1013"
        stroke="#525B65"
        strokeWidth="0.7"
      />
      <rect x="315" y="175.2" width="10" height="0.9" rx="0.4" fill="#3B424B" />
    </g>
  );
}

/**
 * USB cable connected from PC monitor underside port (156, 129)
 * curving cleanly beneath the stand into the phone's BOTTOM-CENTER USB-C port (320, 176).
 */
export function UsbCableBottomSvg({
  color = '#0091EA',
  secondaryColor,
  dashed = false,
  children,
}: {
  color?: string;
  secondaryColor?: string;
  dashed?: boolean;
  children?: React.ReactNode;
}) {
  const cablePath = 'M 156 146 C 156 206, 178 209, 238 209 C 296 209, 320 209, 320 196.5';
  return (
    <g>
      {/* Cable itself */}
      <path
        d={cablePath}
        fill="none"
        stroke={color}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeDasharray={dashed ? '5 4' : undefined}
      />
      {secondaryColor && (
        <path
          d={cablePath}
          fill="none"
          stroke={secondaryColor}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeDasharray="6 6"
          strokeDashoffset="3"
        />
      )}
      {children}

      {/* PC underside USB plug (straight up into port at 156,129) */}
      <rect x="150.5" y="129" width="11" height="12" rx="2" fill="#3D434B" stroke="#666F79" strokeWidth="1" />
      <rect x="153.5" y="141" width="5" height="5.5" rx="1" fill="#2A2F35" />

      {/* Phone bottom USB-C plug (straight up into bottom-center port at 320,176) */}
      <rect x="316.5" y="175.8" width="7" height="2.4" rx="0.5" fill="#9AA4B0" />
      <rect x="314.5" y="178" width="11" height="13" rx="2" fill="#3D434B" stroke="#666F79" strokeWidth="1" />
      <rect x="317.5" y="191" width="5" height="5.8" rx="1" fill="#2A2F35" />
    </g>
  );
}

/**
 * Disconnected USB-C illustration: plug is clearly UNPLUGGED below the phone's
 * bottom-center USB-C port with red dashed gap + severed cable break.
 */
export function UsbCableDisconnectedBottomSvg() {
  return (
    <g>
      {/* Left PC underside USB plug + severed cable stub */}
      <path
        d="M 156 146 C 156 202, 174 206, 206 206"
        fill="none"
        stroke="#6B7280"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path d="M 208 206 H 222" stroke="#EF5350" strokeWidth="2" strokeDasharray="3 3" />
      <rect x="150.5" y="129" width="11" height="12" rx="2" fill="#3D434B" stroke="#5A626B" strokeWidth="1" />
      <rect x="153.5" y="141" width="5" height="5.5" rx="1" fill="#2A2F35" />

      {/* Right detached USB-C plug visibly BELOW phone bottom port */}
      <path
        d="M 320 206 H 264"
        fill="none"
        stroke="#6B7280"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path d="M 260 206 H 246" stroke="#EF5350" strokeWidth="2" strokeDasharray="3 3" />
      {/* Detached vertical USB-C plug (pointing straight up toward empty port at y=176) */}
      <path d="M 320 178.5 V 185" stroke="#EF5350" strokeWidth="1.8" strokeDasharray="2 2" />
      <rect x="316.5" y="185.5" width="7" height="5" rx="0.8" fill="#94A3B8" stroke="#475569" strokeWidth="0.6" />
      <rect x="314.5" y="190.5" width="11" height="11.5" rx="2" fill="#3D434B" stroke="#666F79" strokeWidth="1" />
      <rect x="317.5" y="202" width="5" height="5" rx="1" fill="#2A2F35" />

      {/* Red cut X mark centered in cable gap */}
      <circle cx="234" cy="206" r="8.5" fill="#2B1212" stroke="#EF5350" strokeWidth="1.3" />
      <path d="M 230.5 202.5 L 237.5 209.5 M 237.5 202.5 L 230.5 209.5" stroke="#EF5350" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  );
}
