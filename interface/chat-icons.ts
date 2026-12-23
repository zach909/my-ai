/**
 * Chat icons (owner, Dec 23: "Do not copy but make chat icons"): a small picture for every chat in the chat list, and
 * the picker that changes it. Every drawing here was made for NeuroClaw; none is taken from an icon set.
 *
 * The style, which is what makes them one family: a soft body with a faint fill, drawn with one round silver line that
 * is broken in exactly one place, and in that break sits one bright dot. The line is a connection and the dot is the
 * neuron firing on it. No colour (the no-orange, no-blue palette).
 *
 * How a chat gets its icon: the one its owner picked; otherwise the drawing whose words fit the chat's title best
 * (plain word matching in the page, no model); otherwise the plain chat bubble. A locked chat always shows the vault
 * and an incognito chat the mask, so an icon never hints at what is inside either.
 *
 * To add one: a 24x24 drawing in CHAT_ICONS with its `dot` on one of its lines, or at a line's end (a mask cuts the break there).
 * Node built-ins and this repository's own modules only.
 */

export interface ChatIcon {
  id: string;
  /** Shown as the tooltip and read out by screen readers. */
  name: string;
  group: string;
  /** Lower-case words that suggest this icon for a title. A word of 4+ letters also matches longer forms ("cook" -> "cooking"). */
  words: string;
  /** Closed shapes: faintly filled and outlined. */
  body: string[];
  /** Details: lines only. */
  lines?: string[];
  /** Where the line breaks and the neuron sits. */
  dot: [number, number];
}

/** A circle as a path. */
const ring = (cx: number, cy: number, r: number): string => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
/** A rounded box as a path. */
const box = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const icon = (group: string, id: string, name: string, words: string, dot: [number, number], body: string[], lines: string[] = []): ChatIcon =>
  ({ id, name, group, words, body, lines, dot });

