import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { RoundPhase } from '@wheel-platform/shared';

interface NumberWheelProps {
  status: RoundPhase | undefined;
  winningNumber: number | null | undefined;
  spinDurationSec: number;
  isManualDemo?: boolean;
  roundNumber?: number;
}

const WHEEL_NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SLICE_DEG = 360 / WHEEL_NUMBERS.length;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlice(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

export const NumberWheel: React.FC<NumberWheelProps> = ({
  status,
  winningNumber,
  spinDurationSec,
  isManualDemo,
  roundNumber,
}) => {
  const [rotationDeg, setRotationDeg] = useState(0);
  const [transitionSec, setTransitionSec] = useState(0);
  const lastSpunRoundRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (
      status === 'SPINNING' &&
      winningNumber !== null &&
      winningNumber !== undefined &&
      lastSpunRoundRef.current !== roundNumber
    ) {
      lastSpunRoundRef.current = roundNumber;
      const sliceIndex = WHEEL_NUMBERS.indexOf(winningNumber);
      // Slice `i` is centered at `i * 36deg`. To bring slice `i` to top (0deg), rotate by `(360 - i * 36) % 360`
      const targetOffset = (360 - sliceIndex * SLICE_DEG) % 360;
      setRotationDeg((prev) => {
        const currentMod = ((prev % 360) + 360) % 360;
        const deltaToTarget = (targetOffset - currentMod + 360) % 360;
        const extraTurns = 6 * 360;
        return prev + extraTurns + deltaToTarget;
      });
      setTransitionSec(Math.max(2.5, spinDurationSec - 0.3));
    } else if (status === 'RESULT_DECLARED' && winningNumber !== null && winningNumber !== undefined) {
      if (lastSpunRoundRef.current !== roundNumber) {
        lastSpunRoundRef.current = roundNumber;
        const sliceIndex = WHEEL_NUMBERS.indexOf(winningNumber);
        const targetOffset = (360 - sliceIndex * SLICE_DEG) % 360;
        setTransitionSec(0.5);
        setRotationDeg((prev) => {
          const base = prev - (prev % 360);
          return base + targetOffset;
        });
      }
    }
  }, [status, winningNumber, spinDurationSec, roundNumber]);

  const bulbs = useMemo(() => {
    return Array.from({ length: 20 }, (_, i) => {
      const angle = i * (360 / 20);
      return polarToCartesian(200, 200, 184, angle);
    });
  }, []);

  const showWinnerOverlay =
    (status === 'RESULT_DECLARED' || status === 'ROUND_COMPLETED') &&
    winningNumber !== null &&
    winningNumber !== undefined;

  return (
    <div className="relative mx-auto flex w-full max-w-[340px] flex-col items-center justify-center sm:max-w-[400px] lg:max-w-[430px]">
      {/* Top Golden Flapper / Pointer */}
      <div className="relative z-20 -mb-5 flex flex-col items-center drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)]">
        <svg width="44" height="48" viewBox="0 0 44 48">
          <defs>
            <linearGradient id="pointerGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fff9d6" />
              <stop offset="45%" stopColor="#f5c542" />
              <stop offset="100%" stopColor="#a16207" />
            </linearGradient>
          </defs>
          <polygon
            points="6,4 38,4 22,44"
            fill="url(#pointerGold)"
            stroke="#fef08a"
            strokeWidth="2"
          />
          <circle cx="22" cy="14" r="5" fill="#450a0a" stroke="#fde047" strokeWidth="1.5" />
        </svg>
      </div>

      {/* Wheel Container */}
      <div className="relative aspect-square w-full rounded-full p-1 shadow-[0_20px_60px_rgba(0,0,0,0.85)]">
        {/* Ambient golden halo during spin/result */}
        <div
          className={`pointer-events-none absolute inset-0 rounded-full transition-opacity duration-500 ${
            status === 'SPINNING' || showWinnerOverlay
              ? 'opacity-100 shadow-[0_0_55px_rgba(245,197,66,0.38)]'
              : 'opacity-40 shadow-[0_0_30px_rgba(22,163,74,0.25)]'
          }`}
        />

        {/* Rotating Wheel SVG */}
        <svg
          viewBox="0 0 400 400"
          className="h-full w-full overflow-visible"
          style={{
            transform: `rotate(${rotationDeg}deg)`,
            transition:
              transitionSec > 0
                ? `transform ${transitionSec}s cubic-bezier(0.12, 0.85, 0.18, 1)`
                : undefined,
          }}
        >
          <defs>
            <radialGradient id="goldBezel" cx="50%" cy="50%" r="50%">
              <stop offset="82%" stopColor="#92400e" />
              <stop offset="92%" stopColor="#f5c542" />
              <stop offset="97%" stopColor="#fef08a" />
              <stop offset="100%" stopColor="#78350f" />
            </radialGradient>
            <linearGradient id="sliceEven" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#15803d" />
            </linearGradient>
            <linearGradient id="sliceOdd" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#16a34a" />
              <stop offset="100%" stopColor="#14532d" />
            </linearGradient>
            <radialGradient id="centerCoin" cx="35%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#fef9c3" />
              <stop offset="45%" stopColor="#eab308" />
              <stop offset="100%" stopColor="#854d0e" />
            </radialGradient>
          </defs>

          {/* Outer Gold Rim */}
          <circle cx="200" cy="200" r="196" fill="url(#goldBezel)" stroke="#fde047" strokeWidth="2.5" />
          <circle cx="200" cy="200" r="172" fill="#052e16" stroke="#facc15" strokeWidth="3" />

          {/* 10 Number Wedges */}
          {WHEEL_NUMBERS.map((num, idx) => {
            const startAngle = idx * SLICE_DEG - SLICE_DEG / 2;
            const endAngle = startAngle + SLICE_DEG;
            const midAngle = idx * SLICE_DEG;
            const textPos = polarToCartesian(200, 200, 128, midAngle);
            const isWinner = showWinnerOverlay && winningNumber === num;

            return (
              <g key={num}>
                <path
                  d={describeSlice(200, 200, 170, startAngle, endAngle)}
                  fill={isWinner ? '#ca8a04' : idx % 2 === 0 ? 'url(#sliceEven)' : 'url(#sliceOdd)'}
                  stroke="#fde047"
                  strokeWidth={isWinner ? '3' : '1.6'}
                />
                <text
                  x={textPos.x}
                  y={textPos.y}
                  fill={isWinner ? '#fffbeb' : '#ffffff'}
                  fontSize="30"
                  fontWeight="700"
                  fontFamily="Chakra Petch, sans-serif"
                  textAnchor="middle"
                  dominantBaseline="central"
                  transform={`rotate(${midAngle}, ${textPos.x}, ${textPos.y})`}
                  style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.75))' }}
                >
                  {num}
                </text>
              </g>
            );
          })}

          {/* Perimeter Bulbs */}
          {bulbs.map((pt, i) => (
            <circle
              key={i}
              cx={pt.x}
              cy={pt.y}
              r="4.2"
              fill={
                status === 'SPINNING'
                  ? i % 2 === 0
                    ? '#fef08a'
                    : '#f97316'
                  : i % 2 === 0
                  ? '#fef08a'
                  : '#fbbf24'
              }
              className={status === 'SPINNING' ? 'animate-pulse' : ''}
            />
          ))}

          {/* Center Medallion */}
          <circle cx="200" cy="200" r="56" fill="url(#centerCoin)" stroke="#fef08a" strokeWidth="3" />
          <circle cx="200" cy="200" r="46" fill="#2b1708" stroke="#f5c542" strokeWidth="2" />
          <text
            x="200"
            y="194"
            fill="#fde047"
            fontSize="16"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
            textAnchor="middle"
          >
            DEMO
          </text>
          <text
            x="200"
            y="214"
            fill="#fef9c3"
            fontSize="12"
            fontWeight="600"
            fontFamily="Inter, sans-serif"
            textAnchor="middle"
          >
            0–9 WHEEL
          </text>
        </svg>

        {/* Winner Celebration Popover */}
        <AnimatePresence>
          {showWinnerOverlay && (
            <motion.div
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.7, opacity: 0 }}
              className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
            >
              <div className="flex flex-col items-center rounded-2xl border-2 border-amber-300 bg-[#1a0d05]/95 px-6 py-4 text-center shadow-[0_0_40px_rgba(245,197,66,0.55)] backdrop-blur-md">
                <span className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                  {isManualDemo ? 'MANUAL DEMO RESULT' : 'WINNING NUMBER'}
                </span>
                <span className="mt-0.5 font-display text-5xl font-bold text-white drop-shadow-[0_2px_10px_rgba(250,204,21,0.8)]">
                  {winningNumber}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
