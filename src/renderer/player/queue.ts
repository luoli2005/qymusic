import type { Track } from '../../shared/media';

export function pendingStart(queue: Track[], currentId?: string) {
  return queue.findIndex(track => track.id === currentId) + 1;
}

// A direct request has priority over shuffle and repeat only while it heads the pending queue.
export function nextRequests(queue: Track[], currentId: string | undefined, previous: readonly string[]): string[] {
  if (!previous.length || !currentId) return [];
  const requested = new Set(previous);
  const result: string[] = [];
  for (let i = pendingStart(queue, currentId); i < queue.length && requested.has(queue[i].id); i++) {
    result.push(queue[i].id);
  }
  return result;
}

export function shuffledPending(queue: Track[], first: number, random: () => number) {
  if (queue.length - first < 2) return queue;
  const result = [...queue];
  for (let i = result.length - 1; i > first; i--) {
    const j = first + Math.floor(random() * (i - first + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  if (result.every((track, i) => track === queue[i])) {
    [result[first], result[first + 1]] = [result[first + 1], result[first]];
  }
  return result;
}