export const CHAT_ICONS: ChatIcon[] = [
  // ── Talk and think ──
  icon('Talk and think', 'chat', 'Chat', 'chat talk hello', [18.1, 6.5], ['M12 4.5c5 0 8.5 3 8.5 7s-3.5 7-8.5 7c-1.2 0-2.3-.2-3.3-.5L4.5 20l1-3.7c-1.3-1.2-2-2.9-2-4.8 0-4 3.5-7 8.5-7z'], ['M8.5 11.5h7']),
  icon('Talk and think', 'debate', 'Two sides', 'debate argue argument versus compare opinion discuss meeting', [13.5, 4.5], ['M5.5 4.5h8a2.5 2.5 0 0 1 2.5 2.5v3a2.5 2.5 0 0 1-2.5 2.5H8.5L5 15v-2.55A2.5 2.5 0 0 1 3 10V7a2.5 2.5 0 0 1 2.5-2.5z'], ['M19 9.5a2.5 2.5 0 0 1 2 2.5v2.5a2.5 2.5 0 0 1-2 2.45V20l-3.5-3H12']),
  icon('Talk and think', 'question', 'Question', 'why how what question explain meaning wonder', [12, 19], [], ['M7.5 9a4.5 4.5 0 1 1 7.2 3.6C13 13.9 12 14.5 12 16']),
  icon('Talk and think', 'neuron', 'Neuron', 'ai neuron network model brain training intelligence kimi', [20.5, 12], [ring(12, 12, 4)], ['M9.2 9.2L5 5M14.8 14.8L19 19M9.2 14.8L5.5 18.5M16 12h5M12 8V3', 'M5.5 18.5H3M5.5 18.5V21M19 19h2']),
  icon('Talk and think', 'maze', 'Maze', 'problem stuck puzzle solve riddle logic maze', [20, 8], [box(4, 4, 16, 16, 3)], ['M8 20v-8h4M8 8h8v8M12 16v4']),
  icon('Talk and think', 'spiral', 'Spiral', 'idea ideas think thought brainstorm random stuff', [12, 12], [], ['M14.2 9.6A3.6 3.6 0 1 0 15.6 12.4M15.6 12.4C15.6 7 6 6.5 5.2 12.5c-.6 5 4.3 7.8 8.3 7 4.5-.9 6.7-4.5 6.3-8.5C19.3 6.5 15.5 3.5 11 3.8']),
  icon('Talk and think', 'sprout', 'Sprout', 'grow learn learning start begin beginner habit improve garden seed', [12, 12.5], ['M12 12.5C12 8.5 9 6 4.5 6c0 4 2.5 6.5 7.5 6.5z', 'M12 10c0-3.5 2.8-6 7.5-6 0 4-2.8 6-7.5 6z'], ['M12 12.5V20M7 20h10']),
  icon('Talk and think', 'dream', 'Dream', 'dream sleep night tired insomnia nap', [16.2, 6.3], ['M7.5 15.5a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17.5 7.8a3.9 3.9 0 0 1-.5 7.7z'], ['M8.2 18.5h.01M5.5 21h.01', 'M10.5 9.5h3.5l-3.5 3.5H14']),
  icon('Talk and think', 'mirror', 'Mirror', 'me self feeling feelings myself life personal mood reflect', [16.2, 5.2], [ring(12, 9.5, 6)], ['M12 15.5V21M9 21h6M9.5 9.5l2.5-2.5']),

  // ── Make ──
  icon('Make', 'chip', 'Chip', 'code coding program programming computer software linux python script app bug hardware cpu gpu pc', [18, 8.5], [box(6, 6, 12, 12, 2.5)], ['M10 3v3M14 3v3M10 18v3M14 18v3M3 10h3M3 14h3M18 12h3M18 15.5h3', 'M10 10h4v4h-4z']),
  icon('Make', 'robot', 'Little robot', 'robot bot agent agents automate automation assistant', [12, 4.5], [box(4.5, 8, 15, 11, 3.5)], ['M12 8V6M9 12.5v1.5M15 12.5v1.5M2.5 12v3M21.5 12v3']),
  icon('Make', 'plug', 'Plug', 'plugin connect install setup power electric extension', [12, 20.5], ['M6.5 8.5h11v2.5a5.5 5.5 0 0 1-11 0z'], ['M9.5 8.5V4M14.5 8.5V4M12 16.5v2']),
  icon('Make', 'anvil', 'Anvil', 'build make fix repair tool tools metal forge', [19, 7], ['M8 7h12.5c0 3-2.5 4.5-5.5 5v2.5l2.5 4h-10l2.5-4V12c-1.5-.3-2-1.5-2-2.5z'], ['M8 9.5C5.5 9.5 3.5 8.7 3 7h5']),
  icon('Make', 'roller', 'Paint roller', 'paint design decorate art draw drawing style theme look colors', [15, 4], [box(4, 4, 13, 5, 1.8)], ['M17 6.5h3v5h-8V15', 'M12 15v5.5']),
  icon('Make', 'scissors', 'Scissors', 'cut craft edit trim hair haircut paper', [12, 10], [ring(6.5, 17.5, 2.9), ring(17.5, 17.5, 2.9)], ['M15.9 15L7 3.5M8.1 15L17 3.5']),
  icon('Make', 'needle', 'Needle and thread', 'sew sewing clothes knit fashion wear outfit shirt dress', [17.6, 6.4], ['M4 20L15.5 6.5c1-1.2 2.5-2 3.5-1.5s.5 2.5-1 3.5z'], ['M18 6c3 3 2.5 7-.5 7.5s-3 3.5-.5 4 3.5 2 2 3.5']),
  icon('Make', 'crane', 'Crane', 'project plan house construction renovate rebuild work', [18, 14.5], ['M4.5 18h5v3h-5z'], ['M7 18V4l12.5 4.5H3.5v3M18 8.5V13M7 4L3.5 8.5']),
  icon('Make', 'quill', 'Quill', 'write writing story essay poem novel letter email blog lyrics words', [14, 5.5], ['M19.5 3.5c-7 0-12 4.5-12.5 11.5 6.5 0 11.5-4 12.5-11.5z'], ['M4 20.5c2-5 5.5-8.5 10-11.5M12 20.5h7']),
  icon('Make', 'spool', 'Film', 'video movie film show watch series youtube animation', [17.7, 5.7], [ring(12, 11.5, 8)], [ring(12, 7.5, 1.3), ring(8.5, 13.5, 1.3), ring(15.5, 13.5, 1.3), 'M12 19.5h9']),

  // ── Home ──
  icon('Home', 'loaf', 'Bread', 'bread bake baking dough sourdough cake cookie recipe', [18.5, 7], ['M7 6h10a3.8 3.8 0 0 1 2 7v5.5H5V13a3.8 3.8 0 0 1 2-7z'], ['M9.5 10l-1 2.5M13 10l-1 2.5M16.5 10l-1 2.5']),
  icon('Home', 'pan', 'Pan', 'cook dinner lunch breakfast food meal egg kitchen eat', [12.3, 7.7], [ring(9, 12, 5.8)], [ring(9, 12, 1.9), 'M14.5 14l6.5 3']),
  icon('Home', 'teapot', 'Teapot', 'tea coffee drink relax break', [12, 6.5], ['M7 9.5h10l1 6a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4z'], ['M9.5 9.5c0-1.8 1-3 2.5-3s2.5 1.2 2.5 3M17.5 12c2.5-1.5 3 3.5.5 4.5M6.3 14L3 9.5']),
  icon('Home', 'carrot', 'Carrot', 'vegetable vegan healthy diet nutrition salad grocery groceries', [15.5, 12], ['M5 20.5c-1.5-1.5 3-10.5 6-12.5 2.5-1.5 6 2 4.5 4.5-2 3-9 9.5-10.5 8z'], ['M15 9c0-2.5.5-4 2-5.5M15 9c2.5 0 4-.5 5.5-2M9.5 12.5l1.5 1.5M8.5 16l1 1']),
  icon('Home', 'armchair', 'Armchair', 'home room furniture apartment rent sofa living couch', [15, 4.5], ['M6.5 10V7.5a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3V10a2.2 2.2 0 1 1 1.5 4.1V18H5v-3.9A2.2 2.2 0 1 1 6.5 10z'], ['M8.5 14h7M7 18v2.5M17 18v2.5']),
  icon('Home', 'cactus', 'Cactus', 'plant plants cactus water flower', [14.5, 6], ['M9.5 16V6.5a2.5 2.5 0 0 1 5 0V16z'], ['M9.5 12.5H7.5A2 2 0 0 1 5.5 10.5V9M14.5 11h2a2 2 0 0 0 2-2V7.5M7 16h10l-1.5 5h-7z']),
  icon('Home', 'paw', 'Paw', 'dog cat pet puppy kitten vet animal animals', [18.5, 10.5], ['M12 12c2.8 0 5 2.8 5 5.2 0 1.8-1.4 2.8-3 2.5-1.4-.3-2.6-.3-4 0-1.6.3-3-.7-3-2.5C7 14.8 9.2 12 12 12z'], [ring(5.5, 10.5, 1.3), ring(9.5, 6.5, 1.5), ring(14.5, 6.5, 1.5)]),
  icon('Home', 'bathtub', 'Bath', 'clean cleaning bath shower wash laundry soap', [10.5, 5], ['M3.5 12h17v1.5a5 5 0 0 1-5 5h-7a5 5 0 0 1-5-5z'], ['M6 12V6.5a2.3 2.3 0 0 1 2.5-2.3M7.5 18.5L6.5 21M16.5 18.5l1 2.5M14 8.5h.01M17 6h.01']),
  icon('Home', 'candle', 'Birthday candle', 'birthday party gift present celebrate surprise wedding christmas holiday', [12, 4.5], ['M4.5 13.5h15V20h-15z'], ['M12 13.5V8.5M4.5 16.5c1.5 1.5 3.5 1.5 5 0 1.5 1.5 3.5 1.5 5 0 1.5 1.5 3.5 1.5 5 0M8 10.5v3M16 10.5v3']),
  icon('Home', 'family', 'Family', 'family mom dad kid kids baby friend friends parent sister brother people', [17, 10.5], [ring(9, 7, 3.2), 'M3 19.5c0-4 2.4-6.5 6-6.5s6 2.5 6 6.5z'], ['M17.5 14.5c2.2.3 3.5 2 3.5 5h-2.5']),

  // ── Out there ──
  icon('Out there', 'peaks', 'Mountains', 'mountain mountains hike hiking climb climbing weekend', [9, 6.5], ['M2.5 19L9 6.5l4 7.5 2.5-4L21.5 19z'], ['M6.8 11l2.2 1.5 2.2-1.5']),
  icon('Out there', 'tent', 'Tent', 'camp camping tent outdoor outdoors festival', [16.3, 12.5], ['M12 5L3.5 19.5h17z'], ['M12 12l-3.5 7.5M12 12l3.5 7.5M12 5l-1.5-2M12 5l1.5-2']),
  icon('Out there', 'swell', 'Wave', 'sea ocean beach swim swimming surf water', [16.5, 9.7], ['M2.5 18.5c4 0 4-12 11-12 3.5 0 5.5 2.5 5 5.5-1.2-2-4.5-2-5 .8-.4 3 2.5 5.7 8 5.7z'], ['M4 21.5h16']),
  icon('Out there', 'pine', 'Pine tree', 'tree forest nature wood environment', [15.5, 10], ['M12 3l4.5 6H14.5l4 5h-3l3.5 4.5H5L8.5 14h-3l4-5H7.5z'], ['M12 18.5V21.5']),
  icon('Out there', 'mushroom', 'Mushroom', 'mushroom fungi forage strange weird', [18.3, 7.7], ['M3.5 12.5C3.5 7.5 7 4.5 12 4.5s8.5 3 8.5 8z', 'M9.5 12.5h5l1 6a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z'], ['M9 8.5h.01M13.5 9h.01']),
  icon('Out there', 'flame', 'Campfire', 'fire hot warm burn camping bbq grill', [15.5, 8], ['M12 3c.5 3 5 5 5 9.5a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2.8 1.8 1.5 2 .5-2.5 0-5 1.5-7.5z'], ['M5 21l14-3.5M5 17.5L19 21']),
  icon('Out there', 'umbrella', 'Umbrella', 'rain weather storm umbrella forecast insurance', [17.8, 7], ['M3.5 12.5C3.5 7.5 7 4.5 12 4.5s8.5 3 8.5 8c-1.5-1.3-3-1.3-4.3 0-1.3-1.3-2.9-1.3-4.2 0-1.3-1.3-2.9-1.3-4.2 0-1.3-1.3-2.8-1.3-4.3 0z'], ['M12 12.5v6a2 2 0 0 0 4 0M12 4.5V3']),
  icon('Out there', 'snow', 'Snowflake', 'snow winter cold ice ski skiing freeze', [12, 12], [], ['M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9', 'M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5']),
  icon('Out there', 'rocket', 'Rocket', 'space rocket launch release ship startup mars', [12, 10], ['M12 2.5c3.2 2.5 4.5 5.5 4.5 8.5v5h-9v-5c0-3 1.3-6 4.5-8.5z'], ['M7.5 11.5L4 15v3.5L7.5 16M16.5 11.5L20 15v3.5L16.5 16M10.5 19v2M13.5 19v2']),
  icon('Out there', 'boat', 'Sailboat', 'boat sail sailing cruise lake river', [12, 3.5], ['M3.5 16h17c-.5 2.7-2 4.2-4.5 4.2H8c-2.5 0-4-1.5-4.5-4.2z', 'M12 5.5V13H5.5z'], ['M12 5.5V16M14.5 8c2 1.2 3.3 3 3.5 5h-3.5z']),
  icon('Out there', 'suitcase', 'Suitcase', 'travel trip vacation flight hotel pack packing visit tour', [18, 9.5], [box(5, 7, 13.5, 12, 2.5)], ['M9 7V5a1.5 1.5 0 0 1 1.5-1.5H13A1.5 1.5 0 0 1 14.5 5v2M9 11v4M14.5 11v4M8 19v2M15.5 19v2']),
  icon('Out there', 'wheel', 'Bicycle', 'bike bicycle cycling ride commute', [6.3, 15.5], [ring(6.3, 15.5, 4), ring(17.7, 15.5, 4)], ['M6.3 15.5l3.7-7h5.5l2.2 7M10 8.5l2.5 7h-6M15.5 8.5L14.5 5.5h3M8.5 6h3']),
  icon('Out there', 'car', 'Car', 'car drive driving truck engine mechanic traffic parking', [16, 6.5], ['M3 16.5v-3.2c0-.9.6-1.6 1.5-1.8L6 11l1.8-3.5a2 2 0 0 1 1.8-1h5a2 2 0 0 1 1.7 1L18.5 11l1 .3a2 2 0 0 1 1.5 1.9v3.3z'], ['M6 11h12.5', ring(7.5, 17, 1.9), ring(16.5, 17, 1.9)]),

  // ── Work and money ──
  icon('Work and money', 'coins', 'Coins', 'money bank budget pay salary save savings price cost bill tax invest crypto stock', [19, 5], [ring(9, 14.5, 5.5)], ['M10.3 6.8a5.2 5.2 0 1 1 6.5 6.5', 'M10.5 12.5c-2.5-1-3.5 1-1.5 2s1 3-1.5 2']),
  icon('Work and money', 'basket', 'Basket', 'shop shopping buy store order amazon deal product', [19.5, 9.5], ['M3.5 9.5h17l-1.8 8.8a2 2 0 0 1-2 1.7H7.3a2 2 0 0 1-2-1.7z'], ['M8 9.5L11 4M16 9.5L13 4M9.5 13v3.5M14.5 13v3.5']),
  icon('Work and money', 'necktie', 'Necktie', 'job interview resume career boss office business hire company', [14.8, 11], ['M9.5 3h5l-1 4 2.5 10-4 4-4-4L10.5 7z'], ['M10.5 7h3M9.2 14l5-3']),
  icon('Work and money', 'abacus', 'Abacus', 'math maths calculate number numbers algebra statistics sum equation', [15, 8.5], [box(4, 3.5, 16, 17, 2.5)], ['M4 8.5h16M4 14.5h16M8 7v3M10.5 7v3M9.5 13v3M14 13v3M16.5 13v3']),
  icon('Work and money', 'stamp', 'Stamp', 'legal contract official form document visa passport approve law', [14.7, 7], ['M12 3a3.3 3.3 0 0 1 3 4.7c-.8 1.7-.8 3 0 4.8H9c.8-1.8.8-3.1 0-4.8A3.3 3.3 0 0 1 12 3z', box(4.5, 12.5, 15, 4.5, 1.5)], ['M6 20.5h12']),
  icon('Work and money', 'ladder', 'Ladder', 'goal goals progress level step steps promotion achieve', [16.5, 5], [], ['M7.5 3v18M16.5 7.5V21M7.5 7.5h9M7.5 12h9M7.5 16.5h9']),
  icon('Work and money', 'hourglass', 'Hourglass', 'deadline wait time schedule remind reminder later urgent today', [16.7, 7.5], ['M7 3.5h10c0 5-3.5 6-3.5 8.5s3.5 3.5 3.5 8.5H7c0-5 3.5-6 3.5-8.5S7 8.5 7 3.5z'], ['M5.5 3.5h13M5.5 20.5h13M10 17.5h4']),
  icon('Work and money', 'magnet', 'Magnet', 'marketing sales customer audience attract social media', [18.3, 10.5], ['M5.5 4h4v8a2.5 2.5 0 0 0 5 0V4h4v8a6.5 6.5 0 0 1-13 0z'], ['M5.5 8h4M14.5 8h4M12 20.5v1M6.5 19.5l-.7.9M17.5 19.5l.7.9']),
  icon('Work and money', 'parcel', 'Parcel', 'package delivery mail shipping post box move moving', [20, 9], ['M6.5 4.5h11L20 9v10.5H4V9z'], ['M4 9h16M12 4.5V13M9.5 13h5']),

  // ── Learn ──
  icon('Learn', 'helix', 'DNA', 'biology dna gene genetic cell evolution', [12, 12], [], ['M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9', 'M8.5 5.5h7M8.5 18.5h7']),
  icon('Learn', 'telescope', 'Telescope', 'astronomy stars planet universe galaxy search research find explore', [14.5, 5.2], ['M3.5 12.5L16 4.5l3.2 5-12.5 7.8z'], ['M18 6.5l2.5-1.5M12 14v3M12 17l-4 4.5M12 17l4 4.5']),
  icon('Learn', 'microscope', 'Microscope', 'science lab experiment chemistry physics study test', [13.2, 6.5], ['M8.5 4.5l3-1.5 4 8-3 1.5z'], ['M14.5 7.5c4 1 5.5 7 1.5 11M5 21h14M6.5 15.5h7M10 15.5V21']),
  icon('Learn', 'speech', 'Letters', 'language spanish french german japanese english translate translation word grammar', [9, 4.5], [], ['M3.5 16L9 4.5 14.5 16M5.5 12h7', 'M17 12.5c3-1.5 4 .5 4 2V20M21 16c-3-.5-5 .3-5 2.2 0 2.3 3.5 2.3 5-.2']),
  icon('Learn', 'temple', 'Column', 'history ancient rome greek museum culture politics government philosophy', [17, 4.5], ['M6 4.5h12v3H6z', 'M8 7.5h8V18H8z'], ['M10.7 10v5.5M13.3 10v5.5M5.5 20.5h13M7 18h10']),
  icon('Learn', 'satchel', 'School bag', 'school class homework exam teacher student college university course quiz', [18, 10], ['M6 11a6 6 0 0 1 12 0v7.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z'], ['M10 5.2V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.2M9 20.5V15h6v5.5M9.5 10.5h5']),
  icon('Learn', 'pulse', 'Pulse', 'health doctor sick pain medicine medical hospital symptom eeg heart', [20, 12], [], ['M3 12h4l2.5-6.5 4.5 13L16.5 12h1.5']),
  icon('Learn', 'islands', 'World', 'world country map geography news europe asia africa city', [18.2, 6.2], [ring(12, 12, 8.5)], ['M4 10c3 .5 4 1.5 4 3s2 1.5 2 3.5-1 2-1 3M11 3.7c0 2 1.5 2 1.5 3.5S15 9 15 11s3 1.5 5.3 1.5']),

  // ── Play ──
  icon('Play', 'gamepad', 'Game pad', 'game games gaming play minecraft xbox playstation nintendo console', [15.8, 11], ['M7.5 6.5h9c3 0 4.5 3.5 5 8 .3 3-2.5 4.3-4.3 1.8L16 14.8H8l-1.2 1.5c-1.8 2.5-4.6 1.2-4.3-1.8.5-4.5 2-8 5-8z'], ['M8.2 9v3.5M6.45 10.75h3.5']),
  icon('Play', 'pawn', 'Chess pawn', 'chess board strategy tactic', [12, 3.8], [ring(12, 7.5, 3.7), 'M10.3 11h3.4c0 3 1 5 3 6.5H7.3c2-1.5 3-3.5 3-6.5z'], ['M6.5 20.5h11']),
  icon('Play', 'die', 'Dice', 'random dice chance luck bet probability tabletop', [17.5, 4.5], [box(4.5, 4.5, 15, 15, 4)], ['M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01']),
  icon('Play', 'record', 'Record', 'music song songs album playlist band singer listen spotify', [18, 6], [ring(12, 12, 8.5)], [ring(12, 12, 2.5), 'M6.5 12A5.5 5.5 0 0 1 12 6.5']),
  icon('Play', 'guitar', 'Guitar', 'guitar piano instrument chord chords concert', [8.7, 15.3], ['M13.2 11.5c1.2 1.5-.1 2.5.5 4.2.8 2.3-1 5.3-4.5 5.6-3.8.3-6.7-2.7-6.3-6.3.3-2.9 2.6-4.2 4.6-4.4 1.7-.2 2.4-1.5 3.9-.9z'], ['M12.5 11.5L18.5 5.5M17 3.5l3.5 3.5']),
  icon('Play', 'dumbbell', 'Dumbbell', 'gym workout exercise fitness muscle lift run running sport sports training', [12, 12], [box(4.5, 6.5, 4, 11, 1.5), box(15.5, 6.5, 4, 11, 1.5)], ['M8.5 12h7M2 10v4M22 10v4']),
  icon('Play', 'kite', 'Kite', 'fun hobby kite free weekend bored', [15.3, 6.3], ['M12 2.5l6 7-6 7.5-6-7.5z'], ['M12 2.5V17M6 9.5h12M12 17c-2.5 2 2.5 2.5 0 4.5']),
  icon('Play', 'crown', 'Crown', 'best top win winner king queen favorite champion', [12, 5], ['M4 8l4 4 4-7 4 7 4-4-1.5 10h-13z'], ['M5.5 20.8h13']),
  icon('Play', 'dragon', 'Tentacle', 'monster dragon fantasy magic shoggoth creature horror myth', [16.5, 5], ['M6 20.5C5 12 8.5 4 14 4c3.5 0 5 3 3.5 5s-4 .8-3.5-1c-3 1.5-2.5 8 1.5 12.5z'], ['M9 11.5h.01M8.7 15h.01M10.5 18h.01']),
];

