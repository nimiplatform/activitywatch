import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';
import { contextBridge, ipcRenderer } from 'electron';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('activityWatchNimiHost', {
  connect: (payload: { serverUrl: string; allowPrivateHost?: boolean }) =>
    ipcRenderer.invoke('aw:connect', payload),
  disconnect: () => ipcRenderer.invoke('aw:disconnect'),
  getConnection: () => ipcRenderer.invoke('aw:get-connection'),
  testConnection: (payload: { serverUrl: string; allowPrivateHost?: boolean }) =>
    ipcRenderer.invoke('aw:test-connection', payload),
});
