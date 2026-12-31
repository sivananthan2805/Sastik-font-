import React from 'react';
import { LegacyFontTarget, splitTamilToLegacyRuns } from '../utils/tamilFontEngine';

interface LegacyMixedTextProps {
  unicodeTamil: string;
  target: LegacyFontTarget;
  className?: string;
}

/**
 * Renders legacy Tamil font text (MCL Mangai, MCL Vaidehi, Bamini) while keeping
 * English words/codes and double quotes (") in standard English font so they never
 * turn into garbled Tamil glyphs (e.g. `"` rendering as `ங` in MCL Vaidehi).
 */
export const LegacyMixedText: React.FC<LegacyMixedTextProps> = ({
  unicodeTamil,
  target,
  className = '',
}) => {
  if (!unicodeTamil) return null;
  const runs = splitTamilToLegacyRuns(unicodeTamil, target);
  return (
    <span className={className}>
      {runs.map((run, i) =>
        run.isEnglish ? (
          <span key={i} className="font-english-run">
            {run.text}
          </span>
        ) : (
          <React.Fragment key={i}>{run.text}</React.Fragment>
        )
      )}
    </span>
  );
};
