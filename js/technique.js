// Conseils techniques pour réaliser le coup conseillé. « Avant » désigne le côté de la cible :
// les textes valent donc pour un droitier comme pour un gaucher.

// Coup de base selon le club et la longueur.
const KINDS = {
  driver: {
    name: 'Driver au départ',
    ball: "En face du talon avant, la moitié de la balle au-dessus de la tête de club posée au sol.",
    stance: "Pieds un peu plus larges que les épaules, épaule avant légèrement plus haute que l'autre.",
    swing: 'Monte sans te presser et touche la balle en remontant, le buste derrière elle.',
    thought: 'Finis en équilibre, face à la cible.',
    avoid: "Vouloir taper plus fort : tu perds le centre de la face, donc de la distance.",
  },
  teeWood: {
    name: 'Bois ou hybride au départ',
    ball: "Un peu à l'intérieur du talon avant, sur un tee bas : la balle dépasse à peine du sol.",
    stance: 'Pieds à largeur d\'épaules, poids réparti également.',
    swing: 'Balaie la balle presque à plat, comme si elle était posée sur le gazon.',
    thought: 'Brosse le sol sous la balle.',
    avoid: 'Essayer de la soulever : le loft s\'en charge.',
  },
  teeIron: {
    name: 'Fer au départ',
    ball: "Tee très bas, tête au ras de l'herbe. Balle au centre, un peu vers l'avant avec un fer long.",
    stance: "Pieds à largeur d'épaules, mains très légèrement devant la balle.",
    swing: 'Même swing que sur le fairway : la balle d\'abord, le sol ensuite.',
    thought: 'Le tee ne change rien au geste.',
    avoid: 'Remonter le corps à l\'impact et prendre la balle en haut.',
  },
  wood: {
    name: 'Bois ou hybride au sol',
    ball: "Deux à trois balles à l'intérieur du talon avant, un peu plus au centre avec un hybride.",
    stance: "Pieds à largeur d'épaules, poids réparti également.",
    swing: "Frappe légèrement descendante, avec un divot à peine visible. Garde l'angle du buste jusqu'à l'impact.",
    thought: 'Brosse l\'herbe juste après la balle.',
    avoid: 'Basculer en arrière pour faire monter la balle : c\'est le top assuré.',
  },
  iron: {
    name: 'Fer plein',
    ball: "Au centre avec un petit fer, une à deux balles vers l'avant avec un fer long.",
    stance: "Pieds à largeur d'épaules, mains légèrement devant la balle.",
    swing: "Transfère ton poids sur le pied avant en descendant. Touche la balle, puis le sol juste après.",
    thought: 'Le divot commence après la balle.',
    avoid: 'Rester sur le pied arrière : tu grattes ou tu toppes.',
  },
  wedge: {
    name: 'Wedge plein',
    ball: 'Au centre des pieds.',
    stance: 'Pieds un peu plus serrés que les épaules, 55 % du poids sur le pied avant.',
    swing: 'Montée aux trois quarts, rythme régulier, et accélère à travers la balle.',
    thought: 'Contrôle avant puissance.',
    avoid: 'Forcer : la balle monte plus haut, sans aller plus loin.',
  },
  partial: {
    name: 'Wedge dosé',
    ball: 'Au centre des pieds.',
    stance: 'Pieds serrés, un peu ouverts vers la cible, 60 % du poids sur le pied avant.',
    thought: 'Tourne le buste, les bras suivent.',
    avoid: 'Grande montée puis freinage. Fais plutôt une petite montée et accélère.',
  },
  half: {
    name: 'Demi-coup, système horloge',
    ball: 'Au centre des pieds.',
    stance: 'Pieds plus serrés que sur un coup plein, 60 % du poids sur le pied avant.',
    thought: 'Même rythme à chaque fois : seule l\'horloge règle la distance.',
    avoid: 'Monter plus haut que prévu puis freiner. Garde 9 h et accélère à travers la balle.',
  },
  pitch: {
    name: 'Pitch court',
    ball: 'Au centre des pieds.',
    stance: 'Pieds serrés, un peu ouverts, 60 % du poids sur le pied avant, face légèrement ouverte.',
    swing: "Montée jusqu'aux hanches, puis laisse la semelle du club glisser sous la balle.",
    thought: 'Fais-la atterrir en douceur sur le green.',
    avoid: 'Donner un coup de poignets pour lever la balle.',
  },
  chip: {
    name: 'Chip roulé',
    ball: 'Un peu en arrière du centre.',
    stance: 'Pieds presque joints, 65 % du poids sur le pied avant, mains devant la balle.',
    swing: 'Mouvement de putting avec les épaules, poignets fermes.',
    thought: 'Pose-la vite sur le green et laisse-la rouler.',
    avoid: 'Casser les poignets à l\'impact.',
  },
  splash: {
    name: 'Sortie de bunker',
    ball: "En face du talon avant.",
    stance: 'Ancre tes pieds dans le sable, un peu ouverts. Ouvre la face avant de prendre ton grip. Poids sur le pied avant.',
    swing: "Entre dans le sable environ 5 cm derrière la balle et traverse jusqu'au finish.",
    thought: 'C\'est le sable qui sort la balle.',
    avoid: 'Ralentir à l\'impact : la balle reste dans le bunker. Et ne pose pas le club dans le sable avant de jouer.',
    extra: 'Balle enfoncée : face droite, entre plus près de la balle. Elle sortira basse et roulera.',
  },
  putt: {
    name: 'Putt',
    ball: "Légèrement en avant du centre, les yeux au-dessus de la balle ou juste à l'intérieur.",
    stance: 'Grip léger, épaules et avant-bras relâchés.',
    swing: 'Balancier des épaules, aussi long derrière que devant.',
    thought: 'Sur un long putt, pense au dosage : vise un cercle d\'un mètre autour du trou.',
    avoid: 'Lever la tête avant que la balle soit partie.',
  },
};

