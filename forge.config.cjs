const path = require('node:path');
const { execFileSync } = require('node:child_process');

module.exports = {
  outDir: process.env.SHIPIN_FORGE_OUT || path.join(__dirname, 'out'),
  packagerConfig: {
    asar: true,
    appBundleId: 'com.qymusic.desktop',
    appCategoryType: 'public.app-category.music',
    icon: path.join(__dirname, 'build', 'icon'),
    // Runtime JavaScript, including production libraries, is bundled by esbuild and Vite.
    ignore: file => Boolean(file) && file !== '/package.json' && file !== '/dist' && !['main', 'preload', 'renderer'].some(part => file === '/dist/' + part || file.startsWith('/dist/' + part + '/')),
  },
  makers: [
    { name: '@electron-forge/maker-dmg', platforms: ['darwin'], config: { format: 'UDZO' } },
    { name: '@electron-forge/maker-squirrel', platforms: ['win32'], config: { name: 'Shipin', setupIcon: path.join(__dirname, 'build/icon.ico') } },
  ],
  hooks: {
    postPackage: async (_config, result) => {
      if (result.platform !== 'darwin') return;
      for (const directory of result.outputPaths) {
        const bundle = path.join(directory, '拾频.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', bundle], { stdio: 'inherit' });
        execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
      }
    },
  },
};
