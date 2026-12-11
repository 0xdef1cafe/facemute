import { readSettings, SETTINGS_KEY } from './settings.js';
import { directPhotoUrl, imageOrigin } from './photo-url.js';

const toggle = document.querySelector('#enabled');
const list = document.querySelector('#people');
const empty = document.querySelector('#empty');
const form = document.querySelector('#enroll');
const nameField = document.querySelector('#name');
const photoField = document.querySelector('#photo');
const urlField = document.querySelector('#photo-url');
const dropzone = document.querySelector('#dropzone');
const submit = form.querySelector('button');
const status = document.querySelector('#status');
const displayChoices = [...document.querySelectorAll('input[name="display"]')];
const videoToggle = document.querySelector('#filter-videos');
const preview = document.querySelector('#display-preview');
const openSettings = document.querySelector('#open-settings');
const shownFaces = new Set();
const builtInPreviews = new Map([
  ['clavicular', 'clavicular-preview.jpg'],
  ['theo', 'theo-preview.jpg'],
]);

async function request(message) {
  const response = await chrome.runtime.sendMessage({ to: 'worker', ...message });
  if (!response?.ok) throw new Error(response?.error || 'Could not save changes.');
  return response;
}

function inform(message, error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
  status.hidden = !message;
}

function choosePhotoFor(name) {
  nameField.value = name;
  const details = form.closest('details');
  if (details) details.open = true;
  photoField.focus();
}

function renderFace(person, button, panel) {
  const shown = shownFaces.has(person.id);
  button.textContent = shown ? 'Hide face' : 'Show face';
  button.setAttribute('aria-label', shown ? `Hide face of ${person.name}` : `Show face of ${person.name}`);
  button.setAttribute('aria-expanded', String(shown));
  panel.hidden = !shown;
  panel.replaceChildren();
  if (!shown) return;

  const source = person.preview || builtInPreviews.get(person.id);
  if (source) {
    const photo = document.createElement('img');
    photo.src = source;
    photo.alt = `Reference photo of ${person.name}`;
    photo.width = photo.height = 112;
    panel.append(photo);
  } else {
    const add = document.createElement('button');
    add.textContent = 'Add a photo to preview';
    add.addEventListener('click', () => choosePhotoFor(person.name));
    panel.append(add);
  }
}

function render({ enabled, people, display, filterVideos }) {
  toggle.checked = enabled;
  toggle.disabled = false;
  for (const choice of displayChoices) {
    choice.checked = choice.value === display;
    choice.disabled = false;
  }
  if (videoToggle) {
    videoToggle.checked = filterVideos;
    videoToggle.disabled = false;
  }
  if (preview) preview.dataset.display = display;
  empty.hidden = people.length > 0;
  list.replaceChildren(...people.map(person => {
    const row = document.createElement('li');
    const summary = document.createElement('div');
    summary.className = 'person-summary';
    const label = document.createElement('div');
    label.className = 'person';
    const name = document.createElement('strong');
    name.textContent = person.name;
    const count = document.createElement('small');
    const total = person.references.length;
    count.textContent = `${total} ${total === 1 ? 'reference' : 'references'}`;
    const faceButton = document.createElement('button');
    const face = document.createElement('div');
    face.id = `face-preview-${person.id}`;
    face.className = 'face-preview';
    faceButton.setAttribute('aria-controls', face.id);
    faceButton.addEventListener('click', () => {
      if (shownFaces.has(person.id)) shownFaces.delete(person.id);
      else shownFaces.add(person.id);
      renderFace(person, faceButton, face);
    });
    renderFace(person, faceButton, face);
    const remove = document.createElement('button');
    remove.textContent = 'Unmute';
    remove.setAttribute('aria-label', `Unmute ${person.name}`);
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      try {
        await request({ type: 'unmute', id: person.id });
        shownFaces.delete(person.id);
        render(await readSettings());
        inform(`Unmuted ${person.name}.`);
      } catch {
        remove.disabled = false;
        inform('Could not save changes.', true);
      }
    });
    label.append(name, count);
    const actions = document.createElement('div');
    actions.className = 'person-actions';
    actions.append(faceButton);
    if (preview) {
      const addPhoto = document.createElement('button');
      addPhoto.textContent = 'Add photo';
      addPhoto.setAttribute('aria-label', `Add a photo for ${person.name}`);
      addPhoto.addEventListener('click', () => choosePhotoFor(person.name));
      actions.append(addPhoto);
    }
    actions.append(remove);
    summary.append(label, actions);
    row.append(summary, face);
    return row;
  }));
}

