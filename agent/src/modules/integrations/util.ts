import { Condition } from '../../checks/types';
import { KubeError } from '../../kube/kube-client';
import type { ModuleContext } from '../types';

export interface Conditioned {
  metadata: { name: string; namespace?: string; labels?: Record<string, string>; creationTimestamp?: string };
  status?: { conditions?: Condition[] };
}

/**
 * A list a module can do without: null when the resource does not exist (404)
 * or the agent may not read it (403, a chart older than the agent). Any other
 * failure is thrown, so the module shows as not checkable and keeps what it had
 * found, instead of judging an empty list.
 */
export function optionalList<T>(ctx: ModuleContext, path: string): Promise<T[] | null> {
  return ctx.kube.list<T>(path).catch((err: unknown) => {
    if (err instanceof KubeError && err.status === 403) {
      return null;
    }
    throw err;
  });
}
