import React from 'react';
import { ExternalLink, Megaphone } from 'lucide-react';
import type { AdPlacement, Advertisement } from '@wheel-platform/shared';

interface AdSlotProps {
  placement: AdPlacement;
  ads: Advertisement[];
  compact?: boolean;
}

export const AdSlot: React.FC<AdSlotProps> = ({ placement, ads, compact }) => {
  const matching = ads.filter((a) => a.placement === placement && a.isEnabled);
  if (matching.length === 0) return null;
  const ad = matching[0];

  const content = (
    <div
      className={`group relative overflow-hidden rounded-xl border border-amber-500/30 bg-gradient-to-r from-[#241309]/95 via-[#2e180b]/95 to-[#1b0e06]/95 transition hover:border-amber-400/60 ${
        compact ? 'p-2.5' : 'p-3.5'
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
          <Megaphone className="h-2.5 w-2.5" /> Ad
        </span>
        {ad.destinationUrl && (
          <ExternalLink className="h-3.5 w-3.5 text-amber-400/70 transition group-hover:text-amber-300" />
        )}
      </div>

      {ad.videoUrl ? (
        <video
          src={ad.videoUrl}
          controls
          muted
          playsInline
          className="mb-2 max-h-40 w-full rounded-lg object-cover"
        />
      ) : ad.imageUrl ? (
        <img
          src={ad.imageUrl}
          alt={ad.title}
          className="mb-2 max-h-36 w-full rounded-lg object-cover"
        />
      ) : null}

      <p className="text-xs font-semibold text-amber-100">{ad.title}</p>
      {ad.description && <p className="mt-0.5 text-[11px] text-stone-300/80">{ad.description}</p>}
    </div>
  );

  if (ad.destinationUrl && !ad.videoUrl) {
    return (
      <a href={ad.destinationUrl} target="_blank" rel="noopener noreferrer" className="block">
        {content}
      </a>
    );
  }
  return content;
};
