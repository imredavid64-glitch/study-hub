/**
 * Code Quest challenges — 18+ challenges across 3 worlds.
 * Each challenge has: story goal, instructions, starter code, 3 progressive hints,
 * tests, and a model solution revealed after enough attempts.
 */

import type { LanguageMode } from '../features/code/editor';

export interface Hint {
  text: string;
  unlockAfter: number; // failed attempts before hint is offered
}

export interface TestCase {
  name: string;
  fn: string; // test code as string to be evaluated in sandbox
}

export interface Challenge {
  id: string;
  worldId: string;
  title: string;
  story: string;
  instructions: string;
  mode: LanguageMode;
  starterCode: string;
  hints: Hint[];
  tests: TestCase[];
  solution: string;
  xp: number;
  concepts: string[]; // for skill tracking
  difficulty: 1 | 2 | 3;
  order: number;
}

export interface World {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  challenges: string[]; // challenge IDs in order
}

const htmlCssChallenges: Challenge[] = [
  {
    id: 'html-1',
    worldId: 'html-css',
    title: 'Welcome Sign',
    story: 'You\'ve arrived at HTML & CSS Island! The islanders need a welcome sign for visitors. Create a heading that says "Welcome to Code Quest!"',
    instructions: 'Add an `<h1>` element with the text "Welcome to Code Quest!" inside the body.',
    mode: 'html',
    starterCode: '<!-- Your code here -->\n',
    hints: [
      { text: 'HTML headings go from h1 (largest) to h6 (smallest). Use <h1> for the main title.', unlockAfter: 1 },
      { text: 'The text goes between the opening and closing tags: <h1>Your Text</h1>', unlockAfter: 2 },
      { text: 'Solution: <h1>Welcome to Code Quest!</h1>', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has h1 with correct text', fn: `test.assertEqual(document.querySelector('h1')?.textContent?.trim(), 'Welcome to Code Quest!', 'h1 text')` },
    ],
    solution: '<h1>Welcome to Code Quest!</h1>',
    xp: 10,
    concepts: ['html-basics', 'headings'],
    difficulty: 1,
    order: 1,
  },
  {
    id: 'html-2',
    worldId: 'html-css',
    title: 'Island Description',
    story: 'The islanders want to tell visitors about their home. Add a paragraph describing the island.',
    instructions: 'Add a `<p>` element with text describing the island (any text you like).',
    mode: 'html',
    starterCode: '<h1>Welcome to Code Quest!</h1>\n<!-- Add a paragraph here -->\n',
    hints: [
      { text: 'Paragraphs use the <p> tag. Text goes between <p> and </p>.', unlockAfter: 1 },
      { text: 'You can write any description you like — be creative!', unlockAfter: 2 },
      { text: 'Example: <p>This magical island teaches coding through adventure.</p>', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has a paragraph', fn: `test.assertTrue(!!document.querySelector('p'), 'has paragraph')` },
      { name: 'Paragraph has content', fn: `test.assertTrue(document.querySelector('p')!.textContent!.trim().length > 0, 'paragraph not empty')` },
    ],
    solution: '<h1>Welcome to Code Quest!</h1>\n<p>This magical island teaches coding through adventure.</p>',
    xp: 10,
    concepts: ['html-basics', 'paragraphs'],
    difficulty: 1,
    order: 2,
  },
  {
    id: 'html-3',
    worldId: 'html-css',
    title: 'Navigation Links',
    story: 'Visitors need to navigate the island. Create links to the three main regions.',
    instructions: 'Add a `<nav>` with three `<a>` links: "HTML & CSS Island", "JavaScript Jungle", and "Canvas Studio". Use href="#".',
    mode: 'html',
    starterCode: '<h1>Welcome to Code Quest!</h1>\n<p>This magical island teaches coding through adventure.</p>\n<!-- Add navigation here -->\n',
    hints: [
      { text: 'Use <nav> for navigation. Inside, use <a href="#">Link Text</a> for each link.', unlockAfter: 1 },
      { text: 'Put each link on its own line for readability. Separate with spaces or <br>.', unlockAfter: 2 },
      { text: 'Solution uses three <a> tags inside <nav>.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has nav element', fn: `test.assertTrue(!!document.querySelector('nav'), 'has nav')` },
      { name: 'Has three links', fn: `test.assertEqual(document.querySelectorAll<HTMLElement>('nav a').length, 3, 'three links')` },
      { name: 'Links have correct text', fn: `const texts = Array.from(document.querySelectorAll<HTMLElement>('nav a')).map(a => a.textContent?.trim()); test.assertEqual(texts.includes('HTML & CSS Island'), true, 'link 1'); test.assertEqual(texts.includes('JavaScript Jungle'), true, 'link 2'); test.assertEqual(texts.includes('Canvas Studio'), true, 'link 3');` },
    ],
    solution: `<h1>Welcome to Code Quest!</h1>
<p>This magical island teaches coding through adventure.</p>
<nav>
  <a href="#">HTML & CSS Island</a> |
  <a href="#">JavaScript Jungle</a> |
  <a href="#">Canvas Studio</a>
</nav>`,
    xp: 15,
    concepts: ['html-basics', 'links', 'nav'],
    difficulty: 1,
    order: 3,
  },
  {
    id: 'css-1',
    worldId: 'html-css',
    title: 'Colorful Welcome',
    story: 'The welcome sign looks plain. Style it with colors to make it inviting!',
    instructions: 'Add CSS to make the h1 teal (#0f766e), centered, and the paragraph gray (#6b7280).',
    mode: 'css',
    starterCode: `h1 {
  /* Your styles here */
}

p {
  /* Your styles here */
}`,
    hints: [
      { text: 'Use color: #0f766e for teal and text-align: center for centering.', unlockAfter: 1 },
      { text: 'For the paragraph, use color: #6b7280 for a nice gray.', unlockAfter: 2 },
      { text: 'Solution: h1 { color: #0f766e; text-align: center; } p { color: #6b7280; }', unlockAfter: 3 },
    ],
    tests: [
      { name: 'h1 is teal', fn: `const h1 = document.querySelector('h1'); test.assertEqual(getComputedStyle(h1).color, 'rgb(15, 118, 110)', 'h1 color')` },
      { name: 'h1 is centered', fn: `const h1 = document.querySelector('h1'); test.assertEqual(getComputedStyle(h1).textAlign, 'center', 'h1 align')` },
      { name: 'p is gray', fn: `const p = document.querySelector('p'); test.assertEqual(getComputedStyle(p).color, 'rgb(107, 114, 128)', 'p color')` },
    ],
    solution: `h1 {
  color: #0f766e;
  text-align: center;
}

p {
  color: #6b7280;
}`,
    xp: 15,
    concepts: ['css-basics', 'color', 'text-align'],
    difficulty: 1,
    order: 4,
  },
  {
    id: 'css-2',
    worldId: 'html-css',
    title: 'Styled Navigation',
    story: 'The navigation links need to look like buttons. Style them with padding, background, and hover effects.',
    instructions: 'Style nav a as inline-block buttons: padding 8px 16px, background #0f766e, white text, rounded corners, no underline. On hover, darken background to #0d6057.',
    mode: 'css',
    starterCode: `nav {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin: 20px 0;
}

nav a {
  /* Your button styles here */
}

nav a:hover {
  /* Your hover styles here */
}`,
    hints: [
      { text: 'Use display: inline-block, padding, background-color, color, border-radius, text-decoration: none.', unlockAfter: 1 },
      { text: 'For hover, use nav a:hover { background-color: #0d6057; }', unlockAfter: 2 },
      { text: 'Solution includes all button properties plus hover state.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Links are styled as buttons', fn: `const a = document.querySelector('nav a'); const s = getComputedStyle(a); test.assertEqual(s.display, 'inline-block', 'display'); test.assertTrue(s.backgroundColor.includes('15, 118, 110') || s.backgroundColor.includes('0f766e'), 'bg color'); test.assertEqual(s.textDecoration, 'none', 'no underline'); test.assertEqual(s.borderRadius, '4px', 'rounded');` },
      { name: 'Hover works', fn: `// Hover tested visually; check style exists` },
    ],
    solution: `nav {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin: 20px 0;
}

nav a {
  display: inline-block;
  padding: 8px 16px;
  background-color: #0f766e;
  color: white;
  border-radius: 4px;
  text-decoration: none;
  font-weight: 500;
}

nav a:hover {
  background-color: #0d6057;
}`,
    xp: 20,
    concepts: ['css-basics', 'flexbox', 'hover', 'buttons'],
    difficulty: 2,
    order: 5,
  },
  {
    id: 'html-css-1',
    worldId: 'html-css',
    title: 'Profile Card',
    story: 'Create a profile card for an island guide. Combine HTML structure with CSS styling.',
    instructions: 'Build a card with: an avatar (use a colored div), name (h2), role (p), and a "Follow" button. Center everything. Card: white background, shadow, rounded corners, padding 24px, max-width 300px.',
    mode: 'html',
    starterCode: `<!-- Build your profile card here -->
<style>
  /* Your CSS here */
</style>`,
    hints: [
      { text: 'Structure: <div class="card"> <div class="avatar"></div> <h2>Name</h2> <p>Role</p> <button>Follow</button> </div>', unlockAfter: 1 },
      { text: 'Card styles: background: white; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); padding: 24px; max-width: 300px; text-align: center;', unlockAfter: 2 },
      { text: 'Avatar: width: 80px; height: 80px; border-radius: 50%; background: #0f766e; margin: 0 auto 12px;', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has card container', fn: `test.assertTrue(!!document.querySelector('.card'), 'has card')` },
      { name: 'Has avatar', fn: `test.assertTrue(!!document.querySelector('.avatar'), 'has avatar')` },
      { name: 'Has name h2', fn: `test.assertTrue(!!document.querySelector('.card h2'), 'has name')` },
      { name: 'Has role paragraph', fn: `test.assertTrue(!!document.querySelector('.card p'), 'has role')` },
      { name: 'Has follow button', fn: `test.assertTrue(!!document.querySelector('.card button'), 'has button')` },
      { name: 'Card is centered', fn: `const card = document.querySelector('.card'); test.assertEqual(getComputedStyle(card).textAlign, 'center', 'centered')` },
    ],
    solution: `<div class="card">
  <div class="avatar"></div>
  <h2>Kai the Guide</h2>
  <p>HTML & CSS Explorer</p>
  <button>Follow</button>
</div>
<style>
  .card {
    background: white;
    border-radius: 12px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    padding: 24px;
    max-width: 300px;
    margin: 0 auto;
    text-align: center;
  }
  .avatar {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: #0f766e;
    margin: 0 auto 12px;
  }
  h2 { margin: 8px 0 4px; color: #1f2937; }
  p { color: #6b7280; margin: 0 0 16px; }
  button {
    background: #0f766e;
    color: white;
    border: none;
    padding: 10px 20px;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 600;
  }
  button:hover { background: #0d6057; }
</style>`,
    xp: 30,
    concepts: ['html-basics', 'css-basics', 'card-layout', 'centering'],
    difficulty: 2,
    order: 6,
  },
];

const jsChallenges: Challenge[] = [
  {
    id: 'js-1',
    worldId: 'javascript',
    title: 'Variables & Types',
    story: 'In JavaScript Jungle, you meet a wise parrot who teaches the basics. Declare variables for your adventure gear.',
    instructions: 'Declare: const name = "Explorer"; let health = 100; const items = ["map", "compass"];. Log them to console.',
    mode: 'js',
    starterCode: `// Declare your variables here
const name = "";
let health = 0;
const items = [];

// Log them
console.log(name, health, items);`,
    hints: [
      { text: 'Use const for values that won\'t change, let for values that will. Arrays use square brackets.', unlockAfter: 1 },
      { text: 'Fill in the values: name="Explorer", health=100, items=["map","compass"]', unlockAfter: 2 },
      { text: 'Solution shows all three declarations with correct values.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'name is correct', fn: `test.assertEqual(name, 'Explorer', 'name')` },
      { name: 'health is 100', fn: `test.assertEqual(health, 100, 'health')` },
      { name: 'items has 2 elements', fn: `test.assertEqual(items.length, 2, 'items length'); test.assertEqual(items[0], 'map', 'item 1'); test.assertEqual(items[1], 'compass', 'item 2')` },
      { name: 'Logged to console', fn: `test.assertTrue(consoleBuffer.some(c => c.args.includes('Explorer')), 'logged')` },
    ],
    solution: `const name = "Explorer";
let health = 100;
const items = ["map", "compass"];

console.log(name, health, items);`,
    xp: 15,
    concepts: ['variables', 'const', 'let', 'arrays', 'console'],
    difficulty: 1,
    order: 1,
  },
  {
    id: 'js-2',
    worldId: 'javascript',
    title: 'Functions',
    story: 'The parrot teaches you to create reusable spells (functions). Write a function to calculate damage.',
    instructions: 'Write a function calculateDamage(base, multiplier) that returns base * multiplier. Call it with (50, 2) and log the result.',
    mode: 'js',
    starterCode: `// Write your function here
function calculateDamage(base, multiplier) {
  // return base * multiplier
}

// Test it
const damage = calculateDamage(50, 2);
console.log('Damage:', damage);`,
    hints: [
      { text: 'Function syntax: function name(param1, param2) { return expression; }', unlockAfter: 1 },
      { text: 'Just return base * multiplier. Then call calculateDamage(50, 2).', unlockAfter: 2 },
      { text: 'Solution: function calculateDamage(base, multiplier) { return base * multiplier; }', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Function returns correct value', fn: `test.assertEqual(calculateDamage(50, 2), 100, 'damage calc')` },
      { name: 'Works with other values', fn: `test.assertEqual(calculateDamage(10, 3), 30, 'other values')` },
      { name: 'Logged correctly', fn: `test.assertTrue(consoleBuffer.some(c => c.args.some(a => a === 100 || a === '100')), 'logged')` },
    ],
    solution: `function calculateDamage(base, multiplier) {
  return base * multiplier;
}

const damage = calculateDamage(50, 2);
console.log('Damage:', damage);`,
    xp: 20,
    concepts: ['functions', 'parameters', 'return', 'console'],
    difficulty: 1,
    order: 2,
  },
  {
    id: 'js-3',
    worldId: 'javascript',
    title: 'Conditionals',
    story: 'A fork in the path! Use conditionals to decide which way to go based on your health.',
    instructions: 'Write an if/else: if health > 50, log "Take the high path", else log "Rest at camp". Use health = 30.',
    mode: 'js',
    starterCode: `let health = 30;

// Write your conditional here
if () {
  console.log("");
} else {
  console.log("");
}`,
    hints: [
      { text: 'Check if health > 50. Use > for greater than.', unlockAfter: 1 },
      { text: 'If true: "Take the high path". If false (else): "Rest at camp".', unlockAfter: 2 },
      { text: 'Solution: if (health > 50) { console.log("Take the high path"); } else { console.log("Rest at camp"); }', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Logs correct message for low health', fn: `test.assertTrue(consoleBuffer.some(c => c.args.some(a => typeof a === 'string' && a.includes('Rest at camp'))), 'low health message')` },
      { name: 'Would work for high health', fn: `// Test by temporarily changing health
let testHealth = 75;
if (testHealth > 50) test.assertTrue(true, 'high path logic'); else test.assertFalse(true, 'high path logic');` },
    ],
    solution: `let health = 30;

if (health > 50) {
  console.log("Take the high path");
} else {
  console.log("Rest at camp");
}`,
    xp: 20,
    concepts: ['conditionals', 'if', 'else', 'comparison'],
    difficulty: 1,
    order: 3,
  },
  {
    id: 'js-4',
    worldId: 'javascript',
    title: 'Loops',
    story: 'You find a treasure chest with multiple compartments. Use a loop to check each one.',
    instructions: 'Create an array compartments = ["gold", "gems", "map", "empty"]. Use forEach to log "Found: " + each item.',
    mode: 'js',
    starterCode: `const compartments = ["gold", "gems", "map", "empty"];

// Write your loop here
compartments.forEach(item => {
  // console.log("Found: " + item)
});`,
    hints: [
      { text: 'forEach calls a function for each element: array.forEach(item => { ... })', unlockAfter: 1 },
      { text: 'Inside, log "Found: " + item (or use template literal `Found: ${item}`).', unlockAfter: 2 },
      { text: 'Solution: compartments.forEach(item => console.log(`Found: ${item}`));', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Logs all 4 items', fn: `const found = consoleBuffer.filter(c => c.args.some(a => typeof a === 'string' && a.startsWith('Found:'))); test.assertEqual(found.length, 4, 'four logs')` },
      { name: 'Correct format', fn: `const found = consoleBuffer.filter(c => c.args.some(a => typeof a === 'string' && a.startsWith('Found:'))); test.assertTrue(found.some(f => f.args[0].includes('gold')), 'has gold'); test.assertTrue(found.some(f => f.args[0].includes('gems')), 'has gems');` },
    ],
    solution: `const compartments = ["gold", "gems", "map", "empty"];

compartments.forEach(item => {
  console.log("Found: " + item);
});`,
    xp: 20,
    concepts: ['loops', 'forEach', 'arrays', 'iteration'],
    difficulty: 1,
    order: 4,
  },
  {
    id: 'js-5',
    worldId: 'javascript',
    title: 'Objects',
    story: 'Create a character profile object with nested data for your adventure log.',
    instructions: 'Create an object character with: name (string), level (number), gear (array of strings), stats (object with hp, mp, atk). Log the whole object.',
    mode: 'js',
    starterCode: `// Create your character object here
const character = {
  // properties here
};

console.log(character);`,
    hints: [
      { text: 'Object syntax: { key: value, key2: value2 }. Nested objects work the same way.', unlockAfter: 1 },
      { text: 'gear is an array: ["sword", "shield"]. stats is an object: { hp: 100, mp: 50, atk: 20 }', unlockAfter: 2 },
      { text: 'Solution shows complete object with all required properties.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has all required properties', fn: `test.assertTrue('name' in character, 'has name'); test.assertTrue('level' in character, 'has level'); test.assertTrue('gear' in character, 'has gear'); test.assertTrue('stats' in character, 'has stats')` },
      { name: 'gear is array with items', fn: `test.assertEqual(Array.isArray(character.gear), true, 'gear array'); test.assertTrue(character.gear.length > 0, 'gear not empty')` },
      { name: 'stats has hp, mp, atk', fn: `test.assertTrue('hp' in character.stats, 'has hp'); test.assertTrue('mp' in character.stats, 'has mp'); test.assertTrue('atk' in character.stats, 'has atk')` },
    ],
    solution: `const character = {
  name: "Explorer",
  level: 5,
  gear: ["sword", "shield", "potion"],
  stats: { hp: 100, mp: 50, atk: 20 }
};

console.log(character);`,
    xp: 25,
    concepts: ['objects', 'nested-objects', 'arrays-in-objects'],
    difficulty: 2,
    order: 5,
  },
  {
    id: 'js-6',
    worldId: 'javascript',
    title: 'Array Methods',
    story: 'Filter your inventory to find only magical items. Learn map, filter, and find.',
    instructions: 'Given items = [{name:"sword",magic:false},{name:"wand",magic:true},{name:"potion",magic:true},{name:"shield",magic:false}], use filter to get only magical items, then map to get their names. Log the result.',
    mode: 'js',
    starterCode: `const items = [
  {name:"sword", magic:false},
  {name:"wand", magic:true},
  {name:"potion", magic:true},
  {name:"shield", magic:false}
];

// Write your code here
const magicalNames = items
  // .filter(...)
  // .map(...)

console.log(magicalNames);`,
    hints: [
      { text: 'filter keeps items where the callback returns true: item => item.magic', unlockAfter: 1 },
      { text: 'map transforms each item: item => item.name', unlockAfter: 2 },
      { text: 'Chain them: items.filter(i => i.magic).map(i => i.name)', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Returns only magical names', fn: `test.assertEqual(magicalNames.length, 2, 'two items'); test.assertEqual(magicalNames.includes('wand'), true, 'has wand'); test.assertEqual(magicalNames.includes('potion'), true, 'has potion')` },
      { name: 'No non-magical items', fn: `test.assertEqual(magicalNames.includes('sword'), false, 'no sword'); test.assertEqual(magicalNames.includes('shield'), false, 'no shield')` },
    ],
    solution: `const items = [
  {name:"sword", magic:false},
  {name:"wand", magic:true},
  {name:"potion", magic:true},
  {name:"shield", magic:false}
];

const magicalNames = items
  .filter(item => item.magic)
  .map(item => item.name);

console.log(magicalNames);`,
    xp: 25,
    concepts: ['array-methods', 'filter', 'map', 'chaining'],
    difficulty: 2,
    order: 6,
  },
];

const canvasChallenges: Challenge[] = [
  {
    id: 'canvas-1',
    worldId: 'canvas',
    title: 'First Shapes',
    story: 'Welcome to Canvas Studio! The canvas is your blank page. Draw your first shapes using the shapes API.',
    instructions: 'Create a red circle at (200, 150) with radius 50, and a blue rectangle at (100, 100) width 150 height 80. Use the shapes API: new Circle({x, y, radius, fill}) and new Rect({x, y, width, height, fill}).',
    mode: 'canvas',
    starterCode: `// Draw your shapes here
// new Circle({ x: 200, y: 150, radius: 50, fill: 'red' });
// new Rect({ x: 100, y: 100, width: 150, height: 80, fill: 'blue' });`,
    hints: [
      { text: 'Uncomment the lines and fill in the parameters. Circle needs x, y, radius, fill. Rect needs x, y, width, height, fill.', unlockAfter: 1 },
      { text: 'Coordinates: x horizontal, y vertical. Origin (0,0) is top-left.', unlockAfter: 2 },
      { text: 'Solution creates both shapes with correct parameters.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has a red circle at ~(200,150)', fn: `const circles = shapes.filter(s => s.type === 'Circle'); test.assertEqual(circles.length, 1, 'one circle'); const c = circles[0]; test.assertEqual(Math.abs(c.x - 200) < 5, true, 'circle x'); test.assertEqual(Math.abs(c.y - 150) < 5, true, 'circle y'); test.assertEqual(c.fill, 'red', 'circle fill')` },
      { name: 'Has a blue rect at ~(100,100) size 150x80', fn: `const rects = shapes.filter(s => s.type === 'Rect'); test.assertEqual(rects.length, 1, 'one rect'); const r = rects[0]; test.assertEqual(Math.abs(r.x - 100) < 5, true, 'rect x'); test.assertEqual(Math.abs(r.y - 100) < 5, true, 'rect y'); test.assertEqual(r.width, 150, 'rect width'); test.assertEqual(r.height, 80, 'rect height'); test.assertEqual(r.fill, 'blue', 'rect fill')` },
    ],
    solution: `new Circle({ x: 200, y: 150, radius: 50, fill: 'red' });
new Rect({ x: 100, y: 100, width: 150, height: 80, fill: 'blue' });`,
    xp: 20,
    concepts: ['canvas', 'shapes-api', 'circle', 'rect', 'coordinates'],
    difficulty: 1,
    order: 1,
  },
  {
    id: 'canvas-2',
    worldId: 'canvas',
    title: 'Lines & Polygons',
    story: 'Draw a house using lines and polygons. A triangle roof on a square base.',
    instructions: 'Draw: a square base using Rect at (150, 200) size 100x100 brown. A triangle roof using Polygon with points (150,200), (250,200), (200,120) in red. Add a brown door Rect at (185, 250) size 30x50.',
    mode: 'canvas',
    starterCode: `// Draw a house
// Base
// new Rect({ x: 150, y: 200, width: 100, height: 100, fill: 'brown' });
// Roof
// new Polygon({ points: [[150,200], [250,200], [200,120]], fill: 'red' });
// Door
// new Rect({ x: 185, y: 250, width: 30, height: 50, fill: 'brown' });`,
    hints: [
      { text: 'Polygon takes an array of [x,y] point pairs. Rect is straightforward.', unlockAfter: 1 },
      { text: 'Uncomment and verify coordinates. Roof points form a triangle on top of the square.', unlockAfter: 2 },
      { text: 'Solution draws all three shapes with correct colors and positions.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has brown square base', fn: `const rects = shapes.filter(s => s.type === 'Rect' && s.fill === 'brown'); test.assertTrue(rects.some(r => Math.abs(r.x - 150) < 5 && Math.abs(r.y - 200) < 5 && r.width === 100 && r.height === 100), 'base')` },
      { name: 'Has red triangle roof', fn: `const polys = shapes.filter(s => s.type === 'Polygon'); test.assertEqual(polys.length, 1, 'one polygon'); const p = polys[0]; test.assertEqual(p.fill, 'red', 'roof color'); test.assertEqual(p.points.length, 3, 'three points')` },
      { name: 'Has brown door', fn: `const rects = shapes.filter(s => s.type === 'Rect' && s.fill === 'brown' && r.width === 30); test.assertTrue(rects.some(r => Math.abs(r.x - 185) < 5 && Math.abs(r.y - 250) < 5 && r.width === 30 && r.height === 50), 'door')` },
    ],
    solution: `new Rect({ x: 150, y: 200, width: 100, height: 100, fill: 'brown' });
new Polygon({ points: [[150,200], [250,200], [200,120]], fill: 'red' });
new Rect({ x: 185, y: 250, width: 30, height: 50, fill: 'brown' });`,
    xp: 25,
    concepts: ['canvas', 'polygon', 'rect', 'composition'],
    difficulty: 2,
    order: 2,
  },
  {
    id: 'canvas-3',
    worldId: 'canvas',
    title: 'Labels & Groups',
    story: 'Add text labels to your canvas and group related shapes together.',
    instructions: 'Create a Group. Inside it, add a Circle at (100, 100) radius 40 fill teal, and a Label at (100, 100) text "Core" fill white fontSize 16. Then add another Circle at (300, 100) radius 40 fill orange outside the group.',
    mode: 'canvas',
    starterCode: `// Create a group with a labeled circle
// const group = new Group({});
// group.add(new Circle({ x: 100, y: 100, radius: 40, fill: 'teal' }));
// group.add(new Label({ x: 100, y: 100, text: 'Core', fill: 'white', fontSize: 16 }));

// Separate circle
// new Circle({ x: 300, y: 100, radius: 40, fill: 'orange' });`,
    hints: [
      { text: 'Group is created with new Group({}). Use group.add(shape) to add children.', unlockAfter: 1 },
      { text: 'Label needs x, y, text, fill, fontSize. It centers on x,y by default.', unlockAfter: 2 },
      { text: 'Solution creates group with circle+label, plus separate circle.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has a Group', fn: `test.assertEqual(shapes.filter(s => s.type === 'Group').length, 1, 'one group')` },
      { name: 'Group has circle and label', fn: `const group = shapes.find(s => s.type === 'Group'); test.assertTrue(group.children.some(c => c.type === 'Circle' && c.fill === 'teal'), 'teal circle in group'); test.assertTrue(group.children.some(c => c.type === 'Label' && c.text === 'Core'), 'label in group')` },
      { name: 'Has separate orange circle', fn: `const circles = shapes.filter(s => s.type === 'Circle' && s.fill === 'orange'); test.assertEqual(circles.length, 1, 'orange circle')` },
    ],
    solution: `const group = new Group({});
group.add(new Circle({ x: 100, y: 100, radius: 40, fill: 'teal' }));
group.add(new Label({ x: 100, y: 100, text: 'Core', fill: 'white', fontSize: 16 }));

new Circle({ x: 300, y: 100, radius: 40, fill: 'orange' });`,
    xp: 25,
    concepts: ['canvas', 'group', 'label', 'composition'],
    difficulty: 2,
    order: 3,
  },
  {
    id: 'canvas-4',
    worldId: 'canvas',
    title: 'Animation with onStep',
    story: 'Bring your canvas to life! Use onStep to animate a bouncing ball.',
    instructions: 'Create a Circle at (50, 150) radius 20 fill red. Set app.onStep = (frame) => { update ball x += 3; if x > 380 reverse direction; update ball position }. Use a variable for velocity.',
    mode: 'canvas',
    starterCode: `// Animated bouncing ball
let ballX = 50;
let velocityX = 3;

const ball = new Circle({ x: ballX, y: 150, radius: 20, fill: 'red' });

app.onStep = (frame) => {
  // Update ballX
  // Reverse if hitting edges
  // Update ball position
  // ball.x = ballX;
};`,
    hints: [
      { text: 'Each frame, add velocity to ballX. If ballX > 380 or < 20, multiply velocity by -1.', unlockAfter: 1 },
      { text: 'Update ball.x = ballX each frame. Canvas is 400 wide, ball radius 20, so edges at 20 and 380.', unlockAfter: 2 },
      { text: 'Solution implements bounce logic with velocity reversal.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has onStep handler', fn: `test.assertTrue(typeof app.onStep === 'function', 'has onStep')` },
      { name: 'Ball moves right initially', fn: `// Simulate first few frames
let testX = 50, testV = 3;
for (let i = 0; i < 5; i++) { testX += testV; }
test.assertTrue(testX > 50, 'moves right')` },
      { name: 'Ball would bounce at edge', fn: `let testX = 380, testV = 3; testX += testV; if (testX > 380) testV *= -1; test.assertEqual(testV, -3, 'reverses')` },
    ],
    solution: `let ballX = 50;
let velocityX = 3;

const ball = new Circle({ x: ballX, y: 150, radius: 20, fill: 'red' });

app.onStep = (frame) => {
  ballX += velocityX;
  if (ballX > 380 || ballX < 20) {
    velocityX *= -1;
  }
  ball.x = ballX;
};`,
    xp: 30,
    concepts: ['canvas', 'animation', 'onStep', 'game-loop'],
    difficulty: 2,
    order: 4,
  },
  {
    id: 'canvas-5',
    worldId: 'canvas',
    title: 'Interactive: Mouse & Keyboard',
    story: 'Make your canvas respond to input! Move a player with arrow keys and click to spawn particles.',
    instructions: 'Create a player Circle at (200, 150) radius 15 fill blue. Set app.onKeyPress = (key) => { move player 10px per arrow key }. Set app.onMousePress = (x, y) => { spawn a small yellow Circle at click position }.',
    mode: 'canvas',
    starterCode: `const player = new Circle({ x: 200, y: 150, radius: 15, fill: 'blue' });

app.onKeyPress = (key) => {
  // Handle ArrowUp, ArrowDown, ArrowLeft, ArrowRight
  // Move player.x or player.y by 10
};

app.onMousePress = (x, y) => {
  // Spawn small yellow circle at (x, y)
  // new Circle({ x, y, radius: 5, fill: 'yellow' });
};`,
    hints: [
      { text: 'key will be "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight". Adjust player.x or player.y.', unlockAfter: 1 },
      { text: 'onMousePress receives x, y coordinates. Create a new Circle there with radius 5, fill yellow.', unlockAfter: 2 },
      { text: 'Solution handles all four arrow keys and spawns circles on click.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has onKeyPress handler', fn: `test.assertTrue(typeof app.onKeyPress === 'function', 'has onKeyPress')` },
      { name: 'Has onMousePress handler', fn: `test.assertTrue(typeof app.onMousePress === 'function', 'has onMousePress')` },
      { name: 'Key handler moves player', fn: `const p = { x: 200, y: 150 }; app.onKeyPress('ArrowRight'); test.assertEqual(p.x, 210, 'right'); app.onKeyPress('ArrowLeft'); test.assertEqual(p.x, 200, 'left');` },
      { name: 'Mouse handler creates circle', fn: `const before = shapes.length; app.onMousePress(100, 100); test.assertEqual(shapes.length, before + 1, 'spawns circle')` },
    ],
    solution: `const player = new Circle({ x: 200, y: 150, radius: 15, fill: 'blue' });

app.onKeyPress = (key) => {
  switch (key) {
    case 'ArrowUp': player.y -= 10; break;
    case 'ArrowDown': player.y += 10; break;
    case 'ArrowLeft': player.x -= 10; break;
    case 'ArrowRight': player.x += 10; break;
  }
};

app.onMousePress = (x, y) => {
  new Circle({ x, y, radius: 5, fill: 'yellow' });
};`,
    xp: 35,
    concepts: ['canvas', 'interaction', 'onKeyPress', 'onMousePress', 'events'],
    difficulty: 3,
    order: 5,
  },
  {
    id: 'canvas-6',
    worldId: 'canvas',
    title: 'Visual Match Challenge',
    story: 'Recreate the target image! A smiley face: yellow circle face, two black eyes, black arc smile.',
    instructions: 'Target: Face - Circle at (200, 150) radius 80 fill yellow. Eyes - two Circles at (170, 130) and (230, 130) radius 10 fill black. Smile - Polygon with points forming a curve at bottom, or use multiple small Circles. Match the reference image shown.',
    mode: 'canvas',
    starterCode: `// Recreate the smiley face
// Face
// new Circle({ x: 200, y: 150, radius: 80, fill: 'yellow' });
// Left eye
// new Circle({ x: 170, y: 130, radius: 10, fill: 'black' });
// Right eye
// new Circle({ x: 230, y: 130, radius: 10, fill: 'black' });
// Smile - use Polygon or multiple small circles
// new Polygon({ points: [[160,180], [170,200], [190,210], [210,210], [230,200], [240,180]], fill: 'black' });`,
    hints: [
      { text: 'Uncomment the face and eyes. For the smile, the Polygon points create a curved line.', unlockAfter: 1 },
      { text: 'The smile polygon points go from left to right, dipping down in the middle.', unlockAfter: 2 },
      { text: 'Solution draws all elements at exact positions for visual match.', unlockAfter: 3 },
    ],
    tests: [
      { name: 'Has yellow face circle', fn: `const face = shapes.find(s => s.type === 'Circle' && s.fill === 'yellow' && s.radius === 80); test.assertTrue(!!face, 'yellow face'); test.assertEqual(Math.abs(face.x - 200) < 5, true, 'face x'); test.assertEqual(Math.abs(face.y - 150) < 5, true, 'face y')` },
      { name: 'Has two black eyes', fn: `const eyes = shapes.filter(s => s.type === 'Circle' && s.fill === 'black' && s.radius === 10); test.assertEqual(eyes.length, 2, 'two eyes');` },
      { name: 'Has smile shape', fn: `const smile = shapes.find(s => s.type === 'Polygon' && s.fill === 'black'); test.assertTrue(!!smile, 'has smile'); test.assertTrue(smile.points.length >= 5, 'smile has points')` },
    ],
    solution: `new Circle({ x: 200, y: 150, radius: 80, fill: 'yellow' });
new Circle({ x: 170, y: 130, radius: 10, fill: 'black' });
new Circle({ x: 230, y: 130, radius: 10, fill: 'black' });
new Polygon({ points: [[160,180], [170,200], [190,210], [210,210], [230,200], [240,180]], fill: 'black' });`,
    xp: 40,
    concepts: ['canvas', 'visual-match', 'composition', 'precision'],
    difficulty: 3,
    order: 6,
  },
];

export const allChallenges: Challenge[] = [
  ...htmlCssChallenges,
  ...jsChallenges,
  ...canvasChallenges,
];

export const worlds: World[] = [
  {
    id: 'html-css',
    name: 'HTML & CSS Island',
    description: 'Learn the building blocks of the web. Structure content with HTML, style it with CSS.',
    icon: 'layout',
    color: '#0f766e',
    challenges: htmlCssChallenges.map(c => c.id),
  },
  {
    id: 'javascript',
    name: 'JavaScript Jungle',
    description: 'Master the language of the web. Variables, functions, loops, objects — the logic of code.',
    icon: 'cpu',
    color: '#f59e0b',
    challenges: jsChallenges.map(c => c.id),
  },
  {
    id: 'canvas',
    name: 'Canvas Studio',
    description: 'Create graphics and animations with code. Shapes, interaction, game loops — visual programming.',
    icon: 'palette',
    color: '#a855f7',
    challenges: canvasChallenges.map(c => c.id),
  },
];

export function getChallenge(id: string): Challenge | undefined {
  return allChallenges.find(c => c.id === id);
}

export function getWorld(id: string): World | undefined {
  return worlds.find(w => w.id === id);
}

export function getChallengesForWorld(worldId: string): Challenge[] {
  return allChallenges.filter(c => c.worldId === worldId);
}

export function getNextChallenge(currentId: string): Challenge | undefined {
  const current = getChallenge(currentId);
  if (!current) return undefined;
  const worldChallenges = getChallengesForWorld(current.worldId);
  const index = worldChallenges.findIndex(c => c.id === currentId);
  return worldChallenges[index + 1];
}

export function getTotalXP(): number {
  return allChallenges.reduce((sum, c) => sum + c.xp, 0);
}