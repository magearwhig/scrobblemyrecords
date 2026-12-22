import React from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { installImageFallback } from './utils/imageFallback';
import './styles.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

// A broken Last.fm cover gets one retry on Last.fm's current image host
installImageFallback(document);

const root = createRoot(container);
root.render(<App />);
