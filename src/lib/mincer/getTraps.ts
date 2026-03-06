import { analyzeFindingsByKind } from './analyzeFindings.js';
import type { MincerResponse } from './types.js';

export async function getTraps(pkg: string, version: string, limit = 10): Promise<MincerResponse> {
  return analyzeFindingsByKind(pkg, version, 'traps', limit);
}
