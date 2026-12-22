import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';

import CoverImage from '../../../src/renderer/components/CoverImage';

const OLD = 'https://lastfm-img.freetls.fastly.net/i/u/300x300/abc.jpg';
const NEW = 'https://lastfm.freetls.fastly.net/i/u/300x300/abc.jpg';
const fallback = <div data-testid='placeholder' />;

describe('CoverImage', () => {
  it('shows the fallback when there is no image', () => {
    render(<CoverImage src={null} alt='cover' fallback={fallback} />);
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
  });

  it('shows the fallback when the image does not load', () => {
    render(
      <CoverImage
        src='https://i.discogs.com/x.jpg'
        alt='cover'
        fallback={fallback}
      />
    );
    fireEvent.error(screen.getByAltText('cover'));
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
  });

  it('tries a Last.fm cover on the current host before the fallback', () => {
    render(<CoverImage src={OLD} alt='cover' fallback={fallback} />);

    fireEvent.error(screen.getByAltText('cover'));
    expect(screen.getByAltText('cover')).toHaveAttribute('src', NEW);

    fireEvent.error(screen.getByAltText('cover'));
    expect(screen.getByTestId('placeholder')).toBeInTheDocument();
  });

  it('starts again for a new image', () => {
    const { rerender } = render(
      <CoverImage src={OLD} alt='cover' fallback={fallback} />
    );
    fireEvent.error(screen.getByAltText('cover'));
    fireEvent.error(screen.getByAltText('cover'));

    rerender(
      <CoverImage
        src='https://i.discogs.com/y.jpg'
        alt='cover'
        fallback={fallback}
      />
    );
    expect(screen.getByAltText('cover')).toHaveAttribute(
      'src',
      'https://i.discogs.com/y.jpg'
    );
  });
});
