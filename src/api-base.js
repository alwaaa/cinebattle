// GitHub Pages serves the frontend; Render serves its API.
export function apiBase(location) {
  if (location.hostname === 'alwaaa.github.io') return 'https://cinebattle.onrender.com';
  if (['localhost', '127.0.0.1'].includes(location.hostname) && /^55\d\d$/.test(location.port)) {
    return 'http://' + location.hostname + ':8000';
  }
  return '.';
}
