import type { Principal } from '../auth/devices.service';
import { BadRequestError } from '../http/errors';
import { Call, intQuery, Route, strQuery } from '../http/server';
import type { LogPage } from './log-lines';
import { BrowseWorkload, LogFeatures, LogQuery, LogsService } from './logs.service';

/** Optional string query parameter, at most `max` characters. */
function opt(call: Call, name: string, max = 200): string | undefined {
  const v = strQuery(call, name);
  if (v === undefined || v === '') {
    return undefined;
  }
  if (typeof v !== 'string' || v.length > max) {
    throw new BadRequestError(`${name} must be a string of at most ${max} characters`);
  }
  return v;
}

function query(call: Call): LogQuery {
  return {
    q: opt(call, 'q'),
    level: opt(call, 'level', 10),
    before: opt(call, 'before', 40),
    minutes: intQuery(call, 'minutes', true),
  };
}

/** Logs for the app (docs/LOGS.md): around an open problem, and of any workload when switched on. */
export class LogsApi {
  constructor(private readonly logs: LogsService) {}

  features(): LogFeatures {
    return this.logs.features();
  }

  context(call: Call, who: Principal): Promise<LogPage> {
    return this.logs.context(strQuery(call, 'issue'), query(call), who);
  }

  workloads(): BrowseWorkload[] {
    return this.logs.workloads();
  }

  search(call: Call, who: Principal): Promise<LogPage> {
    const namespace = opt(call, 'namespace', 253);
    const kind = opt(call, 'kind', 40);
    const name = opt(call, 'name', 253);
    if (!namespace || !kind || !name) {
      throw new BadRequestError('namespace, kind and name are required');
    }
    return this.logs.search({ namespace, kind, name }, query(call), who);
  }
}

export function logsRoutes(c: LogsApi): Route[] {
  return [
    { method: 'GET', path: '/api/logs/features', handle: () => c.features() },
    { method: 'GET', path: '/api/logs/context', handle: (r) => c.context(r, r.principal) },
    { method: 'GET', path: '/api/logs/workloads', handle: () => c.workloads() },
    { method: 'GET', path: '/api/logs/search', handle: (r) => c.search(r, r.principal) },
  ];
}
