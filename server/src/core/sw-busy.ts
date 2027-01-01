/* sw-busy.ts — the Shipwright 2.0 changes a write or a start is running on, as `<project path>\0<change id>`. */
export const swBusy = new Set<string>();
export const swBusyKey = (projectPath: string, changeId: string): string => `${projectPath}\0${changeId}`;
