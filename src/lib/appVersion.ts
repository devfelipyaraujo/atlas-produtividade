export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.1';
export const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'local';
export const APP_VERSION_LABEL = `v${APP_VERSION}`;
export const APP_VERSION_TITLE = `ATLAS ${APP_VERSION_LABEL} (build ${APP_COMMIT})`;
