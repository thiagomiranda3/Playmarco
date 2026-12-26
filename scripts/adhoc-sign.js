'use strict';
// electron-builder afterPack hook: without a Developer ID certificate the macOS
// bundle is left with Electron's stale signature, which macOS rejects on Apple
// Silicon. Re-sign it ad hoc so the app at least launches.
const path = require('path');
const { execFileSync } = require('child_process');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin' || process.platform !== 'darwin') return;
  // With a real certificate electron-builder signs the app itself after this hook.
  if (process.env.CSC_LINK || process.env.CSC_NAME) return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
