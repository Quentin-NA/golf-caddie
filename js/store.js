// Tout est enregistré sur le téléphone, dans localStorage.
const DEFAULTS = {
  courses: {},
  rounds: [],
  settings: {
    index: 54,
    unit: 'm',
    hazards: true,
    swing: { driver: null, iron: null, unit: 'mph' }, // vitesses en mph
    gear: {}, // par club : { type, brand, model, loft, dist, shaft, flex... }
    custom: [], // noms des clubs ajoutés par le joueur
    ball: '',
    hand: 'right', // droitier ou gaucher : inverse l'effet des pentes
    gearDone: false,
    clubs: ['Driver', 'Bois 3', 'Hybride', 'Fer 5', 'Fer 6', 'Fer 7', 'Fer 8', 'Fer 9', 'PW', 'SW', 'Putter'],
  },
};
const KEY = 'golf-caddie';

function complete(data) {
  return {
    courses: data?.courses ?? {},
    rounds: data?.rounds ?? [],
    settings: {
      ...DEFAULTS.settings,
      ...data?.settings,
      swing: { ...DEFAULTS.settings.swing, ...data?.settings?.swing },
      gear: { ...data?.settings?.gear },
    },
  };
}

export const db = complete(JSON.parse(localStorage.getItem(KEY) ?? 'null'));

export function save() {
  localStorage.setItem(KEY, JSON.stringify(db));
}

export const exportData = () => JSON.stringify({ app: KEY, ...db });

export function importData(text) {
  const data = JSON.parse(text);
  if (data?.app !== KEY || !Array.isArray(data.rounds) || typeof data.courses !== 'object') {
    throw new Error("Ce fichier n'est pas une sauvegarde de Golf Caddie.");
  }
  Object.assign(db, complete(data));
  save();
}
