import { Preferences } from '@capacitor/preferences';

const key = (clusterId: string) => `dashboards.pinned.${clusterId}`;

/** The dashboards someone put on top of a cluster's list, by uid; kept on this device. */
export async function loadPinned(clusterId: string): Promise<string[]> {
  try {
    const { value } = await Preferences.get({ key: key(clusterId) });
    const list: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function savePinned(clusterId: string, uids: string[]): Promise<void> {
  return uids.length > 0
    ? Preferences.set({ key: key(clusterId), value: JSON.stringify(uids) })
    : Preferences.remove({ key: key(clusterId) });
}
