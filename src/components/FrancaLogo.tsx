import React from 'react';

interface FrancaLogoProps {
  compact?: boolean;
  showTagline?: boolean;
}

export const FrancaLogo: React.FC<FrancaLogoProps> = ({
  compact = false,
  showTagline = false,
}) => {
  return (
    <div className="flex items-center gap-3 select-none min-w-0">
      <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-[#1D4ED8] via-[#4338CA] to-[#5B21B6] shadow-sm shadow-[#1D4ED8]/25 shrink-0">
        <svg
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-7 h-7"
          aria-hidden="true"
        >
          {/* Gold orbital ellipse */}
          <ellipse
            cx="20"
            cy="20"
            rx="15"
            ry="7.5"
            transform="rotate(-28 20 20)"
            stroke="#EAB308"
            strokeWidth="1.6"
            strokeOpacity="0.95"
          />
          {/* Inner crystalline star */}
          <path
            d="M20 7.5L22.7 16.3L31.5 19L22.7 21.7L20 30.5L17.3 21.7L8.5 19L17.3 16.3L20 7.5Z"
            fill="#FFFFFF"
            fillOpacity="0.96"
          />
          <circle cx="20" cy="19" r="2.2" fill="#1D4ED8" />
        </svg>
      </div>

      {!compact && (
        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-lg font-bold tracking-tight text-[#0F1D40] whitespace-nowrap">
              FRANCA
            </span>
          </div>
          {showTagline && (
            <p className="text-[11px] font-medium text-[#4E5D82] truncate leading-tight">
              Your Intelligent Digital Bestie
            </p>
          )}
        </div>
      )}
    </div>
  );
};
