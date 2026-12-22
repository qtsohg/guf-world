import { createContext } from 'react';

/** Links to realm, figure, beast, treasure, age and event pages, from anywhere in a panel. */
export const Nav = createContext<{
  onRealm: (id: number) => void;
  onFigure: (id: number) => void;
  onBeast: (id: number) => void;
  onArtifact: (id: number) => void;
  onAge: (id: number) => void;
  onEvent: (id: number) => void;
}>({
  onRealm: () => {},
  onFigure: () => {},
  onBeast: () => {},
  onArtifact: () => {},
  onAge: () => {},
  onEvent: () => {},
});
