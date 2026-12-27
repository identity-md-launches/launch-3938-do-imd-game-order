export type Pair = [number, number];
export interface RoadLine { width: number; loop: boolean; street: boolean; points: Pair[] }
export interface Town { x: number; z: number; blocks: Pair; floors: number }
export interface Place { id: string; name: string; x: number; z: number; landmark: string }
export interface Level {
  format: number; id: string; name: string; note: string; seed: number; size: number;
  sky: 'day' | 'sunset' | 'night' | 'storm'; ground: 'meadow' | 'desert' | 'snow';
  hills: number; trees: number; paint: string;
  roads: { loop: boolean; width: number; points: Pair[] }[];
  towns: Town[]; places: Place[];
  start: { road: number; at: number };
  deliveries: { item: string; from: string; to: string }[];
  pace: { first: number; last: number };
  traffic: { first: number; last: number };
  coins: ({ road: number; at: number; lane: 'left' | 'middle' | 'right'; count: number } | { x: number; z: number; radius: number; count: number })[];
}
export const FORMAT: number;
export const BLOCK: number;
export const STREET_WIDTH: number;
export const JOIN: number;
export function sampleRoad(points: Pair[], loop: boolean, step?: number): Pair[];
export function roadNetwork(level: Level): RoadLine[];
export function checkLevel(level: unknown, fileId?: string): string[];
