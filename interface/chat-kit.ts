/**
 * Chat kit: the things every text chat with a person has, for the chat page at `/` and the Ctrl+Alt+Space popup.
 *
 * - An emoji button and picker: categories, a search box, recently used, click to put the emoji at the caret.
 * - On each message, a small bar on hover (or tap): quick reactions, reply, copy, edit (your own), delete.
 * - Reactions under a message, a quoted reply at the top of one, links you can click, dates between days.
 * - A "typing" bubble, read receipts, a jump-to-latest button, search, a saved draft and an unread count in the tab.
 *
 * The emoji list below is written for this project by hand (the characters are Unicode's own; the names and the
 * grouping are ours). Plain DOM, no library, nothing fetched. The client script lives inside the page's template
 * string, so it holds no backtick, and every backslash in it is doubled.
 */

import { THINKING_ICON_CSS, THINKING_SOLID_JS, thinkingIconSvg } from './thinking-icon.js';
import { COMMAND_ICON_CSS, COMMAND_ICON_JS } from './command-icons.js';

/** One emoji and the words that find it in the search box. */
export type EmojiEntry = [emoji: string, words: string];

export interface EmojiCategory {
  id: string;
  /** The emoji on the category's tab. */
  icon: string;
  label: string;
  items: EmojiEntry[];
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys', icon: '😀', label: 'Smileys', items: [
      ['😀', 'grin smile happy'], ['😃', 'smile happy open'], ['😄', 'smile happy eyes'], ['😁', 'grin beam teeth'],
      ['😆', 'laugh squint'], ['😅', 'sweat smile relief'], ['🤣', 'rofl rolling laugh'], ['😂', 'joy tears laugh lol'],
      ['🙂', 'smile slight'], ['🙃', 'upside down silly'], ['😉', 'wink'], ['😊', 'blush smile happy'],
      ['😇', 'halo angel innocent'], ['🥰', 'love hearts adore'], ['😍', 'heart eyes love'], ['🤩', 'star struck wow'],
      ['😘', 'kiss blow love'], ['😗', 'kiss'], ['😚', 'kiss closed eyes'], ['😋', 'yum tasty tongue'],
      ['😛', 'tongue'], ['😜', 'wink tongue crazy'], ['🤪', 'zany crazy goofy'], ['😝', 'squint tongue'],
      ['🤗', 'hug hugging'], ['🤭', 'oops hand mouth giggle'], ['🤫', 'shush quiet secret'], ['🤔', 'think thinking hmm'],
      ['🤐', 'zip mouth secret'], ['🤨', 'raised eyebrow skeptic'], ['😐', 'neutral meh'], ['😑', 'expressionless blank'],
      ['😶', 'no mouth speechless'], ['😏', 'smirk'], ['😒', 'unamused meh'], ['🙄', 'eye roll'],
      ['😬', 'grimace awkward'], ['😌', 'relieved calm'], ['😔', 'pensive sad'], ['😪', 'sleepy'],
      ['😴', 'sleep zzz tired'], ['😷', 'mask sick'], ['🤒', 'fever sick thermometer'], ['🤕', 'hurt bandage'],
      ['🤢', 'nauseated sick green'], ['🤮', 'vomit sick'], ['🥵', 'hot sweat'], ['🥶', 'cold freeze'],
      ['🥴', 'woozy dizzy'], ['😵', 'dizzy knocked out'], ['🤯', 'mind blown explode'], ['🤠', 'cowboy hat'],
      ['🥳', 'party celebrate birthday'], ['😎', 'cool sunglasses'], ['🤓', 'nerd glasses'], ['🧐', 'monocle curious'],
      ['😕', 'confused'], ['😟', 'worried'], ['🙁', 'frown sad'], ['😮', 'wow open mouth surprised'],
      ['😯', 'hushed surprised'], ['😲', 'astonished shocked'], ['😳', 'flushed embarrassed'], ['🥺', 'pleading puppy eyes'],
      ['😦', 'frown open'], ['😨', 'fear scared'], ['😰', 'anxious sweat'], ['😥', 'sad relieved'],
      ['😢', 'cry sad tear'], ['😭', 'sob crying loud'], ['😱', 'scream fear'], ['😖', 'confounded'],
      ['😣', 'persevere'], ['😞', 'disappointed'], ['😓', 'downcast sweat'], ['😩', 'weary tired'],
      ['😫', 'tired'], ['🥱', 'yawn bored'], ['😤', 'triumph huff steam'], ['😡', 'angry mad rage'],
      ['😠', 'angry'], ['🤬', 'cursing swear'], ['😈', 'devil smile'], ['💀', 'skull dead lol'],
      ['💩', 'poop'], ['🤡', 'clown'], ['👻', 'ghost boo'], ['👽', 'alien'],
      ['🤖', 'robot bot ai'], ['😺', 'cat smile'], ['😹', 'cat joy'], ['😻', 'cat heart eyes'],
    ],
  },
  {
    id: 'people', icon: '👍', label: 'Hands and people', items: [
      ['👍', 'thumbs up yes like ok'], ['👎', 'thumbs down no dislike'], ['👌', 'ok perfect'], ['🤌', 'pinched fingers'],
      ['✌️', 'peace victory'], ['🤞', 'fingers crossed luck'], ['🤟', 'love you'], ['🤘', 'rock on horns'],
      ['🤙', 'call me shaka'], ['👈', 'point left'], ['👉', 'point right'], ['👆', 'point up'],
      ['👇', 'point down'], ['☝️', 'index up one'], ['👋', 'wave hello hi bye'], ['🤚', 'raised back hand'],
      ['✋', 'hand stop high five'], ['🖖', 'vulcan'], ['👏', 'clap applause'], ['🙌', 'raise hands hooray'],
      ['👐', 'open hands'], ['🤲', 'palms up'], ['🤝', 'handshake deal'], ['🙏', 'pray please thanks'],
      ['✍️', 'write'], ['💪', 'muscle strong flex'], ['🧠', 'brain smart'], ['👀', 'eyes look see'],
      ['👁️', 'eye'], ['👄', 'mouth lips'], ['🫶', 'heart hands'], ['🙋', 'raise hand me'],
      ['🤷', 'shrug dunno'], ['🤦', 'facepalm'], ['🙇', 'bow sorry'], ['💁', 'info tipping hand'],
      ['🙆', 'ok gesture'], ['🙅', 'no gesture'], ['🧑‍💻', 'coder developer computer'], ['🧑‍🔬', 'scientist'],
      ['🧑‍🎨', 'artist'], ['🧑‍🚀', 'astronaut'], ['🥷', 'ninja'], ['🧙', 'wizard mage'],
      ['🦸', 'superhero'], ['🧛', 'vampire'], ['🧟', 'zombie'], ['🏃', 'run running'],
      ['💃', 'dance dancer'], ['🕺', 'dance man'], ['👯', 'party dancers'], ['🧘', 'yoga calm meditate'],
    ],
  },
  {
    id: 'hearts', icon: '❤️', label: 'Hearts and symbols', items: [
      ['❤️', 'red heart love'], ['🧡', 'orange heart'], ['💛', 'yellow heart'], ['💚', 'green heart'],
      ['💜', 'purple heart'], ['🤎', 'brown heart'], ['🖤', 'black heart'], ['🤍', 'white heart'],
      ['💔', 'broken heart'], ['❣️', 'heart exclamation'], ['💕', 'two hearts'], ['💞', 'revolving hearts'],
      ['💓', 'beating heart'], ['💗', 'growing heart'], ['💖', 'sparkling heart'], ['💘', 'cupid arrow heart'],
      ['💝', 'heart gift ribbon'], ['💯', 'hundred 100 perfect'], ['💢', 'anger'], ['💥', 'boom collision'],
      ['💫', 'dizzy star'], ['💦', 'sweat drops'], ['💨', 'dash wind fast'], ['💬', 'speech bubble chat'],
      ['💭', 'thought bubble'], ['💤', 'zzz sleep'], ['✨', 'sparkles shiny'], ['⭐', 'star'],
      ['🌟', 'glowing star'], ['⚡', 'lightning zap'], ['🔥', 'fire lit hot'], ['✅', 'check done yes'],
      ['❌', 'cross no wrong'], ['❓', 'question'], ['❗', 'exclamation'], ['⚠️', 'warning'],
      ['🚫', 'prohibited no'], ['♻️', 'recycle'], ['➕', 'plus add'], ['➖', 'minus'],
      ['🆗', 'ok button'], ['🆕', 'new'], ['🆒', 'cool button'], ['🔔', 'bell notification'],
      ['🎵', 'music note'], ['🎶', 'music notes'], ['🏁', 'checkered flag finish'], ['🚩', 'red flag'],
    ],
  },
  {
    id: 'nature', icon: '🐶', label: 'Animals and nature', items: [
      ['🐶', 'dog puppy'], ['🐱', 'cat kitten'], ['🐭', 'mouse'], ['🐹', 'hamster'],
      ['🐰', 'rabbit bunny'], ['🦊', 'fox'], ['🐻', 'bear'], ['🐼', 'panda'],
      ['🐨', 'koala'], ['🐯', 'tiger'], ['🦁', 'lion'], ['🐮', 'cow'],
      ['🐷', 'pig'], ['🐸', 'frog'], ['🐵', 'monkey'], ['🙈', 'see no evil monkey'],
      ['🙉', 'hear no evil'], ['🙊', 'speak no evil'], ['🐔', 'chicken'], ['🐧', 'penguin'],
      ['🐦', 'bird'], ['🦉', 'owl'], ['🦄', 'unicorn'], ['🐝', 'bee'],
      ['🦋', 'butterfly'], ['🐌', 'snail slow'], ['🐙', 'octopus tentacles'], ['🦑', 'squid'],
      ['🐢', 'turtle slow'], ['🐍', 'snake'], ['🦖', 'dinosaur t-rex'], ['🐳', 'whale'],
      ['🐬', 'dolphin'], ['🦈', 'shark'], ['🌵', 'cactus'], ['🌲', 'tree evergreen'],
      ['🌳', 'tree'], ['🌴', 'palm tree'], ['🌱', 'seedling sprout grow'], ['🍀', 'clover luck'],
      ['🍁', 'maple leaf autumn'], ['🌸', 'cherry blossom flower'], ['🌹', 'rose flower'], ['🌻', 'sunflower'],
      ['🌈', 'rainbow'], ['☀️', 'sun sunny'], ['🌙', 'moon night'], ['☁️', 'cloud'],
      ['🌧️', 'rain'], ['❄️', 'snow snowflake cold'], ['🌊', 'wave ocean'], ['🌍', 'earth world globe'],
    ],
  },
  {
    id: 'food', icon: '🍕', label: 'Food and drink', items: [
      ['🍎', 'apple'], ['🍊', 'orange'], ['🍋', 'lemon'], ['🍌', 'banana'],
      ['🍉', 'watermelon'], ['🍇', 'grapes'], ['🍓', 'strawberry'], ['🍒', 'cherries'],
      ['🍑', 'peach'], ['🥭', 'mango'], ['🍍', 'pineapple'], ['🥑', 'avocado'],
      ['🥕', 'carrot'], ['🌽', 'corn'], ['🌶️', 'hot pepper spicy'], ['🥦', 'broccoli'],
      ['🍞', 'bread'], ['🧀', 'cheese'], ['🥚', 'egg'], ['🥓', 'bacon'],
      ['🍔', 'burger hamburger'], ['🍟', 'fries'], ['🍕', 'pizza'], ['🌭', 'hot dog'],
      ['🌮', 'taco'], ['🌯', 'burrito'], ['🍜', 'noodles ramen'], ['🍣', 'sushi'],
      ['🍦', 'ice cream'], ['🍩', 'donut doughnut'], ['🍪', 'cookie'], ['🎂', 'birthday cake'],
      ['🍰', 'cake slice'], ['🍫', 'chocolate'], ['🍿', 'popcorn'], ['☕', 'coffee tea hot'],
      ['🍵', 'tea'], ['🧃', 'juice box'], ['🥤', 'soda drink cup'], ['🍺', 'beer'],
      ['🍻', 'cheers beers'], ['🍷', 'wine'], ['🥂', 'cheers toast champagne'], ['🧋', 'bubble tea boba'],
    ],
  },
  {
    id: 'activity', icon: '⚽', label: 'Activities and travel', items: [
      ['⚽', 'soccer football'], ['🏀', 'basketball'], ['🏈', 'american football'], ['⚾', 'baseball'],
      ['🎾', 'tennis'], ['🏐', 'volleyball'], ['🎱', 'pool 8 ball'], ['🏓', 'ping pong'],
      ['🥊', 'boxing'], ['🎯', 'target bullseye goal'], ['🎮', 'video game controller'], ['🕹️', 'joystick arcade'],
      ['🎲', 'dice game'], ['🧩', 'puzzle piece'], ['♟️', 'chess'], ['🎨', 'art palette paint'],
      ['🎬', 'movie film clapper'], ['🎤', 'microphone sing karaoke'], ['🎧', 'headphones music'], ['🎸', 'guitar'],
      ['🎹', 'piano keyboard'], ['🥁', 'drum'], ['🏆', 'trophy win'], ['🥇', 'gold medal first'],
      ['🎉', 'party popper tada celebrate'], ['🎊', 'confetti'], ['🎈', 'balloon'], ['🎁', 'gift present'],
      ['🚗', 'car'], ['🚕', 'taxi'], ['🚌', 'bus'], ['🚲', 'bike bicycle'],
      ['🏍️', 'motorcycle'], ['🚂', 'train'], ['✈️', 'airplane plane travel'], ['🚀', 'rocket launch ship'],
      ['🛸', 'ufo'], ['🚢', 'ship boat'], ['🏠', 'house home'], ['🏢', 'office building'],
      ['🏰', 'castle'], ['🗽', 'statue liberty'], ['🏖️', 'beach vacation'], ['⛰️', 'mountain'],
    ],
  },
  {
    id: 'objects', icon: '💡', label: 'Objects', items: [
      ['💡', 'idea light bulb'], ['📱', 'phone mobile'], ['💻', 'laptop computer'], ['🖥️', 'desktop computer'],
      ['⌨️', 'keyboard'], ['🖱️', 'mouse computer'], ['💾', 'save floppy disk'], ['📷', 'camera photo'],
      ['📺', 'tv television'], ['🔋', 'battery'], ['🔌', 'plug'], ['🔦', 'flashlight'],
      ['📚', 'books study'], ['📖', 'book read'], ['📝', 'memo note write'], ['✏️', 'pencil'],
      ['📌', 'pin pushpin'], ['📎', 'paperclip attach'], ['✂️', 'scissors cut'], ['📅', 'calendar date'],
      ['📈', 'chart up growth'], ['📉', 'chart down'], ['📊', 'bar chart stats'], ['🗂️', 'folders files'],
      ['📁', 'folder'], ['📦', 'package box'], ['✉️', 'envelope mail email'], ['📮', 'postbox'],
      ['🔒', 'lock locked secure'], ['🔓', 'unlocked'], ['🔑', 'key'], ['🛠️', 'tools fix build'],
      ['🔧', 'wrench'], ['🔨', 'hammer'], ['⚙️', 'gear settings'], ['🧪', 'test tube experiment'],
      ['🔬', 'microscope science'], ['🔭', 'telescope'], ['💊', 'pill medicine'], ['💰', 'money bag'],
      ['💸', 'money flying spend'], ['💎', 'gem diamond'], ['⏰', 'alarm clock time'], ['⌛', 'hourglass wait'],
    ],
  },
];

