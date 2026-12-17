export interface SimulatedRating {
  rating: number;
  votes: number;
}

export function generateSimulatedRating(seedKey: string): SimulatedRating {
  let hash = 0;
  for (let i = 0; i < seedKey.length; i++) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) >>> 0;
  }
  const rating = 4.2 + (hash % 8) * 0.1;
  const votes = 42 + ((hash >>> 4) % 599);
  return {
    rating: Math.round(rating * 10) / 10,
    votes,
  };
}
