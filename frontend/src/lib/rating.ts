/**
 * PoC random rating/votes generator (stable per session/actor key to avoid hydration mismatches).
 */
export interface SimulatedRating {
  rating: number;
  votes: number;
}

export function generateSimulatedRating(seedKey: string): SimulatedRating {
  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
  }
  // Rating between 4.2 and 4.9 (1 decimal)
  const rating = 4.2 + ((hash % 8) * 0.1);
  // Votes between 42 and 640
  const votes = 42 + ((hash >>> 4) % 599);
  return {
    rating: Math.round(rating * 10) / 10,
    votes,
  };
}
