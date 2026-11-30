import { Tag } from 'lucide-react';
import React from 'react';

import './AlbumLabelLine.css';

import { releaseLabels } from '../../shared/utils/labels';

import LabelLink from './LabelLink';

interface OwnedAlbumLabelLineProps {
  /** Each owned record's Discogs labels */
  recordLabels: string[][];
}

/**
 * The labels of an album you own, from your records on Discogs: each label
 * once (spellings like "Sub Pop" and "Sub Pop Records" count as one), linked
 * to its page. Placeholders ("Not On Label") are left out.
 */
const OwnedAlbumLabelLine: React.FC<OwnedAlbumLabelLineProps> = ({
  recordLabels,
}) => {
  const labels = releaseLabels(recordLabels.flat());
  if (labels.length === 0) return null;
  return (
    <div className='album-label-line'>
      <Tag size={16} aria-hidden='true' />
      <span className='album-label-line-summary'>
        {labels.map(({ key, name }, i) => (
          <React.Fragment key={key}>
            {i > 0 && ', '}
            <LabelLink label={name} />
          </React.Fragment>
        ))}
      </span>
    </div>
  );
};

export default OwnedAlbumLabelLine;
