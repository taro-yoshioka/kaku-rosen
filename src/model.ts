export type LineStyle = 'jr' | 'private' | 'subway' | 'shinkansen' | 'monorail';
export type Structure = 'ground' | 'elevated' | 'tunnel';
export interface Point { id: string; lng: number; lat: number; kind: 'station' | 'via'; name?: string; linkedStationCode?: number; /** 位置と名前はそのままで、乗り換えられるようにつないだ実在の駅 */ transfers?: number[]; /** 乗り入れ（直通運転）する路線と方面。id は simpanel.ts の throughs が作る */ through?: string[]; /** 急行・快速が停まる（この路線での話。乗換駅でも路線ごと） */ express?: boolean; structureToNext: Structure }
export interface Line { id: string; name: string; color: string; style: LineStyle; loop: boolean; visible: boolean; points: Point[] }
export interface Project { version: 1; name: string; lines: Line[]; updatedAt: string }
export const STYLES: Record<LineStyle, string> = { shinkansen: '新幹線', jr: 'JR', private: '私鉄', subway: '地下鉄', monorail: 'モノレール・LRT' };
export const STRUCTURES: Record<Structure, string> = { ground: '地上', elevated: '高架', tunnel: 'トンネル' };
/** 線種ごとの最初の色 */
export const COLORS: Record<LineStyle, string> = { shinkansen: '#2f3a44', jr: '#3c4043', private: '#4b4e52', subway: '#e4605e', monorail: '#e0761a' };
/** 「つなぐ」で乗り換えられるようにできる距離の上限（m、直線） */
export const LINK = 1200;
export const stationKey = (p: Point) => `${p.name}|${p.lng.toFixed(5)}|${p.lat.toFixed(5)}`;
