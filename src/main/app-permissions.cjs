'use strict';

function restrictAppPermissions(session, getMainContents, appOrigin) {
  const page = appOrigin + '/index.html';
  function allowFullscreen(contents, permission, details) {
    return permission === 'fullscreen' && !!contents && contents === getMainContents()
      && details?.isMainFrame === true && details.requestingUrl === page && contents.getURL() === page;
  }
  session.setPermissionRequestHandler((contents, permission, respond, details) => {
    respond(allowFullscreen(contents, permission, details));
  });
  session.setPermissionCheckHandler((contents, permission, origin, details) =>
    (origin === appOrigin || origin === appOrigin + '/') && allowFullscreen(contents, permission, details));
}

module.exports = { restrictAppPermissions };