/** Given to chats by what they are, never offered in the picker. */
export const FIXED_CHAT_ICONS: ChatIcon[] = [
  icon('', 'vault', 'Locked', '', [18.3, 5.7], [box(4, 4, 16, 15, 3.5)], [ring(12, 11.5, 3.3), 'M12 8.2V6.5M12 14.8v1.7M8.7 11.5H7M15.3 11.5H17M7.5 19v2M16.5 19v2']),
  icon('', 'mask', 'Incognito', '', [19.5, 8], ['M3 8c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0 .5 5-1.5 9-5 9-2 0-2.8-2-4-2s-2 2-4 2c-3.5 0-5.5-4-5-9z'], ['M6.5 11.5c1-1 2.5-1 3.5 0M14 11.5c1-1 2.5-1 3.5 0']),
];

const PICKABLE = new Set(CHAT_ICONS.map((i) => i.id));
/** Whether a page may give a chat this icon. */
export function isChatIcon(id: unknown): id is string { return typeof id === 'string' && PICKABLE.has(id); }

export const CHAT_ICONS_CSS = `
  .nci { display: block; flex: 0 0 auto; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .nci-body { fill: currentColor; fill-opacity: 0.13; }
  .nci-dot { fill: #fff; stroke: none; }
  .ncc-icon { flex: 0 0 auto; display: grid; place-items: center; width: 30px; height: 30px; margin: 0 -4px 0 4px; padding: 0; background: none; border: none; border-radius: 10px; color: #c8c8c8; }
  button.ncc-icon { cursor: pointer; }
  button.ncc-icon:hover, button.ncc-icon:focus-visible, button.ncc-icon[aria-expanded="true"] { background: rgba(240,240,240,0.14); color: #f0f0f0; }
  .ncc-row.current .ncc-icon { color: #f0f0f0; }
  #ncc-icons { position: absolute; left: 10px; right: 10px; top: 60px; bottom: 14px; max-height: 520px; z-index: 2; background: #1c1c1c; border: 1px solid var(--border); border-radius: 24px; padding: 14px 8px 10px 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); }
  #ncc-icons[hidden] { display: none; }
  .nci-top { display: flex; gap: 8px; align-items: center; padding-right: 6px; }
  .nci-top h3 { flex: 1; font-size: 14px; font-weight: 600; }
  #nci-find { background: rgba(255,255,255,0.05); border: 1px solid var(--border); color: var(--text); border-radius: 999px; padding: 7px 12px; margin-right: 6px; font: inherit; font-size: 13px; }
  #nci-grid { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: rgba(240,240,240,0.3) transparent; }
  .nci-group { font-size: 11px; opacity: 0.6; padding: 10px 4px 4px; }
  .nci-set { display: grid; grid-template-columns: repeat(6, 1fr); gap: 2px; padding-right: 4px; }
  .nci-pick { display: grid; place-items: center; aspect-ratio: 1; padding: 0; background: none; border: 1px solid transparent; border-radius: 12px; color: #c8c8c8; cursor: pointer; transition: transform .25s cubic-bezier(.34,1.56,.64,1), background .15s; }
  .nci-pick:hover, .nci-pick:focus-visible { background: rgba(240,240,240,0.1); color: #fff; transform: scale(1.1); }
  .nci-pick[aria-pressed="true"] { background: rgba(185,185,185,0.2); border-color: rgba(185,185,185,0.5); color: #fff; }
  @media (prefers-reduced-motion: reduce) { .nci-pick { transition: none; } .nci-pick:hover, .nci-pick:focus-visible { transform: none; } }
`;

