import clavicularReferences from './clavicular.json';
import clavicularVideoReference from './clavicular-video.json';
import theoReferences from './theo.json';

export const SETTINGS_KEY = 'faceMuteSettings';
export const DISPLAY = { hide: 'hide', cover: 'cover' };
const SETTINGS_VERSION = 2;
const theo = { id: 'theo', name: 'Theo (t3.gg)', references: theoReferences };
const defaults = {
  version: SETTINGS_VERSION,
  enabled: true,
  filterVideos: true,
  display: DISPLAY.hide,
  people: [
    { id: 'clavicular', name: 'Clavicular', references: [...clavicularReferences, clavicularVideoReference] },
    theo,
  ],
};

export function resolveSettings(saved) {
  if (!saved) return structuredClone(defaults);
  const settings = { ...saved, filterVideos: saved.filterVideos !== false, display: saved.display === DISPLAY.cover ? DISPLAY.cover : DISPLAY.hide };
  if (saved.version >= SETTINGS_VERSION) return settings;
  const people = saved.people.map(person => person.id === 'clavicular'
    ? { ...person, references: [...person.references, structuredClone(clavicularVideoReference)] }
    : person);
  // Version 0 predates Theo. Later versions may have intentionally removed him.
  if (!(saved.version >= 1)) people.push(structuredClone(theo));
  return { ...settings, version: SETTINGS_VERSION, people };
}

export async function readSettings() {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return resolveSettings(result[SETTINGS_KEY]);
}
