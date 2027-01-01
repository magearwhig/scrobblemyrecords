# Navigation

From a layout review on 2027-01-01. The owner uses Stats and Marketplace most
and couldn't find Stats among 14 equal menu items.

## Shipped

1. Stats directly under Home and called "Stats"; **View stats** on Home.
2. Main pages in a fixed order (Home, Stats, Collection, Marketplace, History),
   the rest under **More**, Settings pinned at the bottom. Every number card on
   Home opens something, and its quick actions open the list they count.
3. Phone: a bar at the bottom (Home, Stats, Collection, Marketplace, More)
   instead of the hamburger drawer.

Both layouts read `src/renderer/components/navigation/navItems.ts`.

## Not started: overlapping pages

Ask the owner first; each needs old addresses and Back to keep working.

- Recommendations into What to Play
- Memory Scrobble into History, Wrapped into Stats
- Discovery and Marketplace's Missing Albums tab show the same albums: keep one
- Marketplace has two rows of tabs; the review says both contain "New Releases"
  (not checked)

## Decided against

- Ordering the menu by use: positions that move can't be learned.
- Stats as the landing page: Home also has setup and Check a Record.
- Pinning: not needed while the main list fits.
