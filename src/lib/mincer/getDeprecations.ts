import { analyzeFindingsByKind } from './analyzeFindings.js';
import type { MincerResponse } from './types.js';

export async function getDeprecations(pkg: string, version: string, limit = 10): Promise<MincerResponse> {
  return analyzeFindingsByKind(pkg, version, 'deprecations', limit);
}
