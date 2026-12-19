/**
 * Tells whoever shows split credits that the splits (compound artist
 * mappings) changed. The API service calls it after every change, so
 * every artist link on screen follows a split made anywhere.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function onCompoundMappingsChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function compoundMappingsChanged(): void {
  for (const listener of [...listeners]) listener();
}
