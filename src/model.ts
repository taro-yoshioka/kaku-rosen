export type LineStyle = 'jr' | 'private' | 'subway' | 'shinkansen' | 'monorail';
export type Structure = 'ground' | 'elevated' | 'tunnel';
export interface Point { id: string; lng: number; lat: number; kind: 'station' | 'via'; name?: string; linkedStationCode?: number; /** 位置と名前はそのままで、乗り換えられるようにつないだ実在の駅 */ transfers?: number[]; /** 乗り入れ（直通運転）する路線と方面。id は simpanel.ts の throughs が作る */ through?: string[]; /** 停まる優等列車（Line.trains の id）。乗換駅でも路線ごと */ calls?: string[]; structureToNext: Structure }
/** 優等列車の種別。名前は自由に付けられる */
export interface Train { id: string; name: string; color: string }
export interface Line { /** 各停のほかに走らせる優等列車 */ trains?: Train[]; /** 路線図の各停の帯の色。なければ LOCAL_COLOR */ localColor?: string; id: string; name: string; color: string; style: LineStyle; loop: boolean; visible: boolean; points: Point[] }
export interface Project { version: 1; name: string; lines: Line[]; updatedAt: string }
export const STYLES: Record<LineStyle, string> = { shinkansen: '新幹線', jr: 'JR', private: '私鉄', subway: '地下鉄', monorail: 'モノレール・LRT' };
export const STRUCTURES: Record<Structure, string> = { ground: '地上', elevated: '高架', tunnel: 'トンネル' };
/** 各停の色の標準（黒） */
export const LOCAL_COLOR = '#1b1f23';
/** 線種ごとの最初の色 */
export const COLORS: Record<LineStyle, string> = { shinkansen: '#2f3a44', jr: '#3c4043', private: '#4b4e52', subway: '#e4605e', monorail: '#e0761a' };
/** 「つなぐ」で乗り換えられるようにできる距離の上限（m、直線） */
export const LINK = 1200;
export const stationKey = (p: Point) => `${p.name}|${p.lng.toFixed(5)}|${p.lat.toFixed(5)}`;
