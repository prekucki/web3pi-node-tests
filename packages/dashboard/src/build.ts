#!/usr/bin/env bun

import { readFileSync, writeFileSync } from 'fs';

async function buildArkivDashboard() {
  console.log('Building Arkiv Dashboard...');

  try {
    // Build the TypeScript bundle using Bun
    const buildResult = await Bun.build({
      entrypoints: ['./src/arkiv-dashboard.ts'],
      target: 'browser',
      format: 'esm',
      minify: true,
      sourcemap: 'none',
      naming: {
        entry: '[name].[ext]'
      },
      outdir: './public/assets'
    });

    if (!buildResult.success) {
      console.error('Build failed:');
      for (const message of buildResult.logs) {
        console.error(message);
      }
      process.exit(1);
    }

    // Read the HTML template
    const htmlTemplate = readFileSync('./src/arkiv-dashboard.html', 'utf-8');

    // Write the final HTML to public directory
    const outputPath = './public/arkiv-dashboard.html';
    writeFileSync(outputPath, htmlTemplate, 'utf-8');

    console.log(`✓ Arkiv Dashboard built successfully: ${outputPath}`);
    console.log(`✓ Bundle emitted to /public/assets/arkiv-dashboard.js`);

  } catch (error) {
    console.error('Build error:', error);
    process.exit(1);
  }
}

// Run the build if this script is executed directly
if (import.meta.main) {
  await buildArkivDashboard();
}

export { buildArkivDashboard };
