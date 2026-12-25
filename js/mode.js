// Which Multiflow this is: the PC app (talks to the server on this PC) or the cloud version
// (the copy on GitHub Pages that reads your encrypted data from your Google Drive).
export const CLOUD = /\.github\.io$/i.test(location.hostname) || new URLSearchParams(location.search).has('cloud');
export const DESKTOP = /\bElectron\//.test(navigator.userAgent);
if (CLOUD) document.documentElement.classList.add('is-cloud');
