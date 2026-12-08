import { create } from 'zustand';

export type Screen = 'menu' | 'heroes' | 'arena3d' | 'online' | 'account' | 'social' | 'admin';
interface UiState {
  screen: Screen;
  heroId: string;
  go: (s: Screen) => void;
  pickHero: (id: string) => void;
}
export const useUi = create<UiState>((set) => ({
  screen: 'menu',
  heroId: 'gron',
  go: (screen) => set({ screen }),
  pickHero: (heroId) => set({ heroId }),
}));
