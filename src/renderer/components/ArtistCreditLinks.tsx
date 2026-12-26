import React from 'react';

import { useCreditLinks } from '../utils/artistCredits';

import ArtistLink from './ArtistLink';

interface ArtistCreditLinksProps {
  /** A record's credit or a scrobbled artist name */
  credit: string;
  className?: string;
  /** Text for the whole credit when it isn't split, e.g. display casing */
  label?: string;
}

/**
 * A credit's artist links: one per artist when you split the credit
 * (Settings → Records by several artists), so "Aesop Rock, Blockhead"
 * opens Aesop Rock's page or Blockhead's; another name of one artist
 * ("Viktor Vaughn") shows as credited and opens that artist's page;
 * otherwise one link, as ArtistLink. For names that are already one artist (lists of artists),
 * use ArtistLink.
 */
const ArtistCreditLinks: React.FC<ArtistCreditLinksProps> = ({
  credit,
  className,
  label,
}) => {
  const links = useCreditLinks(label ?? credit);
  if (!links) {
    return <ArtistLink artist={credit} className={className} label={label} />;
  }
  return (
    <>
      {links.map((link, i) => (
        <React.Fragment key={`${link.label}-${i}`}>
          {i > 0 && ', '}
          <ArtistLink
            artist={link.artist}
            label={link.label === link.artist ? undefined : link.label}
            className={className}
          />
        </React.Fragment>
      ))}
    </>
  );
};

export default ArtistCreditLinks;
