import React, { useState } from 'react';

interface LogoProps {
  className?: string;
  size?: number | string;
  variant?: 'default' | 'watermark';
}

export const LogoHws: React.FC<LogoProps> = ({
  className = 'w-10 h-10',
  size,
  variant = 'default',
}) => {
  const [srcIndex, setSrcIndex] = useState(0);
  const logoSources = [
    '/assets/aistudio/1796880324205_da883f9d.jpg',
    '/logo-khws.jpg',
    '/logo.png',
    '/icon-512.png',
  ];

  const baseClasses =
    variant === 'watermark'
      ? `${className} object-contain select-none pointer-events-none mix-blend-multiply`
      : `${className} object-contain rounded-2xl bg-white shadow-sm select-none pointer-events-none`;

  if (srcIndex < logoSources.length) {
    return (
      <img
        src={logoSources[srcIndex]}
        alt="Logo Koperasi HWS"
        className={baseClasses}
        style={size ? { width: size, height: size } : undefined}
        onError={() => setSrcIndex((prev) => prev + 1)}
      />
    );
  }

  return (
    <div
      className={`${className} rounded-2xl bg-white border border-emerald-900/15 flex items-center justify-center font-black text-[#072a21] select-none pointer-events-none`}
      style={size ? { width: size, height: size } : undefined}
    >
      HWS
    </div>
  );
};

export const WatermarkHws: React.FC<{ opacity?: number }> = ({ opacity = 0.08 }) => {
  return (
    <div
      className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden z-0 select-none"
      style={{ opacity }}
    >
      <LogoHws className="w-[380px] h-[380px]" variant="watermark" />
    </div>
  );
};
