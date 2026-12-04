import { create } from 'zustand';

export type Screen = 'menu' | 'heroes';
interface UiState {
  screen: Screen;
  go: (s: Screen) => void;
}
export const useUi = create<UiState>((set) => ({ screen: 'menu', go: (screen) => set({ screen }) }));
