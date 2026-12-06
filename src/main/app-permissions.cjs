'use strict';

function restrictAppPermissions(session, getMainContents, appOrigin, readingInstalledFonts = () => false) {
  const page = appOrigin + '/index.html';
  function allowed(contents, permission, details) {
    return !!contents && contents === getMainContents()
      && (permission === 'fullscreen' || (permission === 'local-fonts' && readingInstalledFonts(contents)))
      && details?.isMainFrame === true && details.requestingUrl === page && contents.getURL() === page;
  }
  session.setPermissionRequestHandler((contents, permission, respond, details) => {
    respond(allowed(contents, permission, details));
  });
  session.setPermissionCheckHandler((contents, permission, origin, details) =>
    (origin === appOrigin || origin === appOrigin + '/') && allowed(contents, permission, details));
}

module.exports = { restrictAppPermissions };
