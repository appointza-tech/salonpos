/** Single maintained app version. Keep Android, iOS, and API in sync with these values. */
export const APP_VERSION = "1.0.10";
export const APP_BUILD = 12;

export function appVersionLabel() {
  return `${APP_VERSION} (${APP_BUILD})`;
}