/** The quick reactions on a message's bar, in order. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Recently used emoji kept per browser. */
export const EMOJI_RECENT_MAX = 24;

export const CHAT_KIT_CSS = `

  /* The rolling thinking view (ncThinkingRoll, core/thinking-stream.ts): command neurons, Bun commands, zip content
     before compression, Kimi's bytes and RSI stages, rolling in as they happen. Glass, round, silver. */
  .nc-roll { margin-top: 6px; border-radius: 24px; border: 1px solid rgba(235,235,235,.2); background: rgba(244,244,244,.07);
    backdrop-filter: blur(26px) saturate(1.5); box-shadow: inset 0 1px 0 rgba(255,255,255,.08); color: #f0f0f0; flex-basis: 100%; }
  .nc-roll > summary { cursor: pointer; list-style: none; padding: 8px 14px; font-size: 12.5px; color: rgba(240,240,240,.62); border-radius: 999px; }
  .nc-roll > summary::-webkit-details-marker { display: none; }
  .nc-roll > summary::before { content: '\\25B8'; display: inline-block; margin-right: 6px; transition: transform .3s cubic-bezier(.34,1.56,.64,1); }
  .nc-roll[open] > summary::before { transform: rotate(90deg); }
  .nc-roll-body { max-height: 220px; overflow-y: auto; padding: 0 14px 10px; font: 12px/1.45 ui-monospace, 'SF Mono', Menlo, monospace;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 18px); mask-image: linear-gradient(to bottom, transparent 0, #000 18px); }
  .nc-roll.is-full .nc-roll-body { max-height: none; height: calc(100vh - 140px); }
  .nc-roll-ev { padding: 2px 0; opacity: 0; transform: translateY(4px); animation: nc-roll-in .35s cubic-bezier(.34,1.56,.64,1) forwards; }
  .nc-roll-ev .t { color: rgba(240,240,240,.45); margin-right: 6px; }
  .nc-roll-ev .k { color: #b9b9b9; margin-right: 6px; }
  .nc-roll-ev.k-neuron-fire .k, .nc-roll-ev.k-neuron-call .k { color: #8fe3a8; }
  .nc-roll-ev.is-failed .k { color: #ff9aa8; }
  .nc-roll-ev pre { margin: 3px 0 4px 18px; padding: 6px 10px; white-space: pre-wrap; word-break: break-word; max-height: 140px; overflow: auto;
    border-radius: 16px; background: rgba(0,0,0,.25); border: 1px solid rgba(235,235,235,.12); color: #d8d8d8; }
  @keyframes nc-roll-in { to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .nc-roll-ev { animation: none; opacity: 1; transform: none; } }
  /* The emoji button beside the message box. */
  .nc-emoji-btn {
    background: rgba(242, 242, 242, 0.07);
    border: 1px solid rgba(235, 235, 235, 0.2);
    color: #f0f0f0;
    border-radius: 999px;
    min-width: 44px; min-height: 44px;
    padding: 0 10px;
    font-size: 20px; line-height: 1;
    cursor: pointer; flex: 0 0 auto;
    backdrop-filter: blur(12px);
    transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .nc-emoji-btn:hover, .nc-emoji-btn[aria-expanded="true"] { background: rgba(185,185,185, 0.28); transform: translateY(-2px) scale(1.03); }
  .nc-emoji-btn:active { transform: scale(0.95); }

  /* The picker: a glass panel above the button. */
  .nc-emoji-panel {
    position: fixed; z-index: 50;
    display: flex; flex-direction: column; gap: 8px;
    padding: 10px;
    background: rgba(21, 21, 21, 0.86);
    border: 1px solid rgba(235, 235, 235, 0.2);
    border-radius: 24px;
    backdrop-filter: blur(26px) saturate(1.5);
    box-shadow: 0 1px 0 rgba(255, 255, 255, 0.12) inset, 0 18px 44px rgba(0, 0, 0, 0.45), 0 0 32px rgba(185,185,185, 0.12);
    color: #f0f0f0;
    font-family: ui-rounded, 'SF Pro Rounded', system-ui, -apple-system, 'Segoe UI', sans-serif;
    animation: ncEmojiIn 0.28s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .nc-emoji-panel[hidden] { display: none; }
  @keyframes ncEmojiIn { from { opacity: 0; transform: translateY(8px) scale(0.96); } to { opacity: 1; transform: none; } }
  .nc-emoji-search {
    width: 100%; box-sizing: border-box;
    background: rgba(244, 244, 244, 0.07); color: #f0f0f0;
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    padding: 8px 14px; font: inherit; font-size: 13px; outline: none;
  }
  .nc-emoji-search:focus { border-color: rgba(185,185,185, 0.6); }
  .nc-emoji-tabs { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: 0 0 auto; }
  .nc-emoji-tabs button {
    background: none; border: 1px solid transparent; border-radius: 999px;
    font-size: 17px; line-height: 1; padding: 5px 7px; cursor: pointer; flex: 0 0 auto;
    opacity: 0.7; transition: all 0.2s;
  }
  .nc-emoji-tabs button:hover, .nc-emoji-tabs button[aria-selected="true"] { opacity: 1; background: rgba(185,185,185, 0.16); border-color: rgba(185,185,185, 0.4); }
  .nc-emoji-grid { flex: 1 1 auto; overflow-y: auto; overscroll-behavior: contain; padding-right: 2px; }
  .nc-emoji-grid h5 { margin: 6px 4px 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; color: #b9b9b9; text-transform: uppercase; }
  .nc-emoji-cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(36px, 1fr)); }
  .nc-emoji-cells button {
    background: none; border: none; border-radius: 12px;
    font-size: 22px; line-height: 1; height: 38px; cursor: pointer;
    transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.15s;
  }
  .nc-emoji-cells button:hover, .nc-emoji-cells button:focus-visible { background: rgba(185,185,185, 0.2); transform: scale(1.18); outline: none; }
  .nc-emoji-none { padding: 18px 6px; text-align: center; font-size: 13px; color: rgba(240,240,240,.62); }

  /* Per-message bar: shown on hover, on keyboard focus, or after a tap. Hidden, not removed, so it takes no tap
     target on a phone until the message is tapped. */
  .nc-tools {
    position: absolute; top: -18px; left: 12px; z-index: 3;
    width: max-content; max-width: calc(100vw - 48px); flex-wrap: wrap;
    display: flex; align-items: center; gap: 2px;
    padding: 3px 5px;
    background: rgba(21, 21, 21, 0.9);
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    backdrop-filter: blur(20px);
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
    visibility: hidden; opacity: 0; transform: translateY(4px) scale(0.96);
    transition: opacity 0.18s, transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), visibility 0s linear 0.18s;
  }
  /* The bar grows away from the screen edge: rightward on replies (left side), leftward on yours (right side). */
  .message.user .nc-tools { left: auto; right: 12px; }
  .message:hover > .nc-tools, .message:focus-within > .nc-tools, .message.nc-tools-open > .nc-tools {
    visibility: visible; opacity: 1; transform: none; transition-delay: 0s;
  }
  .nc-tools button {
    background: none; border: none; border-radius: 999px;
    color: #d8d8d8; font: inherit; font-size: 12px; line-height: 1;
    padding: 6px 8px; cursor: pointer; white-space: nowrap;
    transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.15s;
  }
  .nc-tools button.nc-quick { font-size: 16px; padding: 4px 5px; }
  .nc-tools button:hover, .nc-tools button:focus-visible { background: rgba(185,185,185, 0.22); transform: scale(1.12); }
  .nc-tools .nc-sep { width: 1px; height: 16px; background: rgba(235, 235, 235, 0.2); margin: 0 3px; }
  .message.nc-flash { animation: ncFlash 1.2s ease-out; }
  @keyframes ncFlash { 0% { box-shadow: 0 0 0 3px rgba(185,185,185, 0.7); } 100% { box-shadow: 0 0 0 3px rgba(185,185,185, 0); } }

  /* Reactions under the bubble. */
  .nc-reactions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .nc-reactions:empty { display: none; }
  .nc-reaction {
    display: inline-flex; align-items: center; gap: 4px;
    background: rgba(185,185,185, 0.14); color: #d8d8d8;
    border: 1px solid rgba(185,185,185, 0.45); border-radius: 999px;
    padding: 2px 10px; font: inherit; font-size: 15px; line-height: 1.5; cursor: pointer;
    animation: ncPop 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
    transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), background 0.15s;
  }
  .nc-reaction:hover { background: rgba(185,185,185, 0.28); transform: scale(1.06); }
  .nc-reaction small { font-size: 11px; opacity: 0.8; }
  @keyframes ncPop { from { transform: scale(0.4); opacity: 0; } to { transform: none; opacity: 1; } }

  /* A quoted reply, at the top of the bubble and above the message box while writing one. */
  .nc-quote {
    display: block; width: 100%; box-sizing: border-box; text-align: left;
    margin: 0 0 8px; padding: 6px 12px;
    background: rgba(185,185,185, 0.08); color: rgba(240,240,240,.72);
    border: none; border-left: 3px solid #b9b9b9; border-radius: 4px 14px 14px 4px;
    font: inherit; font-size: 12px; cursor: pointer;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .nc-quote b { color: #b9b9b9; font-weight: 600; margin-right: 6px; }
  #nc-replying {
    position: relative; z-index: 1;
    display: flex; align-items: center; gap: 10px;
    padding: 8px 24px 0;
    background: rgba(20, 23, 28, 0.4);
    backdrop-filter: blur(30px);
    font-size: 12px;
  }
  #nc-replying[hidden] { display: none; }
  #nc-replying .nc-quote { margin: 0; flex: 1 1 auto; min-width: 0; cursor: default; }
  #nc-replying button {
    background: rgba(242, 242, 242, 0.07); color: #f0f0f0;
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    min-width: 44px; min-height: 44px; cursor: pointer; font: inherit; flex: 0 0 auto;
  }

  /* Text of a user's own message keeps its line breaks; links are coral and underlined softly. */
  .message .nc-body { white-space: pre-wrap; }
  .message a.nc-link { color: #d8d8d8; text-decoration: underline; text-decoration-color: rgba(185,185,185, 0.5); text-underline-offset: 2px; overflow-wrap: anywhere; }
  .message a.nc-link:hover { color: #b9b9b9; }

  /* A date between the messages of two days. */
  .nc-day {
    align-self: center; font-size: 11px; letter-spacing: 0.04em;
    color: rgba(240,240,240,.62);
    padding: 4px 14px;
    background: rgba(242, 242, 242, 0.06);
    border: 1px solid rgba(235, 235, 235, 0.14); border-radius: 999px;
  }

  /* Read receipt and retry on your own messages. */
  .nc-receipt { margin-left: 8px; color: #b9b9b9; }
  .nc-receipt.failed { color: #ff9aa8; }
  .message:has(.nc-receipt.waiting) { opacity: 0.72; }
  .nc-retry {
    background: rgba(255, 154, 168, 0.12); color: #ff9aa8;
    border: 1px solid rgba(255, 154, 168, 0.45); border-radius: 999px;
    padding: 2px 10px; margin-left: 6px; font: inherit; font-size: 11px; cursor: pointer;
  }

  /* The typing bubble. */
  .thinking.nc-typing {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 14px 18px; font-style: normal; opacity: 1; animation: none;
    background: rgba(232, 234, 237, 0.05);
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 24px;
  }
  .thinking.nc-typing { gap: 9px; padding: 9px 16px 9px 10px; }
  .thinking.nc-typing { flex-wrap: wrap; }
  .nc-live { flex-basis: 100%; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
  .nc-live[hidden] { display: none; }
  /* While words come it is read like a message, so it gets a ground to stand on. */
  .thinking.nc-typing.nc-writing { background: rgba(30, 30, 30, 0.92); color: #f2f2f2; max-width: min(720px, 92%); }
  .thinking.nc-typing .nc-cmds { flex-basis: 100%; margin-top: 2px; padding-left: 4px; }
  .nc-typing i { width: 7px; height: 7px; border-radius: 50%; background: #b9b9b9; display: block; animation: ncDot 1.2s ease-in-out infinite; }
  .nc-typing i:nth-child(2) { animation-delay: 0.15s; }
  .nc-typing i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes ncDot { 0%, 60%, 100% { transform: translateY(0); opacity: 0.45; } 30% { transform: translateY(-5px); opacity: 1; } }

  /* Jump to the latest message, when you have scrolled up. */
  #nc-jump {
    position: absolute; right: 24px; bottom: 100%; margin-bottom: 12px; z-index: 2;
    background: rgba(185,185,185, 0.2); color: #d8d8d8;
    border: 1px solid rgba(185,185,185, 0.55); border-radius: 999px;
    min-height: 44px; padding: 0 16px; font: inherit; font-size: 13px; cursor: pointer;
    backdrop-filter: blur(20px);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
    animation: ncPop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  #nc-jump[hidden] { display: none; }

  /* Search: a bar under the header; messages that do not match are hidden while it is open. */
  #nc-search {
    position: relative; z-index: 1;
    display: flex; align-items: center; gap: 10px;
    padding: 10px 24px;
    border-bottom: 1px solid rgba(235, 235, 235, 0.2);
    background: rgba(20, 23, 28, 0.4);
    backdrop-filter: blur(30px);
    font-size: 12px;
  }
  #nc-search[hidden] { display: none; }
  #nc-search input {
    flex: 1 1 auto; min-width: 0;
    background: rgba(11, 13, 16, 0.5); color: #f0f0f0;
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    padding: 10px 16px; min-height: 44px; box-sizing: border-box; font: inherit; font-size: 14px; outline: none;
  }
  #nc-search input:focus { border-color: #b9b9b9; }
  #nc-search button {
    background: rgba(242, 242, 242, 0.07); color: #f0f0f0;
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    min-height: 44px; padding: 0 14px; font: inherit; cursor: pointer;
  }
  #nc-search output { white-space: nowrap; color: rgba(240,240,240,.62); }
  .nc-search-miss { display: none !important; }
  mark.nc-hit { background: rgba(185,185,185, 0.4); color: inherit; border-radius: 4px; padding: 0 1px; }

  /* A short note at the bottom with an Undo. */
  #nc-toast {
    position: fixed; left: 50%; bottom: 96px; z-index: 60; transform: translateX(-50%);
    display: flex; align-items: center; gap: 12px;
    padding: 6px 8px 6px 18px; max-width: calc(100vw - 32px); box-sizing: border-box;
    background: rgba(21, 21, 21, 0.92); color: #f0f0f0;
    border: 1px solid rgba(235, 235, 235, 0.2); border-radius: 999px;
    backdrop-filter: blur(20px); box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    font-size: 13px;
    animation: ncPop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  #nc-toast[hidden] { display: none; }
  /* On a short screen the note lies over buttons: taps go through it, except on a button of its own (Undo). */
  #nc-toast { pointer-events: none; }
  #nc-toast button { pointer-events: auto; }
  #nc-toast button {
    background: rgba(185,185,185, 0.16); color: #d8d8d8;
    border: 1px solid rgba(185,185,185, 0.5); border-radius: 999px;
    min-height: 44px; padding: 0 16px; font: inherit; cursor: pointer;
  }

${THINKING_ICON_CSS}
${COMMAND_ICON_CSS}

  @media (prefers-reduced-motion: reduce) {
    .nc-emoji-panel, .nc-reaction, #nc-jump, #nc-toast, .message.nc-flash, .nc-typing i { animation: none; }
    .nc-tools, .nc-emoji-cells button, .nc-reaction, .nc-emoji-btn { transition: none; }
  }
`;

