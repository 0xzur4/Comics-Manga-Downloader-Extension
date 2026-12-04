const { execFileSync } = require('child_process');
const path = require('path');
const packChrome = require('./pack-chrome.js');

const isProd = process.argv.includes('--prod');
const projectRoot = path.resolve(__dirname, '..');
const webpackCli = require.resolve('webpack-cli/bin/cli.js');

const webpackArgs = [webpackCli, '--config', 'webpack.config.chrome.js'];
if (isProd) {
  webpackArgs.push('--mode=production');
}

(async () => {
  try {
    execFileSync(process.execPath, webpackArgs, {
      stdio: 'inherit',
      cwd: projectRoot,
      env: {
        ...process.env,
        NODE_ENV: isProd ? 'production' : 'development',
      },
    });
    await packChrome();
  } catch (error) {
    console.error('\n❌ Chrome / Brave build failed:', error.message);
    process.exit(1);
  }
})();
