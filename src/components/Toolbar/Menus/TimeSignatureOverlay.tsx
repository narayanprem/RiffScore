import React from 'react';
import { TIME_SIGNATURES, TIME_SYMBOLS, type TimeSymbol } from '@/constants';
import { getFontSize } from '@/constants/SMuFL';
import { useTheme } from '@/context/ThemeContext';
import { MusicGlyph } from '../../Assets/MusicGlyph';
import DropdownOverlay from './DropdownOverlay';

import './styles/TimeSignatureOverlay.css';

interface TimeSignatureOverlayProps {
  current: string;
  currentIsSymbol: boolean; // The current meter is written as its sign
  onSelect: (timeSig: string, asSymbol: boolean) => void;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement>;
}

/** The meters in numbers, then the signs (C, cut C). */
const OPTIONS: { sig: string; symbol?: TimeSymbol }[] = [
  ...Object.keys(TIME_SIGNATURES).map((sig) => ({ sig })),
  ...Object.entries(TIME_SYMBOLS).map(([sig, symbol]) => ({ sig, symbol })),
];

const TimeSignatureOverlay: React.FC<TimeSignatureOverlayProps> = ({
  current,
  currentIsSymbol,
  onSelect,
  onClose,
  triggerRef,
}) => {
  const { theme } = useTheme();

  return (
    <DropdownOverlay onClose={onClose} triggerRef={triggerRef} width={200}>
      <div className="riff-TimeSignatureOverlay__grid">
        {OPTIONS.map(({ sig, symbol }) => {
          const [top, bottom] = sig.split('/');
          const label = symbol ? `${symbol.label} (${sig})` : sig;
          const isCurrent = current === sig && currentIsSymbol === (symbol !== undefined);
          return (
            <button
              key={label}
              onClick={() => onSelect(sig, symbol !== undefined)}
              className="riff-TimeSignatureOverlay__option"
              style={{
                backgroundColor: isCurrent ? theme.buttonHoverBackground : 'transparent',
                borderColor: isCurrent ? theme.accent : 'transparent',
                color: theme.text,
              }}
              onMouseEnter={(e) => {
                if (!isCurrent) {
                  e.currentTarget.style.backgroundColor = theme.buttonHoverBackground;
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = isCurrent
                  ? theme.buttonHoverBackground
                  : 'transparent';
              }}
            >
              <div className="riff-TimeSignatureOverlay__preview">
                <svg width="40" height="60" viewBox="0 0 40 60">
                  {/* Staff Lines (faint) */}
                  {[0, 1, 2, 3, 4].map((i) => (
                    <line
                      key={i}
                      x1="0"
                      y1={10 + i * 10}
                      x2="40"
                      y2={10 + i * 10}
                      stroke={theme.secondaryText}
                      strokeWidth="1"
                      opacity="0.3"
                    />
                  ))}

                  {symbol ? (
                    <MusicGlyph
                      x="20"
                      y="30"
                      fontSize={getFontSize(10)}
                      textAnchor="middle"
                      fill={theme.text}
                    >
                      {symbol.glyph}
                    </MusicGlyph>
                  ) : (
                    <>
                      <text
                        x="20"
                        y="28"
                        fontSize="24"
                        fontWeight="bold"
                        fontFamily="serif"
                        textAnchor="middle"
                        fill={theme.text}
                      >
                        {top}
                      </text>
                      <text
                        x="20"
                        y="48"
                        fontSize="24"
                        fontWeight="bold"
                        fontFamily="serif"
                        textAnchor="middle"
                        fill={theme.text}
                      >
                        {bottom}
                      </text>
                    </>
                  )}
                </svg>
              </div>
              <span className="riff-TimeSignatureOverlay__label">{label}</span>
            </button>
          );
        })}
      </div>
    </DropdownOverlay>
  );
};

export default TimeSignatureOverlay;