/** Goes inside the chat list's <aside>. */
export const CHAT_ICONS_HTML = `
  <div id="ncc-icons" role="dialog" aria-modal="false" aria-labelledby="nci-title" hidden>
    <div class="nci-top"><h3 id="nci-title">Chat icon</h3><button type="button" class="ncc-btn" id="nci-auto" title="Choose the icon from the chat's title">Automatic</button><button type="button" class="ncc-btn" id="nci-close">Close</button></div>
    <label for="nci-find" class="sr-only">Find an icon</label>
    <input id="nci-find" type="search" placeholder="Find an icon" autocomplete="off">
    <div id="nci-grid"></div>
  </div>
`;

const wire = [...CHAT_ICONS, ...FIXED_CHAT_ICONS].map((i) => ({ i: i.id, n: i.name, g: i.group, w: i.words, b: i.body, l: i.lines ?? [], d: i.dot }));

/** window.ncChatIcons: svg(id, size), forTitle(title, groupName), pick(opts). Inside a template string, so no backtick. */
export const CHAT_ICONS_CLIENT_JS = `
window.ncChatIcons = (function () {
  var ALL = ${JSON.stringify(wire)};
  var byId = {};
  ALL.forEach(function (x) { byId[x.i] = x; });
  var serial = 0;

  function svg(id, size) {
    var x = byId[id] || byId.chat;
    var cut = 'nci-cut-' + (++serial);
    var draw = function (list, cls) { return list.map(function (d) { return '<path' + (cls ? ' class="' + cls + '"' : '') + ' d="' + d + '"/>'; }).join(''); };
    // The mask is what breaks the line where the dot sits; black hides, white shows.
    return '<svg class="nci" data-icon="' + x.i + '" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true">'
      + '<mask id="' + cut + '" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><path d="M0 0h24v24H0z" fill="#fff" stroke="none"/><circle cx="' + x.d[0] + '" cy="' + x.d[1] + '" r="3" fill="#000" stroke="none"/></mask>'
      + '<g mask="url(#' + cut + ')">' + draw(x.b, 'nci-body') + draw(x.l, '') + '</g>'
      + '<circle class="nci-dot" cx="' + x.d[0] + '" cy="' + x.d[1] + '" r="1.7"/></svg>';
  }

  // The icon whose words fit best: most words matched, the first drawing on a tie. null when none fits.
  function match(text) {
    var tokens = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    var best = null, top = 0;
    ALL.forEach(function (x) {
      if (!x.w) return;
      var words = x.w.split(' '), score = 0;
      tokens.forEach(function (t) {
        if (words.some(function (w) { return t === w || (w.length >= 4 && t.indexOf(w) === 0); })) score += x.i === 'question' ? 0.1 : 1;
      });
      if (score > top) { top = score; best = x.i; }
    });
    return best;
  }
  function forTitle(title, groupName) { return match(title) || match(groupName) || 'chat'; }

  // The picker. opts: { title, current (picked id or null), done(id or null) }; null means automatic.
  function pick(opts) {
    var box = document.getElementById('ncc-icons'), grid = document.getElementById('nci-grid'), find = document.getElementById('nci-find');
    var auto = document.getElementById('nci-auto');
    var back = document.activeElement;
    function close() { box.hidden = true; box.onkeydown = null; document.removeEventListener('pointerdown', outside, true); if (opts.closed) opts.closed(back); }
    function choose(id) { close(); opts.done(id); }
    function outside(e) { if (!box.contains(e.target)) close(); }
    function fill() {
      var q = find.value.trim().toLowerCase();
      grid.textContent = '';
      var set = null, last = null;
      ALL.forEach(function (x) {
        if (!x.g || (q && (x.n + ' ' + x.g + ' ' + x.w).toLowerCase().indexOf(q) < 0)) return;
        if (x.g !== last) {
          last = x.g;
          var h = document.createElement('div'); h.className = 'nci-group'; h.textContent = x.g; grid.appendChild(h);
          set = document.createElement('div'); set.className = 'nci-set'; set.setAttribute('role', 'group'); set.setAttribute('aria-label', x.g); grid.appendChild(set);
        }
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'nci-pick'; b.title = x.n; b.dataset.icon = x.i;
        b.setAttribute('aria-label', x.n);
        b.setAttribute('aria-pressed', String(opts.current === x.i));
        b.innerHTML = svg(x.i, 24);
        b.onclick = function () { choose(x.i); };
        set.appendChild(b);
      });
      if (!set) { var none = document.createElement('div'); none.className = 'ncc-empty'; none.textContent = 'No icon for that word.'; grid.appendChild(none); }
    }
    document.getElementById('nci-title').textContent = 'Chat icon';
    box.setAttribute('aria-label', 'Icon for ' + opts.title);
    auto.setAttribute('aria-pressed', String(!opts.current));
    auto.onclick = function () { choose(null); };
    document.getElementById('nci-close').onclick = close;
    find.value = ''; find.oninput = fill;
    box.onkeydown = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      var step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 6, ArrowUp: -6 }[e.key];
      if (!step || (e.target === find && step !== 6)) return;
      var all = [].slice.call(grid.querySelectorAll('.nci-pick')), at = all.indexOf(document.activeElement);
      var next = at < 0 ? all[0] : all[at + step];
      if (next) { e.preventDefault(); next.focus(); }
    };
    fill();
    box.hidden = false;
    document.addEventListener('pointerdown', outside, true);
    find.focus();
  }
  return { svg: svg, forTitle: forTitle, pick: pick };
})();
`;
