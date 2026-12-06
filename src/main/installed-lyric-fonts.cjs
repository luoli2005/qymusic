'use strict';

function createInstalledFontAccess() {
  const active = new WeakSet();
  return {
    allows: contents => active.has(contents),
    async list(contents) {
      if (active.has(contents)) throw Error('正在读取系统字体。');
      active.add(contents);
      try {
        return await contents.executeJavaScript(`(async()=>{
          if (!navigator.userActivation.isActive || typeof window.queryLocalFonts !== 'function')
            throw Error('请从主窗口点击系统字体。');
          const fonts = await window.queryLocalFonts();
          return fonts.map(({family,fullName,postscriptName})=>({family,fullName,postscriptName}));
        })()`);
      } finally { active.delete(contents); }
    },
  };
}

module.exports = {createInstalledFontAccess};
