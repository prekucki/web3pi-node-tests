#!/usr/bin/env bun

// Build script for compiling agent binary with embedded Arkiv configuration

import { existsSync } from 'fs';
import { mkdir, rm } from 'fs/promises';

interface BuildConfig {
  arkivPrivateKey?: string;
  arkivEntityExpiration?: string;
}

function loadBuildConfig(): BuildConfig {
  const config: BuildConfig = {};

  // Load from environment variables
  config.arkivPrivateKey = process.env.ARKIV_PRIVATE_KEY;
  config.arkivEntityExpiration = process.env.ARKIV_ENTITY_EXPIRATION;

  return config;
}

function validateBuildConfig(config: BuildConfig): void {
  if (!config.arkivPrivateKey) {
    console.error('❌ ARKIV_PRIVATE_KEY is required for building agent binary');
    console.error('   Set it as an environment variable:');
    console.error('   export ARKIV_PRIVATE_KEY=0x...');
    process.exit(1);
  }

  if (config.arkivPrivateKey.length < 60) {
    console.error('❌ ARKIV_PRIVATE_KEY appears to be invalid (too short)');
    process.exit(1);
  }

  console.info('✅ Build configuration validated');
}

function createDefines(config: BuildConfig): Record<string, string> {
  const defines: Record<string, string> = {};

  if (config.arkivPrivateKey) {
    defines['BUILD_ARKIV_PRIVATE_KEY'] = JSON.stringify(config.arkivPrivateKey);
  }

  if (config.arkivEntityExpiration) {
    const expiration = parseInt(config.arkivEntityExpiration, 10);
    if (!isNaN(expiration) && expiration > 0) {
      defines['BUILD_ARKIV_ENTITY_EXPIRATION'] = JSON.stringify(config.arkivEntityExpiration);
    }
  }

  return defines;
}

async function buildAgent(): Promise<void> {
  console.info('🚀 Building Web3Pi Agent with embedded Arkiv configuration...');

  // Load and validate configuration
  const config = loadBuildConfig();
  validateBuildConfig(config);

  // Display build info
  console.info(`🔑 Private Key: ${config.arkivPrivateKey?.slice(0, 10)}...`);
  if (config.arkivEntityExpiration) {
    console.info(`⏰ Entity Expiration: ${config.arkivEntityExpiration}s`);
  }

  // Prepare output directory
  const distDir = 'dist';
  if (existsSync(distDir)) {
    console.info('🧹 Cleaning existing dist directory...');
    await rm(distDir, { recursive: true });
  }
  await mkdir(distDir, { recursive: true });

  // Create defines for compile-time constants
  const defines = createDefines(config);

  console.info('🔧 Compiling agent binary...');

  // Build the binary using Bun's compile feature
  const buildArgs = [
    'build',
    'packages/agent/src/main.ts',
    '--compile',
    '--outfile=dist/web3pi-agent',
    '--target=bun',
  ];

  // Add define flags
  for (const [key, value] of Object.entries(defines)) {
    buildArgs.push('--define', `${key}=${value}`);
  }

  console.info(`Running: bun ${buildArgs.join(' ')}`);

  const proc = Bun.spawn(['bun', ...buildArgs], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });

  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    console.error('❌ Build failed');
    process.exit(exitCode);
  }

  console.info('✅ Agent binary built successfully!');
  console.info('📁 Output: ./dist/web3pi-agent');
  console.info('');
  console.info('Usage:');
  console.info('  ./dist/web3pi-agent --config examples/agent.config.json --arkiv --once');
  console.info('  ./dist/web3pi-agent --config examples/agent.config.json --arkiv --interval 60');
  console.info('');
  console.info('⚠️  Security Notice:');
  console.info('   The private key is embedded in the binary. Distribute securely!');
}

// Run the build
if (import.meta.main) {
  buildAgent().catch((error) => {
    console.error('❌ Build failed:', error);
    process.exit(1);
  });
}
