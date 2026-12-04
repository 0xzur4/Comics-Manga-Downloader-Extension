const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

const distDir = path.resolve(__dirname, '../dist/chrome');
const outputDir = path.resolve(__dirname, '../web-ext-artifacts/chrome');
const zipFile = path.join(outputDir, 'chrome-extension.zip');

function addDirToZip(zip, dirPath, baseDir) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
    if (entry.isDirectory()) {
      addDirToZip(zip, fullPath, baseDir);
    } else if (entry.isFile()) {
      // Always exclude source maps across all platforms (Windows, macOS, Linux)
      if (entry.name.endsWith('.map')) continue;
      zip.file(relPath, fs.readFileSync(fullPath));
    }
  }
}

async function packChrome() {
  if (!fs.existsSync(distDir)) {
    throw new Error(`Build directory not found: ${distDir}`);
  }

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  if (fs.existsSync(zipFile)) {
    fs.unlinkSync(zipFile);
  }

  const zip = new JSZip();
  addDirToZip(zip, distDir, distDir);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  fs.writeFileSync(zipFile, buffer);
  console.log(`\n✅ Chrome / Brave extension packed successfully: ${zipFile}`);
}

if (require.main === module) {
  packChrome().catch((error) => {
    console.error('\n❌ Failed to create Chrome / Brave zip file:', error.message);
    process.exit(1);
  });
}

module.exports = packChrome;
