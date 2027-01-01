import React from 'react';

import { useAuth } from '../../context/AuthContext';

interface ConnectionSummaryProps {
  /** Dots only, with the text as a tooltip */
  iconOnly?: boolean;
}

/** Whether Discogs and Last.fm are connected, under the navigation */
export const ConnectionSummary: React.FC<ConnectionSummaryProps> = ({
  iconOnly = false,
}) => {
  const { authStatus } = useAuth();
  const services = [
    { name: 'Discogs', connected: authStatus.discogs.authenticated },
    { name: 'Last.fm', connected: authStatus.lastfm.authenticated },
  ];

  return (
    <div className='sidebar-status'>
      {services.map(({ name, connected }) => {
        const text = `${name}: ${connected ? 'Connected' : 'Not connected'}`;
        return (
          <div
            key={name}
            className={`sidebar-status-item ${connected ? 'sidebar-status-connected' : 'sidebar-status-disconnected'}`}
            title={text}
          >
            <span className='sidebar-status-dot' aria-hidden='true' />
            {/* Short while all is well, so the pages above keep the room */}
            {connected && !iconOnly && <span aria-hidden='true'>{name}</span>}
            <span className={connected || iconOnly ? 'sr-only' : undefined}>
              {text}
            </span>
          </div>
        );
      })}
    </div>
  );
};
