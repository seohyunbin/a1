import { names, seasons, listCategories, listPhotos, dimensions, getOriginal } from './archive.js';
import { showPhoto } from './viewer.js';
import { closet } from './closet.js';

const nav = document.querySelector('nav');
const seasonNav = document.querySelector('#seasons');
const grid = document.querySelector('#grid');
const home = document.querySelector('#home');
let selected = null;
let revision = 0;

const visible = new IntersectionObserver(async entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) {
      if (target.src) URL.revokeObjectURL(target.src);
      target.removeAttribute('src');
      delete target.dataset.loading;
      continue;
    }
    if (target.src || target.dataset.loading) continue;
    target.dataset.loading = '1';
    const blob = await getOriginal(Number(target.dataset.id));
    if (target.isConnected && target.dataset.loading && !target.src) {
      target.src = URL.createObjectURL(blob);
    }
  }
}, { root: grid, rootMargin: '600px 0px' });

async function select(name) {
  if (name === selected) return;
  const token = ++revision;
  selected = name;
  const outfit = name === 'Outfit' || seasons.includes(name);
  seasonNav.hidden = !outfit;
  document.querySelectorAll('nav button').forEach(button => {
    const label = button.textContent;
    button.setAttribute('aria-pressed', String(label === name || (outfit && label === 'Outfit')));
  });
  visible.disconnect();
  for (const image of grid.querySelectorAll('img[src]')) URL.revokeObjectURL(image.src);
  grid.replaceChildren();
  grid.hidden = false;
  home.hidden = true;
  grid.hidden = name === 'Closet';
  closet(grid.hidden);
  if (grid.hidden) return;

  const categories = await listCategories();
  const matching = categories.filter(row => row.name === name ||
    (name === 'Outfit' && seasons.includes(row.name)));
  const groups = await Promise.all(matching.map(row => listPhotos(row.id)));
  // A single outfit may belong to multiple seasons.
  const unique = new Map(groups.flat().map(photo => [photo.id, photo]));
  const photos = [...unique.values()].sort((a, b) => b.id - a.id);
  if (revision !== token) return;
  const columns = Array.from({ length: 3 }, () => document.createElement('div'));
  grid.append(...columns);
  grid.scrollTop = 0;
  const heights = [0, 0, 0];
  const width = columns[0].clientWidth;
  for (const [position, photo] of photos.entries()) {
    if (!photo.width) Object.assign(photo, await dimensions(await getOriginal(photo.id)));
    if (revision !== token) return;
    const column = heights.indexOf(Math.min(...heights));
    const button = document.createElement('button');
    const img = new Image(photo.width, photo.height);
    img.dataset.id = photo.id;
    img.alt = name + ' ' + (position + 1);
    img.decoding = 'async';
    button.append(img);
    button.onclick = () => showPhoto(photos, position);
    columns[column].append(button);
    heights[column] += width * photo.height / photo.width + 2;
    visible.observe(img);
  }
}

for (const name of [...names, 'Closet', ...seasons]) {
  const button = document.createElement('button');
  const label = document.createElement('span');
  label.textContent = name;
  button.append(label);
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => select(name);
  (seasons.includes(name) ? seasonNav : nav).append(button);
}

const picker = document.querySelector('#photos');

// Call synchronously from a touch/click handler. Cancelling leaves no pending promise.
export function choosePhotos(onSelection) {
  picker.value = '';
  picker.onchange = () => {
    const files = Array.from(picker.files);
    picker.value = '';
    picker.onchange = null;
    if (files.length) onSelection(files);
  };
  picker.click();
}

for (const event of ['gesturestart', 'gesturechange']) {
  document.addEventListener(event, e => e.preventDefault(), { passive: false });
}

let lastY;
document.addEventListener('touchstart', e => {
  lastY = e.touches[0].clientY;
}, { passive: true });

document.addEventListener('touchmove', e => {
  const area = e.target.closest('[data-scroll]');
  const y = e.touches[0].clientY;
  const dy = y - lastY;
  lastY = y;
  if (e.touches.length > 1 || !area ||
      (dy > 0 && area.scrollTop <= 0) ||
      (dy < 0 && area.scrollTop + area.clientHeight >= area.scrollHeight - 1)) {
    if (e.cancelable) e.preventDefault();
  }
}, { passive: false });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(console.error);
}
