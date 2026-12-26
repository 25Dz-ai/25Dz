// Tema mengikuti sistem sampai pengguna memilih sendiri.
const KEY = 'pos.theme';
const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
export const currentTheme = () => localStorage.getItem(KEY) || system();

export function applyTheme() {
  const t = currentTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#161a19' : '#ffffff');
}
export function toggleTheme() {
  localStorage.setItem(KEY, currentTheme() === 'dark' ? 'light' : 'dark');
  applyTheme();
}
