const { execFileSync } = require('child_process');
const path = require('path');

const isProd = process.argv.includes('--prod');
const isListed = process.argv.includes('--listed');
const projectRoot = path.resolve(__dirname, '..');
const webpackCli = require.resolve('webpack-cli/bin/cli.js');
const webExtBin = path.join(projectRoot, 'node_modules', 'web-ext', 'bin', 'web-ext.js');

const webpackArgs = [webpackCli, '--config', 'webpack.config.js'];
if (isProd) {
  webpackArgs.push('--mode=production');
}

const webExtArgs = [
  webExtBin,
  'build',
  '--overwrite-dest',
  '--source-dir',
  './dist/firefox',
  '--artifacts-dir',
  './web-ext-artifacts/firefox',
];

try {
  execFileSync(process.execPath, webpackArgs, {
    stdio: 'inherit',
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: isProd ? 'production' : 'development',
      LISTED: isListed ? '1' : '',
    },
  });

  execFileSync(process.execPath, webExtArgs, {
    stdio: 'inherit',
    cwd: projectRoot,
  });
} catch (error) {
  console.error('\n❌ Firefox build failed:', error.message);
  process.exit(1);
}
