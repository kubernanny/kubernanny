import type { Principal } from '../auth/devices.service';
import { BadRequestError } from '../http/errors';
import { Call, intQuery, optQuery, Route } from '../http/server';
import {
  DashboardFeatures,
  DashboardItem,
  DashboardsService,
  DashboardView,
  PanelData,
  Picked,
} from './dashboards.service';

/** `vars`: a JSON object of strings, the variables changed from what the dashboard has stored. */
function vars(call: Call): Picked {
  const text = optQuery(call, 'vars', 2000);
  if (!text) {
    return {};
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = null;
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.values(value).some((v) => typeof v !== 'string')
  ) {
    throw new BadRequestError('vars must be a JSON object of strings');
  }
  return value as Picked;
}

function uid(call: Call): string {
  const value = optQuery(call, 'uid', 100);
  if (!value) {
    throw new BadRequestError('uid is required');
  }
  return value;
}

/** Grafana dashboards for the app (docs/DASHBOARDS.md), when the deployment switches them on. */
export class DashboardsApi {
  constructor(private readonly dashboards: DashboardsService) {}

  features(): DashboardFeatures {
    return this.dashboards.features();
  }

  search(call: Call): Promise<DashboardItem[]> {
    return this.dashboards.search(optQuery(call, 'q'));
  }

  view(call: Call, who: Principal): Promise<DashboardView> {
    return this.dashboards.view(uid(call), intQuery(call, 'minutes', true), vars(call), who);
  }

  panel(call: Call): Promise<PanelData> {
    return this.dashboards.panel(uid(call), intQuery(call, 'panel'), intQuery(call, 'minutes', true), vars(call));
  }
}

export function dashboardsRoutes(c: DashboardsApi): Route[] {
  return [
    { method: 'GET', path: '/api/dashboards/features', handle: () => c.features() },
    { method: 'GET', path: '/api/dashboards', handle: (r) => c.search(r) },
    { method: 'GET', path: '/api/dashboards/view', handle: (r) => c.view(r, r.principal) },
    { method: 'GET', path: '/api/dashboards/panel', handle: (r) => c.panel(r) },
  ];
}
