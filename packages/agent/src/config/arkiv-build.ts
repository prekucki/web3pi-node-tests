// Build-time Arkiv configuration
// These values will be replaced by Bun's --define feature during compilation

// @ts-ignore - These will be defined by the build process
declare const BUILD_ARKIV_PRIVATE_KEY: string | undefined;
// @ts-ignore - These will be defined by the build process
declare const BUILD_ARKIV_ENTITY_EXPIRATION: string | undefined;

export interface BuildTimeArkivConfig {
  privateKey?: string;
  entityExpiration?: number;
}

export function getBuildTimeArkivConfig(): BuildTimeArkivConfig {
  return {
    privateKey: typeof BUILD_ARKIV_PRIVATE_KEY !== 'undefined' ? BUILD_ARKIV_PRIVATE_KEY : undefined,
    entityExpiration: typeof BUILD_ARKIV_ENTITY_EXPIRATION !== 'undefined'
      ? parseInt(BUILD_ARKIV_ENTITY_EXPIRATION, 10)
      : undefined,
  };
}

export function getArkivPrivateKey(): string | undefined {
  // First check build-time config, then fall back to runtime env
  const buildConfig = getBuildTimeArkivConfig();
  return buildConfig.privateKey || process.env.ARKIV_PRIVATE_KEY;
}

export function getArkivEntityExpiration(): number | undefined {
  // First check build-time config, then fall back to runtime env
  const buildConfig = getBuildTimeArkivConfig();
  if (buildConfig.entityExpiration) {
    return buildConfig.entityExpiration;
  }

  return process.env.ARKIV_ENTITY_EXPIRATION
    ? parseInt(process.env.ARKIV_ENTITY_EXPIRATION, 10)
    : undefined;
}