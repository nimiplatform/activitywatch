import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';

export interface AwStoppableCompanion {
  stop(): void;
  serve(): Promise<void>;
}

export interface AwSessionLifecycleOptions {
  readonly createCompanion?: (
    services: NimiElectronAppBusinessServices,
  ) => AwStoppableCompanion | null;
  readonly resetRenderer: () => void;
  readonly onCompanionError?: (error: unknown) => void;
}

export interface AwSessionLifecycleController {
  readonly onSessionReady: (services: NimiElectronAppBusinessServices) => void;
  readonly onSessionInvalidated: (cause?: unknown) => void;
  readonly stop: () => void;
}

/**
 * Unconditionally resets the account-scoped renderer on Nimi session invalidation
 * (zero legacy `cause.retryable` retention).
 */
export function createAwSessionLifecycleHandlers(
  options: AwSessionLifecycleOptions,
): AwSessionLifecycleController {
  let activeCompanion: AwStoppableCompanion | undefined;

  return {
    onSessionReady(services: NimiElectronAppBusinessServices): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      const nextCompanion = options.createCompanion?.(services) ?? null;
      if (!nextCompanion) {
        return;
      }
      activeCompanion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        options.onCompanionError?.(error);
      });
    },
    onSessionInvalidated(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      options.resetRenderer();
    },
    stop(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
    },
  };
}
