import { BackupCheckModule } from '../../backup-check/backup-check.check';
import { ImageUpdatesCheck } from '../image-updates/image-updates.check';
import { KubernetesSupportCheck } from '../kubernetes-support/kubernetes-support.check';
import { CoreCheck } from '../module';
import { OsSupportCheck } from '../os-support/os-support.check';
import { SecurityCheck } from '../security/security.check';
import { VulnerabilitiesCheck } from '../vulnerabilities/vulnerabilities.check';
import { ApiServerCheck } from './api-server';
import { HpaCheck } from './autoscalers';
import { PdbCheck } from './disruption-budgets';
import { EtcdCheck } from './etcd';
import { NodeClocksCheck } from './node-clocks';
import { NodesCheck } from './nodes';
import { RoutesCheck } from './routes';
import { StandardAlertsCheck } from './standard-alerts/standard-alerts.check';
import { VolumesCheck } from './volumes';
import { WorkloadsCheck } from './workloads';

export { bytes } from '../format';
export { evaluateNodeUsage } from './nodes';
export { evaluateVolumes } from './volumes';
export { evaluateJobs, evaluateWorkloads } from './workloads';

/**
 * The checks of Kubernetes itself, one file each; every one can be switched
 * off like an integration (checks.disabled, or in the app). Order is the
 * order of the app's "Kubernetes" group.
 */
export const CORE_CHECKS: readonly CoreCheck[] = [
  new NodesCheck(),
  new NodeClocksCheck(),
  new OsSupportCheck(),
  new EtcdCheck(),
  new ApiServerCheck(),
  new KubernetesSupportCheck(),
  new WorkloadsCheck(),
  new RoutesCheck(),
  new PdbCheck(),
  new HpaCheck(),
  new VolumesCheck(),
  new StandardAlertsCheck(),
  new SecurityCheck(),
  new VulnerabilitiesCheck(),
  new ImageUpdatesCheck(),
  new BackupCheckModule(),
];