async function resizePhoto(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.93);
  } finally {
    bitmap.close();
  }
}

toggle.addEventListener('change', async () => {
  const enabled = toggle.checked;
  toggle.disabled = true;
  try {
    await request({ type: 'toggle', enabled });
    render(await readSettings());
    inform(enabled ? 'Filtering is on.' : 'Filtering is paused.');
  } catch {
    toggle.checked = !enabled;
    toggle.disabled = false;
    inform('Could not save changes.', true);
  }
});

for (const choice of displayChoices) {
  choice.addEventListener('change', async () => {
    try {
      await request({ type: 'display', display: choice.value });
      render(await readSettings());
      inform('Timeline display saved.');
    } catch {
      render(await readSettings());
      inform('Could not save the timeline display.', true);
    }
  });
}

videoToggle?.addEventListener('change', async () => {
  try {
    await request({ type: 'filter-videos', enabled: videoToggle.checked });
    inform('Video setting saved.');
  } catch {
    render(await readSettings());
    inform('Could not save the video setting.', true);
  }
});

photoField.addEventListener('change', () => {
  if (photoField.files.length) urlField.value = '';
});
urlField.addEventListener('input', () => {
  if (urlField.value) photoField.value = '';
});

dropzone.addEventListener('dragover', event => {
  event.preventDefault();
  dropzone.classList.add('drag-over');
});
dropzone.addEventListener('dragleave', event => {
  if (!(event.relatedTarget instanceof Node) || !dropzone.contains(event.relatedTarget)) dropzone.classList.remove('drag-over');
});
dropzone.addEventListener('drop', event => {
  event.preventDefault();
  dropzone.classList.remove('drag-over');
  const { dataTransfer } = event;
  const file = dataTransfer.files[0];
  if (file) {
    if (file.type && !file.type.startsWith('image/')) {
      inform('Drop an image file with one clear face.', true);
      return;
    }
    const selected = new DataTransfer();
    selected.items.add(file);
    photoField.files = selected.files;
    urlField.value = '';
    inform('');
    return;
  }
  const droppedUrl = dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line => line && !line.startsWith('#')) || dataTransfer.getData('text/plain');
  const link = directPhotoUrl(droppedUrl);
  if (!link) {
    inform('Drop an image file or a direct HTTPS image link.', true);
    return;
  }
  photoField.value = '';
  urlField.value = link.href;
  inform('');
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const name = nameField.value.trim();
  const file = photoField.files[0];
  const url = urlField.value.trim();
  if (!name || (!file && !url)) {
    inform('Enter a name and add a photo or image URL.', true);
    return;
  }
  const link = url ? directPhotoUrl(url) : null;
  if (url && !link) {
    inform('Use a direct HTTPS image link.', true);
    return;
  }

  submit.disabled = true;
  inform('Checking the photo…');
  try {
    if (link && link.hostname !== 'pbs.twimg.com') {
      const allowed = await chrome.permissions.request({ origins: [imageOrigin(link)] });
      if (!allowed) throw new Error('Allow access to the image site or upload the photo instead.');
    }
    const photo = link ? link.href : await resizePhoto(file);
    const response = await request({ type: 'enroll', photo, name });
    render(await readSettings());
    form.reset();
    const details = form.closest('details');
    if (details) details.open = false;
    inform(`Saved a reference for ${response.name}.`);
  } catch (error) {
    inform(error instanceof DOMException ? 'Could not read this photo. Try a JPG or PNG.' : error.message, true);
  } finally {
    submit.disabled = false;
  }
});

openSettings?.addEventListener('click', async () => {
  try {
    await chrome.runtime.openOptionsPage();
  } catch {
    inform('Could not open FaceMute settings.', true);
  }
});

chrome.storage.onChanged.addListener((updates, area) => {
  if (area === 'local' && updates[SETTINGS_KEY]) readSettings().then(render).catch(() => {});
});
readSettings().then(render, () => inform('Could not load FaceMute settings.', true));
