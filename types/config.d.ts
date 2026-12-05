import type { WeappBuildConfig } from './index.js';

export type { WeappBuildConfig };

/**
 * Identity helper providing IntelliSense and strict type checking in `weapp.config.*` files.
 */
export function defineConfig(config: WeappBuildConfig): WeappBuildConfig;
