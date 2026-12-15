/**
 * Visual-only Ball Type classification for the Ball Dex (Codex).
 * Mirrors RARITY_META styling so players can filter and sort all 150 balls by Type
 * without affecting combat stats or gameplay mechanics.
 */

export const BALL_TYPE_META = Object.freeze({
  Countryball: {
    id: 'Countryball',
    label: 'Countryball',
    icon: '🌍',
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.14)',
    border: '#0284c7',
    order: 1,
  },
  Evil: {
    id: 'Evil',
    label: 'Evil',
    icon: '😈',
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.16)',
    border: '#be123c',
    order: 2,
  },
  Nature: {
    id: 'Nature',
    label: 'Nature',
    icon: '🌿',
    color: '#4ade80',
    bg: 'rgba(74, 222, 128, 0.15)',
    border: '#15803d',
    order: 3,
  },
  Elemental: {
    id: 'Elemental',
    label: 'Elemental',
    icon: '🌪️',
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.16)',
    border: '#c2410c',
    order: 4,
  },
  Cosmic: {
    id: 'Cosmic',
    label: 'Cosmic',
    icon: '🌌',
    color: '#a78bfa',
    bg: 'rgba(167, 139, 250, 0.16)',
    border: '#6d28d9',
    order: 5,
  },
  Melee: {
    id: 'Melee',
    label: 'Melee',
    icon: '⚔️',
    color: '#f87171',
    bg: 'rgba(248, 113, 113, 0.15)',
    border: '#b91c1c',
    order: 6,
  },
  Artillery: {
    id: 'Artillery',
    label: 'Artillery',
    icon: '💥',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.16)',
    border: '#b45309',
    order: 7,
  },
  TechAI: {
    id: 'TechAI',
    label: 'Tech & AI',
    icon: '🤖',
    color: '#22d3ee',
    bg: 'rgba(34, 211, 238, 0.15)',
    border: '#0891b2',
    order: 8,
  },
  Meme: {
    id: 'Meme',
    label: 'Meme',
    icon: '😂',
    color: '#f472b6',
    bg: 'rgba(244, 114, 182, 0.16)',
    border: '#be185d',
    order: 9,
  },
  Objects: {
    id: 'Objects',
    label: 'Objects',
    icon: '🎲',
    color: '#e2e8f0',
    bg: 'rgba(226, 232, 240, 0.13)',
    border: '#64748b',
    order: 10,
  },
  Kinetic: {
    id: 'Kinetic',
    label: 'Kinetic',
    icon: '⚡',
    color: '#facc15',
    bg: 'rgba(250, 204, 21, 0.15)',
    border: '#a16207',
    order: 11,
  },
});

export const BALL_TYPE_LIST = Object.freeze(
  Object.values(BALL_TYPE_META).sort((a, b) => a.order - b.order)
);

const TYPE_GROUPS = {
  Countryball: [
    'israel', 'palestine', 'turkey', 'usa', 'china', 'russia',
    'chile', 'germany', 'kazakhstan', 'singapore', 'egypt', 'nepal',
    'poland', 'uk', 'france', 'japan', 'brazil', 'canada',
    'italy', 'switzerland', 'mongolia', 'southkorea', 'india', 'mexico', 'greece',
  ],
  Evil: [
    'shackles', 'vampire', 'blackspider', 'thief', 'virus', 'necromancer',
    'mimicchest', 'leech', 'ghost', 'impostor', 'berserker', 'hydra',
  ],
  Nature: [
    'spider', 'hive', 'poisonspike', 'cell', 'snake', 'acid',
    'slime', 'cactus', 'poisongas', 'thorn', 'apple', 'banana',
  ],
  Elemental: [
    'icecone', 'electric', 'electroking', 'tornado', 'magma', 'frost',
    'quake', 'tsunami', 'cloud', 'sandstorm', 'phoenix', 'crystal', 'pord',
  ],
  Cosmic: [
    'orbital', 'gravity', 'repulsor', 'portal', 'chronos', 'solar',
    'eclipse', 'meteor', 'ufo', 'omega', 'jupiter2011',
  ],
  Melee: [
    'blade', 'axe', 'spear', 'harpoon', 'hook', 'shield', 'boomerang',
    'chainsaw', 'hammer', 'anchor', 'shuriken', 'ninja', 'knight', 'bigspike', 'reforge',
  ],
  Artillery: [
    'cannon', 'machinegun', 'bomb', 'bow', 'sniper', 'shotgun',
    'rocket', 'turret', 'hydrogenbomb',
  ],
  TechAI: [
    'claude', 'chatgpt', 'gemini', 'humanintelligence', 'hacker', 'lagswitch',
    'laser', 'beam', 'ray', 'plasma', 'conductor', 'drill', 'vortex', 'nokia',
  ],
  Meme: [
    'coughingbaby', 'hydrogenbaby', 'coughingbomb', 'hypergamy', 'discordmod', 'sigma',
    'skibidi', 'rizz', 'aura', 'brainrot', 'dondurma', 'kebab', 'robux', 'pinata',
  ],
  Objects: [
    'dice', 'chess', 'glass', 'mirror', 'ricochet', 'drum', 'pacman',
    'candybox', 'gambler', 'banker', 'medic', 'potion', 'alchemist',
  ],
  Kinetic: [
    'verity', 'fibonacci', 'duplicator', 'doubler', 'pleccative', 'zone',
    'range', 'charge', 'burst', 'mach', 'titan', 'micro',
  ],
};

export const BALL_TYPE_BY_ID = Object.freeze(
  Object.fromEntries(
    Object.entries(TYPE_GROUPS).flatMap(([type, ids]) => ids.map((id) => [id, type]))
  )
);

export function getBallTypeMeta(typeId) {
  return BALL_TYPE_META[typeId] || BALL_TYPE_META.Kinetic;
}

export function applyBallTypes(defs) {
  for (const def of defs) {
    def.type = BALL_TYPE_BY_ID[def.id] || 'Kinetic';
  }
}
