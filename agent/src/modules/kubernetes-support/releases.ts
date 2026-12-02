import { UPSTREAM, UPSTREAM_COMPILED } from '../../data/upstream.generated';

/**
 * End of life of every Kubernetes minor release, as endoflife.date lists it
 * (which follows kubernetes.io/releases): past releases with their actual end
 * of life, released ones with the planned date. Generated into
 * data/upstream.generated.ts by agent/scripts/update-upstream.mjs; a weekly
 * workflow opens a pull request when a new minor appears, so nobody edits it
 * by hand. A minor not released yet is simply missing, and the check says
 * nothing about it.
 */
export const RELEASES_COMPILED = UPSTREAM_COMPILED;

/** Minor version → end of life (YYYY-MM-DD), oldest first. */
export const KUBERNETES_EOL: Readonly<Record<number, string>> = Object.fromEntries(
  Object.entries(UPSTREAM.kubernetesEol).map(([minor, eol]) => [Number(minor), eol]),
);
