import { Injectable } from '@nestjs/common';
import {
  topologicalSort,
  type SortableEdge,
  type TopologicalSortResult,
} from '@repo/shared';

/**
 * Nest wrapper around the shared Kahn implementation.
 *
 * Kept as an injectable so the engine's composition stays explicit (and so a future
 * scheduler could be swapped in), but the algorithm lives in @repo/shared where the
 * editor's auto-layout also uses it.
 */
@Injectable()
export class TopologicalSorterService {
  sort(nodeIds: string[], edges: SortableEdge[]): TopologicalSortResult {
    return topologicalSort(nodeIds, edges);
  }
}

export type { SortableEdge, TopologicalSortResult };