// Ce que le lie change au coup de base. « swing » ne remplace que celui d'un coup plein.
const BY_LIE = {
  rough: { extra: "Tiens le club un peu plus fermement et attaque plus verticalement pour prendre moins d'herbe." },
  deep: {
    ball: 'Au centre ou juste en arrière.',
    swing: 'Montée plus verticale, frappe descendante, et traverse l\'herbe sans t\'arrêter.',
    extra: "Serre davantage les derniers doigts de la main avant et ouvre un peu la face : l'herbe la referme.",
    thought: "Accélère à travers l'herbe.",
    avoid: 'Prendre un club long pour rattraper le coup.',
  },
  bunker: {
    ball: 'Au centre, ou une demi-balle en arrière de ta position habituelle.',
    stance: "Ancre un peu tes pieds et raccourcis d'autant ta prise sur le grip. Bas du corps calme.",
    swing: 'Swing aux trois quarts, buste stable. Touche la balle avant le sable.',
    thought: 'Regarde le haut de la balle.',
    avoid: "Creuser le sable avant la balle. Et ne pose pas le club dans le sable avant de jouer.",
  },
  divot: {
    ball: 'Une balle en arrière de ta position habituelle, mains devant.',
    swing: 'Frappe franchement descendante, avec un finish court.',
    thought: 'Pince la balle contre le sol.',
  },
  hard: {
    ball: 'Une demi-balle en arrière de ta position habituelle.',
    extra: 'Le club rebondit sur sol dur : touche la balle en premier, et évite d\'ouvrir la face d\'un wedge.',
  },
  trees: {
    name: 'Balle basse sous les arbres',
    ball: 'En arrière du centre, mains nettement devant.',
    stance: 'Prise raccourcie, 60 % du poids sur le pied avant.',
    swing: 'Demi-montée, demi-finish, mains basses après l\'impact.',
    thought: 'Finis court et bas.',
    avoid: 'Tenter le trou de souris entre les branches.',
  },
};

const BY_SLOPE = {
  up: "Mets tes épaules parallèles à la pente et suis-la avec le club. Balle un peu vers l'avant.",
  down: 'Mets tes épaules parallèles à la pente, poids sur le pied avant, balle un peu en arrière. Le club suit la pente vers le bas.',
  above: 'Raccourcis ta prise et tiens-toi plus droit. Swing plus à plat, en gardant l\'équilibre.',
  below: 'Fléchis davantage les genoux, tiens le club en bout de grip et garde cette hauteur jusqu\'à l\'impact.',
};

// Vidéos YouTube en français, vérifiées une par une : [identifiant, sujet, chaîne, durée].
export const VIDEOS = {
  driver: ['I6GBwBSAjPk', 'Bien taper ton driver', 'Decathlon', '1 min 41'],
  teeWood: ['3zb51wunJQU', 'Le bois 3 sur un tee', 'Simon Camirand', '3 min 58'],
  teeIron: ['2SgVkolwalY', 'La hauteur du tee pour chaque club', 'Pierrick Golfswing', '7 min 46'],
  wood: ['oZxlVycHXig', 'Jouer les bois de parcours', 'Decathlon', '1 min 45'],
  hybrid: ['qEAg4f8eTaA', 'Jouer les hybrides', 'Decathlon', '1 min 26'],
  iron: ['MBq9gPkVsR4', 'Toucher la balle puis la terre', 'Paul Lambersens', '7 min 38'],
  wedge: ['NSK8Seexj_0', 'Les wedges entre 30 et 100 m', 'Decathlon', '1 min 23'],
  partial: ['b8Mw8pWh5JI', 'Les approches entre 20 et 60 m', 'Paul Lambersens', '5 min 46'],
  pitch: ['Il5P-cHX9vM', "L'approche levée", 'Decathlon', '1 min 35'],
  chip: ['uS46DgI_87U', 'Le chip roulé', 'Mathieu Lamote', '3 min 44'],
  splash: ['rI0Ui_3gFqE', 'Sortir des bunkers', 'Decathlon', '1 min 26'],
  putt: ['0cZVfsvXayQ', 'La mécanique du putting', 'Golftechnic', '8 min 26'],
  rough: ['jTDLcBCFRs4', "Sortir d'un rough épais", 'Marion Ricordeau', '1 min 39'],
  bunker: ['vOrOZBIlHKU', 'Les bunkers de fairway', 'ffgolf', '3 min 27'],
  divot: ['3BDVTK3xVKw', 'La balle dans un divot', 'Golf Clément Ader', '2 min 24'],
  trees: ['n-4Xfdij-F4', 'Jouer une balle basse', 'Adrien Dubois', '10 min 25'],
  slope: ['QUXNBGroA7I', 'Balle en montée ou en descente', 'Decathlon', '1 min 48'],
  side: ['zvYkSkB-9OA', 'Balle plus haute ou plus basse que les pieds', 'Decathlon', '1 min 37'],
};

