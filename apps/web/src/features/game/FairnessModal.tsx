import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, X } from 'lucide-react';
import { verifyCommitRevealRound, type GameResultRecord } from '@wheel-platform/shared';

interface FairnessModalProps {
  result: GameResultRecord | null;
  availableNumbers: number[];
  onClose: () => void;
}

export const FairnessModal: React.FC<FairnessModalProps> = ({
  result,
  availableNumbers,
  onClose,
}) => {
  const [status, setStatus] = useState<{
    commitmentMatches: boolean;
    derivedNumber: number | null;
    resultMatches: boolean;
  } | null>(null);

  useEffect(() => {
    if (!result) return;
    void verifyCommitRevealRound({
      roundId: result.roundId,
      commitHash: result.commitHash,
      revealSeed: result.revealSeed,
      winningNumber: result.winningNumber,
      availableNumbers,
      isManualDemo: result.isManualDemo,
    }).then(setStatus);
  }, [result, availableNumbers]);

  if (!result) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-[#1a0e07] p-5 text-stone-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h3 className="font-display text-lg font-bold">
              Round #{result.roundNumber} Verification
            </h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          {result.isManualDemo ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-950/50 p-3 text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-bold">MANUAL DEMO RESULT (Isolated Sandbox Showcase)</p>
                <p className="mt-0.5 opacity-90">
                  This round used an administrator manual override in demo sandbox mode and is not presented as an unbiased cryptographic draw.
                </p>
              </div>
            </div>
          ) : (
            <div
              className={`rounded-xl border p-3 ${
                status?.resultMatches
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                  : 'border-stone-700 bg-stone-900/60 text-stone-300'
              }`}
            >
              <p className="font-bold">
                {status?.resultMatches
                  ? 'Verified Fair (Commit-Reveal & CSPRNG Match)'
                  : 'Verifying cryptographic commitment...'}
              </p>
              <p className="mt-1 opacity-80">
                Browser WebCrypto independently recomputed SHA-256(seed:roundId) and HMAC-SHA256 derived outcome #{status?.derivedNumber ?? '...'}.
              </p>
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-stone-800 bg-black/40 p-3 font-mono text-[11px]">
            <div>
              <span className="text-stone-400">Winning Number: </span>
              <span className="font-bold text-amber-300">{result.winningNumber}</span>
            </div>
            <div>
              <span className="text-stone-400">Algorithm: </span>
              <span>{result.algorithmVersion}</span>
            </div>
            <div className="break-all">
              <span className="text-stone-400">Commit Hash (published before close): </span>
              <span className="text-emerald-300">{result.commitHash}</span>
            </div>
            <div className="break-all">
              <span className="text-stone-400">Reveal Seed: </span>
              <span className="text-amber-200">{result.revealSeed}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
