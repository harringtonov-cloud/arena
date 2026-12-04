export type TeamId = 0 | 1;
export type HeroRole = 'tank' | 'fighter' | 'assassin' | 'mage' | 'marksman' | 'support';
export const HERO_ROLES: readonly HeroRole[] = ['tank', 'fighter', 'assassin', 'mage', 'marksman', 'support'];
export interface Vec2 { x: number; y: number }
export type LaneId = 'top' | 'mid' | 'bottom';
export const LANE_IDS: readonly LaneId[] = ['top', 'mid', 'bottom'];
