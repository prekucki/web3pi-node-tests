#!/usr/bin/env bun

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { existsSync } from 'fs';

interface BuildOptions {
  minify?: boolean;
  sourcemap?: boolean | 'inline' | 'external' | 'none';
  target?: 'browser' | 'bun' | 'node';
  outdir?: string;
  splitting?: boolean;
  treeShaking?: boolean;
  define?: Record<string, string>;
}

async function buildAgentDetailPage(options: BuildOptions = {}): Promise<any> {
  const {
    minify = true,
    sourcemap = 'none',
    target = 'browser',
    outdir = './dist'
  } = options;

  console.log('🔨 Building Agent Detail Page for production...');

  try {
    // Ensure output directory exists
    if (!existsSync(outdir)) {
      mkdirSync(outdir, { recursive: true });
    }

    // Build the agent detail TypeScript bundle
    const buildResult = await Bun.build({
      entrypoints: ['./src/dashboard/agent-detail.ts'],
      target,
      format: 'esm' as const,
      minify,
      sourcemap,
      define: {
        'process.env.NODE_ENV': '"production"'
      },
      naming: {
        entry: '[dir]/[name].[ext]'
      },
      outdir: `${outdir}/js`,
    });

    if (!buildResult.success) {
      console.error('❌ Agent detail build failed:');
      for (const message of buildResult.logs) {
        console.error(message);
      }
      return null;
    }

    // Get the bundled JavaScript code
    const bundledJs = await buildResult.outputs[0].text();

    // Read the HTML template
    const htmlTemplate = readFileSync('./public/agent.html', 'utf-8');

    // Create script tag
    const initCode = `
      // Initialize the agent detail page when DOM is loaded
      document.addEventListener('DOMContentLoaded', () => {
        if (window.initAgentDetail) {
          window.initAgentDetail();
        }
      });`;

    const finalScript = `<script type="module">
${bundledJs}
${minify ? initCode.replace(/\s+/g, ' ').trim() : initCode}
</script>`;

    // Replace the placeholder script with the bundled code
    const finalHtml = htmlTemplate.replace(
      /<script type="module">[\s\S]*?<\/script>/,
      finalScript
    );

    // Write production files
    const publicOutputPath = './public/agent-built.html';
    const distOutputPath = `${outdir}/agent.html`;

    writeFileSync(publicOutputPath, finalHtml, 'utf-8');
    writeFileSync(distOutputPath, finalHtml, 'utf-8');

    // Generate build info
    const buildInfo = {
      buildTime: new Date().toISOString(),
      bundleSize: bundledJs.length,
      bundleSizeKB: (bundledJs.length / 1024).toFixed(2),
      minified: minify,
      target,
      type: 'agent-detail'
    };

    console.log('✅ Agent detail page built successfully!');
    console.log(`📦 Bundle size: ${buildInfo.bundleSizeKB} KB`);

    return buildInfo;

  } catch (error) {
    console.error('❌ Agent detail build error:', error);
    return null;
  }
}

