const { execFileSync } = require('child_process');
const path = require('path');

const isProd = process.argv.includes('--prod');
const isListed = process.argv.includes('--listed');
const extraArgs = [];
if (isProd) extraArgs.push('--prod');
if (isListed) extraArgs.push('--listed');

const projectRoot = path.resolve(__dirname, '..');

console.log('🚀 Building and packing for Firefox, Chrome, and Brave...\n');

try {
  console.log('📦 Building Firefox extension...');
  execFileSync(process.execPath, [path.join(__dirname, 'pack-firefox.js'), ...extraArgs], {
    stdio: 'inherit',
    cwd: projectRoot,
  });
  console.log('\n✅ Firefox extension packed successfully!\n');

  console.log('📦 Building Chrome / Brave extension...');
  execFileSync(process.execPath, [path.join(__dirname, 'pack-chrome-runner.js'), ...extraArgs], {
    stdio: 'inherit',
    cwd: projectRoot,
  });
  console.log('\n✅ Chrome / Brave extension packed successfully!\n');

  console.log('🎉 All extensions built and packed successfully!');
  console.log('   Unpacked Firefox:        dist/firefox/');
  console.log('   Unpacked Chrome / Brave: dist/chrome/');
  console.log('   Firefox package:         web-ext-artifacts/firefox/');
  console.log('   Chrome / Brave package:  web-ext-artifacts/chrome/chrome-extension.zip');
} catch (error) {
  console.error('\n❌ Error building extensions:', error.message);
  process.exit(1);
}