// La vidéo du coup, puis celles du lie et de la pente s'ils changent le geste.
function videosFor(kind, { type, lie, slope }) {
  if (kind === 'putt') return [VIDEOS.putt];
  const stroke = kind === 'half' ? 'partial' : lie === 'trees' ? 'trees' : kind === 'wood' && type === 'Hybride' ? 'hybrid' : kind;
  const situation = kind !== 'splash' && { rough: 'rough', deep: 'rough', bunker: 'bunker', divot: 'divot' }[lie];
  const ground = { up: 'slope', down: 'slope', above: 'side', below: 'side' }[slope];
  return [stroke, situation, ground].filter(Boolean).map((k) => VIDEOS[k]);
}

function kindOf({ type, half, lie, soft, splash, length, guarded, onGreen }) {
  if (onGreen) return 'putt';
  if (splash) return 'splash';
  if (soft && length <= 30) return type === 'Wedge' && (guarded || lie === 'deep') ? 'pitch' : 'chip';
  if (soft && type === 'Wedge') return 'partial';
  if (half) return 'half';
  if (type === 'Driver') return 'driver';
  if (type === 'Bois' || type === 'Hybride') return lie === 'tee' ? 'teeWood' : 'wood';
  if (type === 'Wedge') return 'wedge';
  return lie === 'tee' ? 'teeIron' : 'iron';
}

// Amplitude d'un coup dosé, selon la part du coup plein à jouer.
function halfSwing(part) {
  if (part < 0.5) return "Mains à hauteur de hanches à la montée, même hauteur au finish.";
  if (part < 0.75) return "Bras avant à l'horizontale à la montée, finish symétrique.";
  return 'Montée aux trois quarts, finish aux trois quarts.';
}

// guarded : bunker ou eau devant le green. head : vent de face en m/s (négatif s'il est arrière).
export function technique({ type, half, hand, lie, slope, soft, splash, length, full, guarded, head = 0, onGreen }) {
  const kind = kindOf({ type, half, lie, soft, splash, length, guarded, onGreen });
  const base = { ...KINDS[kind], videos: videosFor(kind, { type, lie, slope }) };
  if (kind === 'partial') base.swing = halfSwing(length / full);
  if (kind === 'half') {
    const [up, end] = hand === 'left' ? [3, 9] : [9, 3];
    base.swing = `Imagine une horloge vue de face : ta tête à 12 h, la balle à 6 h. Monte le bras avant à l'horizontale, à ${up} h, puis finis à la même hauteur, à ${end} h.`;
  }
  if (kind === 'putt' || kind === 'splash') return { ...base, extras: [base.extra, kind === 'splash' && BY_SLOPE[slope]].filter(Boolean) };

  const L = BY_LIE[lie] ?? {};
  const short = kind === 'chip' || kind === 'pitch' || kind === 'partial' || kind === 'half';
  const out = { ...base, ...L };
  // Sur un petit coup, le lie ajoute une consigne mais ne change pas l'amplitude ni l'appui.
  if (short && lie !== 'trees') Object.assign(out, { swing: base.swing, stance: base.stance, thought: base.thought, avoid: base.avoid });
  // Un club plus long que nécessaire se dose comme un wedge.
  if (soft && !short && lie !== 'trees') Object.assign(out, { name: `${type} dosé`, swing: halfSwing(length / full) });
  const extras = [L.extra, BY_SLOPE[slope]];
  if (!short && head > 4) extras.push('Vent de face : le club en tient déjà compte. Swingue calmement, taper plus fort fait monter la balle.');
  if (!short && head < -4 && type !== 'Wedge') extras.push('Vent arrière : laisse la balle monter, le vent la portera.');
  return { ...out, extras: extras.filter(Boolean) };
}