async function buildArkivDashboardProduction(options: BuildOptions = {}) {
  const {
    minify = true,
    sourcemap = 'none',
    target = 'browser',
    outdir = './dist',
    splitting = false,
    treeShaking = true,
    define = {}
  } = options;

  console.log('🔨 Building Arkiv Dashboard for production...');
  console.log(`Target: ${target}, Minify: ${minify}, Sourcemap: ${sourcemap}`);

  try {
    // Ensure output directory exists
    if (!existsSync(outdir)) {
      mkdirSync(outdir, { recursive: true });
    }

    // Build configuration for production
    const buildConfig = {
      entrypoints: ['./src/dashboard/arkiv-dashboard.ts'],
      target,
      format: 'esm' as const,
      minify,
      sourcemap,
      splitting,
      treeShaking,
      define: {
        // Define environment
        'process.env.NODE_ENV': '"production"',
        ...define
      },
      naming: {
        entry: '[dir]/[name].[ext]',
        chunk: '[name]-[hash].[ext]',
        asset: '[name]-[hash].[ext]'
      },
      external: [], // Bundle everything for browser
      outdir: `${outdir}/js`,
    };

    // Build the TypeScript bundle
    const buildResult = await Bun.build(buildConfig);

    if (!buildResult.success) {
      console.error('❌ Build failed:');
      for (const message of buildResult.logs) {
        console.error(message);
      }
      process.exit(1);
    }

    // Get the bundled JavaScript code
    const bundledJs = await buildResult.outputs[0].text();

    // Read the HTML template
    const htmlTemplate = readFileSync('./src/dashboard/arkiv-dashboard.html', 'utf-8');

    // Create script tag with proper initialization
    const initCode = `
      // Initialize the dashboard when DOM is loaded
      document.addEventListener('DOMContentLoaded', () => {
        if (window.initArkivDashboard) {
          window.initArkivDashboard();
        }
        if (window.setupRouting) {
          window.setupRouting();
        }
      });`;

    const finalScript = `<script type="module">
${bundledJs}
${minify ? initCode.replace(/\s+/g, ' ').trim() : initCode}
</script>`;

    // Replace the placeholder script with the bundled code
    const finalHtml = htmlTemplate.replace(
      /<script type="module">[\s\S]*?<\/script>/,
      finalScript
    );

    // Write production files
    const publicOutputPath = './public/arkiv-dashboard.html';
    const distOutputPath = `${outdir}/arkiv-dashboard.html`;

    writeFileSync(publicOutputPath, finalHtml, 'utf-8');
    writeFileSync(distOutputPath, finalHtml, 'utf-8');

    // Generate build info
    const buildInfo = {
      buildTime: new Date().toISOString(),
      bundleSize: bundledJs.length,
      bundleSizeKB: (bundledJs.length / 1024).toFixed(2),
      minified: minify,
      sourcemap: sourcemap !== 'none',
      target,
      files: {
        public: publicOutputPath,
        dist: distOutputPath
      }
    };

    writeFileSync(
      `${outdir}/build-info.json`,
      JSON.stringify(buildInfo, null, 2),
      'utf-8'
    );

    console.log('✅ Production build completed successfully!');
    console.log(`📦 Bundle size: ${buildInfo.bundleSizeKB} KB`);
    console.log(`📁 Output files:`);
    console.log(`   - ${publicOutputPath} (for server)`);
    console.log(`   - ${distOutputPath} (for distribution)`);
    console.log(`   - ${outdir}/build-info.json (build metadata)`);

    return buildInfo;

  } catch (error) {
    console.error('❌ Build error:', error);
    process.exit(1);
  }
}

// CLI interface
async function main() {
  const args = process.argv.slice(2);
  const options: BuildOptions = {};
  let buildAgent = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case '--dev':
      case '--development':
        options.minify = false;
        options.sourcemap = 'inline';
        break;
      case '--prod':
      case '--production':
        options.minify = true;
        options.sourcemap = 'none';
        break;
      case '--sourcemap':
        options.sourcemap = 'external';
        break;
      case '--no-minify':
        options.minify = false;
        break;
      case '--outdir':
        options.outdir = args[++i];
        break;
      case '--splitting':
        options.splitting = true;
        break;
      case '--agent':
        buildAgent = true;
        break;
      case '--all':
        buildAgent = true; // Build both when --all is specified
        break;
      case '--help':
        console.log(`
Usage: bun run src/dashboard/build-production.ts [options]

Options:
  --dev, --development    Development build (no minify, inline sourcemaps)
  --prod, --production    Production build (minify, no sourcemaps) [default]
  --sourcemap            Generate external source maps
  --no-minify            Disable minification
  --outdir <dir>         Output directory (default: ./dist)
  --splitting            Enable code splitting
  --agent                Build agent detail page only
  --all                  Build both dashboard and agent detail page
  --help                 Show this help
        `);
        process.exit(0);
    }
  }

  // Default to production build
  if (options.minify === undefined && options.sourcemap === undefined) {
    options.minify = true;
    options.sourcemap = 'none';
  }

  if (buildAgent && !args.includes('--all')) {
    // Build only agent detail page
    await buildAgentDetailPage(options);
  } else {
    // Build dashboard (and agent if --all specified)
    await buildArkivDashboardProduction(options);

    if (args.includes('--all')) {
      console.log('\n' + '='.repeat(50));
      await buildAgentDetailPage(options);
    }
  }
}

// Run if called directly
if (import.meta.main) {
  await main();
}

export { buildArkivDashboardProduction };