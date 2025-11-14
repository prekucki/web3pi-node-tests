#!/usr/bin/env bun

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

async function buildArkivDashboard() {
  console.log('Building Arkiv Dashboard...');

  try {
    // Build the TypeScript bundle using Bun
    const buildResult = await Bun.build({
      entrypoints: ['./src/dashboard/arkiv-dashboard.ts'],
      target: 'browser',
      format: 'esm',
      minify: true,
      sourcemap: 'none',
      naming: {
        // Don't hash the filename for easier integration
        entry: '[dir]/[name].[ext]'
      }
    });

    if (!buildResult.success) {
      console.error('Build failed:');
      for (const message of buildResult.logs) {
        console.error(message);
      }
      process.exit(1);
    }

    // Get the bundled JavaScript code
    const bundledJs = await buildResult.outputs[0].text();

    // Read the HTML template
    const htmlTemplate = readFileSync('./src/dashboard/arkiv-dashboard.html', 'utf-8');

    // Create the final script tag with the bundled code
    const finalScript = `
    <script type="module">
      ${bundledJs}

      // Initialize the dashboard when DOM is loaded
      document.addEventListener('DOMContentLoaded', () => {
        if (window.initArkivDashboard) {
          window.initArkivDashboard();
        }
      });
    </script>`;

    // Replace the placeholder script with the bundled code
    const finalHtml = htmlTemplate.replace(
      /<script type="module">[\s\S]*?<\/script>/,
      finalScript
    );

    // Write the final HTML to public directory
    const outputPath = './public/arkiv-dashboard.html';
    writeFileSync(outputPath, finalHtml, 'utf-8');

    console.log(`✓ Arkiv Dashboard built successfully: ${outputPath}`);
    console.log(`✓ Bundle size: ${(bundledJs.length / 1024).toFixed(2)} KB`);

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