/**
 * The page side. ncChat is shared by the chat page and the popup:
 *   ncChat.emojiButton(input, { onPick? }) -> a button that opens the picker and puts the pick at input's caret
 *   ncChat.openPicker(anchor, onPick) / ncChat.closePicker()
 *   ncChat.insertAtCaret(input, text)
 *   ncChat.linkify(el, text)            el gets text with http(s) links made clickable, built from text nodes
 *   ncChat.dayLabel(ms) / ncChat.fullTime(ms)
 *   ncChat.highlight(el, query)          wraps matches of query in <mark>, undone by ncChat.unhighlight(el)
 *   ncChat.toast(text, actionLabel, onAction)
 */
export const CHAT_KIT_CLIENT_JS = `
// The thinking icon (interface/thinking-icon.ts): ncThinkIcon(size) -> a fresh element.
var NC_THINK_SVG = ${JSON.stringify(thinkingIconSvg(26))};
function ncThinkIcon(size) {
  var box = document.createElement('span');
  box.innerHTML = NC_THINK_SVG;
  var svg = box.firstChild;
  if (size) { svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size)); }
  return svg;
}
${THINKING_SOLID_JS}
${COMMAND_ICON_JS}
// The run clock (models && skills/core/run-clock.ts): how long a job has run, rolling up from seconds to minutes,
// hours, days, weeks, months and years (ncSpan, the same as formatSpan there), and a guess of how much longer.
var NC_SPAN_UNITS = [['y', 31536000000], ['mo', 2592000000], ['w', 604800000], ['d', 86400000], ['h', 3600000], ['m', 60000], ['s', 1000]];
function ncSpan(ms, round) {
  if (!(ms >= 0) || !isFinite(ms)) ms = 0;
  if (ms < 60000) return Math.floor(ms / 1000) + 's';
  if (round === 'minutes') ms = Math.round(ms / 60000) * 60000;
  var i = 0; while (i < NC_SPAN_UNITS.length - 1 && ms < NC_SPAN_UNITS[i][1]) i++;
  var big = NC_SPAN_UNITS[i], n = Math.floor(ms / big[1]), next = NC_SPAN_UNITS[i + 1];
  if (!next || (round === 'minutes' && next[0] === 's')) return n + big[0];
  var r = Math.floor((ms - n * big[1]) / next[1]);
  if (r === 0 && round === 'minutes') return n + big[0];
  var pad = next[0] === 'm' || next[0] === 's' ? (r < 10 ? '0' + r : String(r)) : String(r);
  return n + big[0] + ' ' + pad + next[0];
}
function ncSpanWords(ms) {
  var names = { y: 'year', mo: 'month', w: 'week', d: 'day', h: 'hour', m: 'minute', s: 'second' };
  return ncSpan(ms).split(' ').map(function (p) { var m = /^(\\d+)([a-z]+)$/.exec(p); if (!m) return p; var n = Number(m[1]); return n + ' ' + names[m[2]] + (n === 1 ? '' : 's'); }).join(' ');
}
// ncRunTimer(sinceMs, { kind }) -> an element that reads "12m 04s · ~8m left": the time so far (ticking every second)
// and the server's guess of the time still to go (GET /api/run-clock, asked every 4 s). Nothing shows for the first
// 3 seconds. With since 0 it follows the oldest run of that kind going on now. el.stop() ends it.
// A chat reply with a time limit (core/open-model/pace.ts) shows the time left to the limit instead of the guess.
// With opts.editable (and ncReadTime on the page) a click on it lets the person type a new limit ("30s", "2m"; empty
// = no limit): POST /api/time-limit, and the AI shrinks or grows at its next piece to answer by then.
function ncRunTimer(since, opts) {
  opts = opts || {};
  var el = document.createElement('span');
  el.className = 'nc-run-time';
  var start = since || 0, guess = null, guessAt = 0, stopped = false, n = 0, inFlight = false, found = false;
  var limitLeft = null, limitAt = 0, editing = false;
  if (opts.editable) {
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.style.cursor = 'pointer';
    var edit = function (ev) {
      if (editing || stopped || typeof ncReadTime !== 'function') return;
      if (ev && ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev) ev.preventDefault();
      editing = true;
      el.textContent = '';
      var box = document.createElement('input');
      box.type = 'text'; box.size = 8; box.className = 'nc-limit-edit';
      box.placeholder = 'e.g. 30s';
      box.setAttribute('aria-label', 'Time limit for this answer, from now (for example 30s or 2m). Empty for no limit.');
      if (limitLeft !== null) box.value = ncSpan(Math.max(0, limitLeft - (Date.now() - limitAt)));
      el.appendChild(box);
      box.focus(); box.select();
      var done = false;
      var finish = function (send) {
        if (done) return; done = true;
        var text = box.value.trim(), ms = text ? ncReadTime(text) : null;
        editing = false;
        if (send && (ms !== null || !text)) {
          fetch('/api/time-limit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ms: ms }) })
            .then(function (r) { return r.json(); }).then(function (d) {
              if (d && d.ok) { limitLeft = d.limitLeftMs; limitAt = Date.now(); }
              else if (d && d.error) el.title = d.error;
              draw();
            }).catch(function () {});
        }
        draw();
      };
      box.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
      box.addEventListener('blur', function () { finish(true); });
      box.addEventListener('click', function (e) { e.stopPropagation(); });
    };
    el.addEventListener('click', edit);
    el.addEventListener('keydown', edit);
  }
  function draw() {
    if (stopped || editing) return;
    if (!el.isConnected && el.dataset.seen) { el.stop(); return; }
    if (el.isConnected) el.dataset.seen = '1';
    if (!start) { el.textContent = ''; return; }
    var t = Date.now() - start;
    if (t < 3000) { el.textContent = ''; el.title = ''; return; }
    var text = ncSpan(t), tip = 'Running for ' + ncSpanWords(t) + '.';
    if (limitLeft !== null) {
      var toLimit = limitLeft - (Date.now() - limitAt);
      text += toLimit > 0 ? ' \u00b7 ' + ncSpan(toLimit) + ' to your limit' : ' \u00b7 at your limit';
      tip += ' It must answer within your time limit: ' + ncSpanWords(Math.max(0, toLimit)) + ' left. It runs as much of itself as fits.';
    } else if (guess && t >= 5000) {
      var left = guess.remainingMs - (Date.now() - guessAt);
      if (left > 0) text += ' \u00b7 ~' + ncSpan(left, 'minutes') + ' left';
      else text += ' \u00b7 taking longer than guessed';
      tip += ' Time left, guessed ' + (guess.basis === 'history' ? 'from ' + guess.n + ' past run' + (guess.n === 1 ? '' : 's') + ' like it' : 'with too few past runs (about as long again)') +
        ': most likely ' + ncSpanWords(Math.max(0, left)) + ', likely between ' + ncSpan(guess.lowMs, 'minutes') + ' and ' + ncSpan(guess.highMs, 'minutes') + '.';
    }
    if (opts.editable) tip += ' Click to ' + (limitLeft !== null ? 'change the time limit.' : 'give it a time limit.');
    el.textContent = text; el.title = tip;
    el.setAttribute('aria-label', tip);
  }
  function ask() {
    if (stopped || inFlight) return;
    inFlight = true;
    var q = '/api/run-clock?' + (opts.kind ? 'kind=' + encodeURIComponent(opts.kind) + '&' : '') + (since ? 'since=' + since : '');
    fetch(q).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (stopped || !d || !d.runs) return;
      if (opts.kind === 'chat' && 'limitLeftMs' in d) { limitLeft = d.limitLeftMs; limitAt = Date.now(); }
      var run = d.runs.length ? d.runs[0] : null;
      if (!run) { if (!since) { start = 0; guess = null; } if (found && opts.onEnd) opts.onEnd(); return; }
      found = true;
      // The server's own count of time so far, on this machine's clock.
      start = Date.now() - run.elapsedMs;
      guess = run.guess; guessAt = Date.now();
      if (opts.onRun) opts.onRun(run);
      draw();
    }).catch(function () {}).then(function () { inFlight = false; });
  }
  var tick = setInterval(function () { draw(); if (++n % 4 === 1) ask(); }, 1000);
  el.stop = function () { stopped = true; clearInterval(tick); };
  draw(); ask();
  return el;
}
// The commands the AI runs while it thinks (agent tools like bash, read_file, web_search, and plugin commands),
// played into the thinking pop-up as they happen: ncThinkCommands(sinceMs) -> an element; el.stop() ends the
// asking. It asks GET /api/bun-commands?since= (core/bun-commands.ts) every 0.8 s while it is on the page. The
// running command shimmers with its seconds; finished ones show ok/failed and how long they took. Text only.
function ncThinkCommands(since, opts) {
  opts = opts || {};
  var MAX = opts.max || 5;
  var outer = document.createElement('div');
  outer.className = 'nc-cmds' + (opts.cursor === false ? '' : ' has-cursor');
  outer.setAttribute('aria-live', 'polite');
  var box = document.createElement('div');
  box.className = 'nc-cmds-list';
  outer.appendChild(box);
  // The thinking icon rolls down the lines: it bobs on the next line, shoots along each new command's line as the
  // line is drawn, then bobs again and moves on (ncRollCursor). Command by command, never letter by letter.
  var cursor = opts.cursor === false ? null : ncRollCursor(outer, { level: opts.level });
  var rows = {}, stopped = false, timer = 0, inFlight = false;
  function short(t, n) { t = String(t || ''); if (t === '{}' || t === '""') return ''; return t.length > n ? t.slice(0, n - 1) + '\u2026' : t; }
  // What the command was given, as a person would say it: {"path":"a.ts"} -> a.ts, {"command":"npm test"} -> npm test.
  function said(t) {
    var v; try { v = JSON.parse(t); } catch (e) { return String(t || ''); }
    if (v === null || typeof v !== 'object') return String(v);
    var parts = [];
    Object.keys(v).forEach(function (k) { var x = v[k]; if (typeof x === 'string' || typeof x === 'number') parts.push(String(x).replace(/\\s+/g, ' ')); });
    return parts.length ? parts.join(' \u00b7 ') : String(t);
  }
  function secs(ms) { return ms >= 60000 ? ncSpan(ms) : ms >= 10000 ? Math.round(ms / 1000) + 's' : ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : ms + ' ms'; }
  function row(key, c, running) {
    var r = rows[key];
    if (!r) {
      r = document.createElement('div');
      r.className = 'nc-cmd';
      var icon = document.createElement('span'); icon.className = 'nc-cmd-icon'; icon.setAttribute('aria-hidden', 'true');
      var name = document.createElement('span'); name.className = 'nc-cmd-name';
      var input = document.createElement('span'); input.className = 'nc-cmd-input';
      var state = document.createElement('span'); state.className = 'nc-cmd-state';
      r.appendChild(icon); r.appendChild(name); r.appendChild(input); r.appendChild(state);
      rows[key] = r;
    }
    var k = r.children;
    // Its drawn icon (interface/command-icons.ts), redrawn only when the command's picture changes.
    var gk = c.glyph ? c.glyph.base + '/' + (c.glyph.badge || '') : '';
    if (gk && k[0].dataset.g !== gk) { k[0].textContent = ''; k[0].appendChild(ncCmdIcon(c.glyph, 15)); k[0].dataset.g = gk; }
    else if (!gk) k[0].textContent = c.icon || '\u276f';
    k[1].textContent = (c.plugin && c.plugin !== 'agent' ? c.plugin + '/' : '') + c.command;
    k[2].textContent = short(said(c.input), 70);
    r.title = (c.plugin || 'agent') + '/' + c.command + (c.input ? ' ' + short(c.input, 400) : '');
    r.classList.toggle('is-running', !!running);
    r.classList.toggle('is-failed', !running && c.ok === false);
    k[3].textContent = running ? secs(Math.max(0, Date.now() - c.at)) : (c.ok === false ? 'failed' : '\u2713') + (typeof c.ms === 'number' ? ' ' + secs(c.ms) : '');
    return r;
  }
  function look() {
    if (stopped || inFlight) return;
    if (!outer.isConnected && outer.dataset.seen) { outer.stop(); return; }
    inFlight = true;
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var cut = setTimeout(function () { if (ctl) ctl.abort(); }, 2500);
    fetch('/api/bun-commands?n=64&since=' + since, ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (stopped || !d) return;
        if (outer.isConnected) outer.dataset.seen = '1';
        var list = [];
        // One line per command, kept by its number from start to finish, so the line is drawn once (command by command).
        (d.commands || []).forEach(function (c, i) { list.push({ key: typeof c.id === 'number' ? 'c' + c.id : 'd' + c.at + ':' + c.command + ':' + i, c: c, running: false, at: c.at - (c.ms || 0) }); });
        (d.running || []).forEach(function (c) { list.push({ key: 'c' + c.id, c: c, running: true, at: c.at }); });
        list.sort(function (a, b) { return a.at - b.at; });
        // Rows already shown stay put (so they do not slide in again); a running row that has just finished is
        // swapped for its done row in the same place.
        // The running ones always show; the newest finished ones fill the rest.
        var live = list.filter(function (x) { return x.running; });
        var done = list.filter(function (x) { return !x.running; }).slice(-Math.max(0, MAX - live.length));
        var keep = done.concat(live).sort(function (a, b) { return a.at - b.at; }).slice(-MAX), want = {};
        keep.forEach(function (x) { want[x.key] = 1; });
        Object.keys(rows).forEach(function (k) { if (!want[k]) { if (rows[k].parentNode === box) box.removeChild(rows[k]); delete rows[k]; } });
        keep.forEach(function (x, i) {
          var fresh = !rows[x.key];
          var el = row(x.key, x.c, x.running);
          el.classList.toggle('is-old', !x.running && i < keep.length - 2);
          if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
          if (fresh && cursor) cursor.play(el);
        });
        if (cursor) cursor.settle();
        outer.classList.toggle('is-empty', !keep.length);
        if (opts.onChange) opts.onChange(keep.length);
      })
      .catch(function () { /* the next look tries again */ })
      .then(function () { clearTimeout(cut); inFlight = false; });
  }
  outer.stop = function () { stopped = true; clearInterval(timer); if (cursor) cursor.stop(); };
  timer = setInterval(look, 800);
  setTimeout(look, 150);
  return outer;
}
// The rolling thinking icon (owner, Dec 19: "the thinking icon rolls along for each command... it would bob at a line,
// shoot out, do the line for the command, and then bob, and then move to the next one. No texting word by word,
// letter by letter, just command by command"). ncRollCursor(host, { level }) puts a small thinking solid in host
// (which holds the lines): cursor.play(lineEl) queues a line, which stays hidden until its turn; then the icon goes to
// that line, shoots along it while the whole line is drawn in behind it, comes back and moves on. With nothing to
// draw it bobs on the next empty line. Lines are drawn one at a time; a long backlog is drawn at once but for the
// last few (opts.backlog, 4), so the icon never falls behind. opts.shoot and opts.hop are how long one line and the
// step to the next take (ms), and opts.onLine(line) is told as the icon starts on a line. cursor.settle() re-parks it after the lines move; cursor.stop() ends it.
function ncRollCursor(host, opts) {
  opts = opts || {};
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur = document.createElement('span');
  cur.className = 'nc-roll-cursor is-bob';
  cur.setAttribute('aria-hidden', 'true');
  cur.appendChild(ncThinkSolid(typeof opts.level === 'number' ? opts.level : 9, opts.size || 14));
  host.appendChild(cur);
  var queue = [], busy = false, stopped = false, timers = [];
  var backlog = opts.backlog || 4, shoot = opts.shoot || 430, hop = opts.hop || 200;
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function show(line) { line.classList.remove('nc-line-wait'); }
  // Where a line's first text row is, inside host (lines can sit in a scrolled box inside host).
  function spot(line) {
    var h = host.getBoundingClientRect(), r = line.getBoundingClientRect();
    return { top: r.top - h.top + host.scrollTop + Math.min(r.height / 2, 9), left: r.left - h.left + host.scrollLeft, width: r.width };
  }
  function lastLine() {
    var all = host.querySelectorAll('.nc-line');
    for (var i = all.length - 1; i >= 0; i--) if (!all[i].classList.contains('nc-line-wait') && all[i].isConnected) return all[i];
    return null;
  }
  function park() {
    if (stopped) return;
    var last = lastLine();
    var top = 9;
    if (last) { var r = last.getBoundingClientRect(), h = host.getBoundingClientRect(); top = r.bottom - h.top + host.scrollTop + 9; }
    cur.classList.add('is-bob'); cur.classList.remove('is-shoot');
    cur.style.top = top + 'px'; cur.style.left = '0px';
  }
  function next() {
    if (stopped) return;
    if (busy) return;
    while (queue.length > backlog) show(queue.shift()); // a backlog: draw all but the last few at once
    var line = queue.shift();
    if (!line) { park(); return; }
    if (!line.isConnected || still || !host.offsetParent) { show(line); next(); return; }
    busy = true;
    if (opts.onLine) opts.onLine(line);
    var s = spot(line);
    cur.classList.remove('is-bob');
    cur.style.top = s.top + 'px'; cur.style.left = '0px';
    later(function () {
      show(line);
      line.classList.add('nc-line-draw');
      cur.classList.add('is-shoot');
      cur.style.left = Math.max(0, s.left + s.width - 14) + 'px';
      later(function () {
        line.classList.remove('nc-line-draw');
        cur.classList.remove('is-shoot');
        busy = false;
        next();
      }, shoot);
    }, hop);
  }
  return {
    element: cur,
    play: function (line) { line.classList.add('nc-line', 'nc-line-wait'); queue.push(line); next(); },
    settle: function () { if (!busy && !queue.length) park(); },
    idle: function () { return !busy && !queue.length; },
    stop: function () { stopped = true; timers.forEach(clearTimeout); queue.forEach(show); queue = []; if (cur.parentNode) cur.parentNode.removeChild(cur); },
  };
}
// The rolling thinking view: ncThinkingRoll(opts) -> a <details> element that rolls in what the AI is doing as it does
// it (GET /api/thinking/stream, Server-Sent Events from core/thinking-stream.ts): command neurons firing and the
// commands they issue, Bun commands, zip archives and Zip I/O chunks as they are BEFORE compression, Kimi's bytes in
// and out, RSI harness stages. Open while it runs, auto-scrolling unless you scroll up; el.stop() closes the stream.
// opts: { since: ms (only events from then on), open: bool, full: bool (full-height page), max: rows kept }.
function ncThinkingRoll(opts) {
  opts = opts || {};
  var MAX = opts.max || 300, since = opts.since || 0, count = 0;
  var box = document.createElement('details');
  box.className = 'nc-roll' + (opts.full ? ' is-full' : '');
  if (opts.open !== false) box.open = true;
  var sum = document.createElement('summary');
  sum.textContent = 'Thinking';
  var body = document.createElement('div');
  body.className = 'nc-roll-body';
  body.setAttribute('aria-live', 'polite');
  box.appendChild(sum); box.appendChild(body);
  // The thinking icon rolls down the lines as they come in, one command at a time (ncRollCursor).
  var cursor = opts.cursor === false ? null : ncRollCursor(body, { level: opts.level });
  if (cursor) body.classList.add('has-cursor');
  var pinned = true;
  body.addEventListener('scroll', function () { pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24; });
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function add(e) {
    if (!e || (since && e.at < since - 1000)) return;
    count++;
    var row = document.createElement('div');
    row.className = 'nc-roll-ev k-' + e.kind + (e.data && (e.data.state === 'failed' || e.data.ok === false) ? ' is-failed' : '');
    var d = new Date(e.at);
    var t = document.createElement('span'); t.className = 't'; t.textContent = two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
    var k = document.createElement('span'); k.className = 'k'; k.textContent = e.kind;
    var x = document.createElement('span'); x.textContent = e.title;
    row.appendChild(t); row.appendChild(k); row.appendChild(x);
    if (e.detail) { var pre = document.createElement('pre'); pre.textContent = e.detail; row.appendChild(pre); }
    body.appendChild(row);
    if (cursor) cursor.play(row);
    while (body.querySelectorAll('.nc-roll-ev').length > MAX) body.removeChild(body.querySelector('.nc-roll-ev'));
    sum.textContent = 'Thinking \u00b7 ' + count + ' step' + (count === 1 ? '' : 's') + ' \u00b7 ' + e.title.slice(0, 60);
    if (pinned) body.scrollTop = body.scrollHeight;
  }
  var es = null, poll = 0, lastSeq = 0, stopped = false;
  function take(e) { if (e.seq > lastSeq) { lastSeq = e.seq; add(e); } }
  function startPoll() {
    if (poll || stopped) return;
    poll = setInterval(function () {
      fetch('/api/thinking/events?since=' + lastSeq).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && d.events) d.events.forEach(take); }).catch(function () {});
    }, 1000);
  }
  if (typeof EventSource === 'function') {
    es = new EventSource('/api/thinking/stream');
    es.onmessage = function (m) { try { take(JSON.parse(m.data)); } catch (err) { /* skip a torn event */ } };
    es.onerror = function () { if (es && es.readyState === 2) { es = null; startPoll(); } };
  } else startPoll();
  box.stop = function () { stopped = true; if (es) es.close(); es = null; clearInterval(poll); if (cursor) cursor.stop(); box.open = false; };
  return box;
}
// The words of a reply while they are written (GET /api/chat/live), in el. Returns how to stop. A page that cannot stream
// shows the reply when it is done, as before.
function ncLiveReply(turn, el, onChange) {
  if (typeof EventSource !== 'function') return function () {};
  var es = new EventSource('/api/chat/live?turn=' + encodeURIComponent(turn));
  es.onmessage = function (m) {
    var d; try { d = JSON.parse(m.data); } catch (err) { return; }
    if (d.over) { es.close(); return; }
    el.textContent = d.text; el.hidden = !d.text;
    if (onChange) onChange(d.text);
  };
  return function () { es.close(); };
}
var ncChat = (function () {
  var CATS = ${JSON.stringify(EMOJI_CATEGORIES)};
  var QUICK = ${JSON.stringify(QUICK_REACTIONS)};
  var RECENT_MAX = ${EMOJI_RECENT_MAX};
  var RECENT_KEY = 'nc_emoji_recent';

  function recent() {
    try { var r = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(r) ? r.filter(function (x) { return typeof x === 'string'; }).slice(0, RECENT_MAX) : []; }
    catch (e) { return []; }
  }
  function remember(emoji) {
    var r = recent().filter(function (x) { return x !== emoji; });
    r.unshift(emoji);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(r.slice(0, RECENT_MAX))); } catch (e) { /* not kept */ }
  }
  var NAMES = {};
  CATS.forEach(function (c) { c.items.forEach(function (it) { NAMES[it[0]] = it[1]; }); });

  function insertAtCaret(input, text) {
    var start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    var at = start + text.length;
    try { input.setSelectionRange(at, at); } catch (e) { /* some inputs have no caret */ }
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // One picker panel for the page, moved to whichever button opened it.
  var panel = null, grid, search, tabs, onPickNow = null, anchorNow = null;
  function cell(emoji, into) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = emoji;
    b.title = NAMES[emoji] ? NAMES[emoji].split(' ')[0] : emoji;
    b.setAttribute('aria-label', NAMES[emoji] ? NAMES[emoji].split(' ')[0] : emoji);
    b.onclick = function () { pick(emoji); };
    into.appendChild(b);
  }
  function section(id, label, list) {
    var h = document.createElement('h5');
    h.id = 'nc-emoji-' + id;
    h.textContent = label;
    var cells = document.createElement('div');
    cells.className = 'nc-emoji-cells';
    list.forEach(function (e) { cell(e, cells); });
    grid.appendChild(h);
    grid.appendChild(cells);
  }
  function fill(query) {
    grid.textContent = '';
    var q = (query || '').trim().toLowerCase();
    if (q) {
      var hits = [];
      CATS.forEach(function (c) { c.items.forEach(function (it) { if (it[1].indexOf(q) >= 0 || it[0] === q) hits.push(it[0]); }); });
      if (!hits.length) {
        var none = document.createElement('div');
        none.className = 'nc-emoji-none';
        none.textContent = 'No emoji for "' + query.trim() + '"';
        grid.appendChild(none);
        return;
      }
      section('results', 'Results', hits);
      return;
    }
    var r = recent();
    if (r.length) section('recent', 'Recently used', r);
    CATS.forEach(function (c) { section(c.id, c.label, c.items.map(function (it) { return it[0]; })); });
  }
  function build() {
    panel = document.createElement('div');
    panel.className = 'nc-emoji-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Emoji');
    search = document.createElement('input');
    search.className = 'nc-emoji-search';
    search.type = 'search';
    search.placeholder = 'Search emoji';
    search.setAttribute('aria-label', 'Search emoji');
    search.autocomplete = 'off';
    search.addEventListener('input', function () { fill(search.value); });
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var first = grid.querySelector('.nc-emoji-cells button');
        if (first) first.click();
      }
    });
    tabs = document.createElement('div');
    tabs.className = 'nc-emoji-tabs';
    tabs.setAttribute('role', 'tablist');
    [{ id: 'recent', icon: '🕘', label: 'Recently used' }].concat(CATS).forEach(function (c) {
      var t = document.createElement('button');
      t.type = 'button';
      t.textContent = c.icon;
      t.title = c.label;
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-label', c.label);
      t.onclick = function () {
        if (search.value) { search.value = ''; fill(''); }
        var h = document.getElementById('nc-emoji-' + c.id);
        if (h) grid.scrollTop = h.offsetTop - grid.offsetTop;
        Array.prototype.forEach.call(tabs.children, function (x) { x.setAttribute('aria-selected', String(x === t)); });
      };
      tabs.appendChild(t);
    });
    grid = document.createElement('div');
    grid.className = 'nc-emoji-grid';
    panel.appendChild(search);
    panel.appendChild(tabs);
    panel.appendChild(grid);
    // Escape closes the picker only, not whatever the page does with Escape (the popup closes itself on it).
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePicker(true); }
    });
    document.addEventListener('pointerdown', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && !(anchorNow && anchorNow.contains(e.target))) closePicker(false);
    });
    window.addEventListener('resize', function () { if (!panel.hidden) place(); });
    document.body.appendChild(panel);
  }
  function place() {
    var w = Math.min(340, innerWidth - 16), h = Math.min(330, innerHeight - 16);
    panel.style.width = w + 'px';
    panel.style.height = h + 'px';
    var r = anchorNow.getBoundingClientRect();
    var left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    var top = r.top - h - 10;
    if (top < 8) top = Math.min(r.bottom + 10, innerHeight - h - 8);
    if (top < 8) top = 8;
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }
  function pick(emoji) {
    remember(emoji);
    var cb = onPickNow;
    // A reaction is one pick; text can take several in a row, so the picker stays open for it.
    if (cb && cb.once) closePicker(false);
    if (cb) cb(emoji);
  }
  function openPicker(anchor, onPick, once) {
    if (!panel) build();
    if (anchorNow && anchorNow !== anchor) anchorNow.setAttribute('aria-expanded', 'false');
    anchorNow = anchor;
    onPickNow = onPick;
    if (onPickNow) onPickNow.once = !!once;
    search.value = '';
    fill('');
    panel.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    place();
    grid.scrollTop = 0;
    // A phone would pop its keyboard over the grid, so focus the search box only where there is a real pointer.
    if (matchMedia('(pointer: fine)').matches) search.focus();
  }
  function closePicker(refocus) {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (anchorNow) {
      anchorNow.setAttribute('aria-expanded', 'false');
      if (refocus) anchorNow.focus();
    }
    anchorNow = null;
    onPickNow = null;
  }
  function isOpen() { return !!panel && !panel.hidden; }

  function emojiButton(input, opts) {
    opts = opts || {};
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'nc-emoji-btn';
    b.textContent = '🙂';
    b.title = 'Emoji';
    b.setAttribute('aria-label', 'Add an emoji');
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false');
    b.onclick = function () {
      if (isOpen() && anchorNow === b) { closePicker(false); input.focus(); return; }
      openPicker(b, function (emoji) {
        insertAtCaret(input, emoji);
        if (opts.onPick) opts.onPick(emoji);
      });
    };
    return b;
  }

  // Links: http and https only, built from text nodes so nothing in the message is read as markup.
  var URL_RE = /https?:\\/\\/[^\\s<>"']+/g;
  function linkify(el, text) {
    el.textContent = '';
    var last = 0, m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) {
      var url = m[0].replace(/[.,!?;:)\\]]+$/, '');
      if (!url) continue;
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.className = 'nc-link';
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = url;
      el.appendChild(a);
      last = m.index + url.length;
      URL_RE.lastIndex = last;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  }
  function hasLink(text) { URL_RE.lastIndex = 0; return URL_RE.test(text || ''); }

  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function dayLabel(ms) {
    var d = new Date(ms), now = new Date();
    if (sameDay(d, now)) return 'Today';
    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (sameDay(d, y)) return 'Yesterday';
    var o = { weekday: 'short', month: 'short', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) o.year = 'numeric';
    return d.toLocaleDateString(undefined, o);
  }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function fullTime(ms) { return new Date(ms).toLocaleString(); }

  // Search highlighting: wraps each match in a <mark>, text nodes only, and puts the text back on unhighlight.
  function unhighlight(el) {
    var marks = el.querySelectorAll('mark.nc-hit');
    Array.prototype.forEach.call(marks, function (m) { m.replaceWith(document.createTextNode(m.textContent)); });
    el.normalize();
  }
  function highlight(el, query) {
    unhighlight(el);
    var q = query.toLowerCase();
    if (!q) return;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], n;
    while ((n = walker.nextNode())) {
      if (n.parentNode && n.parentNode.closest && n.parentNode.closest('button, .nc-tools, textarea')) continue;
      nodes.push(n);
    }
    nodes.forEach(function (node) {
      var t = node.nodeValue, lower = t.toLowerCase(), at = lower.indexOf(q);
      if (at < 0) return;
      var frag = document.createDocumentFragment(), from = 0;
      while (at >= 0) {
        if (at > from) frag.appendChild(document.createTextNode(t.slice(from, at)));
        var m = document.createElement('mark');
        m.className = 'nc-hit';
        m.textContent = t.slice(at, at + q.length);
        frag.appendChild(m);
        from = at + q.length;
        at = lower.indexOf(q, from);
      }
      if (from < t.length) frag.appendChild(document.createTextNode(t.slice(from)));
      node.parentNode.replaceChild(frag, node);
    });
  }

  var toastEl = null, toastTimer = 0;
  function toast(text, actionLabel, onAction) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'nc-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.hidden = true;
      document.body.appendChild(toastEl);
    }
    clearTimeout(toastTimer);
    toastEl.textContent = '';
    var span = document.createElement('span');
    span.textContent = text;
    toastEl.appendChild(span);
    if (actionLabel) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = actionLabel;
      b.onclick = function () { toastEl.hidden = true; clearTimeout(toastTimer); if (onAction) onAction(); };
      toastEl.appendChild(b);
    }
    toastEl.hidden = false;
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 6000);
  }

  return {
    quick: QUICK, emojiButton: emojiButton, openPicker: openPicker, closePicker: closePicker, isOpen: isOpen,
    insertAtCaret: insertAtCaret, linkify: linkify, hasLink: hasLink,
    dayLabel: dayLabel, dayKey: dayKey, fullTime: fullTime,
    highlight: highlight, unhighlight: unhighlight, toast: toast, recent: recent
  };
})();
`;
