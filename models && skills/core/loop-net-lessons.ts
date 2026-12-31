/**
 * Lessons for the loop network (loop-net.ts): small documents, jobs in them, and at every step the one command that comes
 * next with the place of its words in the job. Every job is carried out for real on the document, so every lesson is a
 * moment a loop can really be in. The documents are made of phrases from the texts it is given (this repository's own
 * wiki), so the words are many and the network has to learn where a word stands, not which word it is.
 *
 * The wordings kept out for scoring are those of open-model/loop-neurons-data.ts; none of them is used here.
 */
import { DOCUMENT_COMMANDS, SharedDocument, type LoopView } from "./command-loop.js";
import { LOOP_WORDS, UNSURE, loopBytes, type LoopLesson } from "./loop-net.js";
import type { LoopJob } from "./open-model/loop-neurons-data.js";

type Random = () => number;
const one = <T>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];

/** Lists of words that mean the same in a wording. */
const LISTS: Record<string, string[]> = {
  LINE: ["{w}", "the {w} line", "the line about {w}", "the line with {w}", "the line that says {w}", "the line that has {w} in it", "the line containing {w}", "the one about {w}", "the {w} entry", "the {w} item", "the row with {w}", "the {w} one", "the line for {w}", "the {w} row", "the bit about {w}", "the part about {w}", "the {w} part", "the line where it says {w}", "the line which has {w}", "the {w} thing", "that {w} line", "my {w} line"],
  THAT: ["the {w} line", "the line about {w}", "the line with {w}", "the {w} entry", "the one about {w}", "the {w} item", "the bit about {w}", "the {w} one", "the row with {w}", "the line that says {w}", "the {w} part"],
  NEW: ["{t}", "{t}", "{t}", "{t}", "the line {t}", "a line {t}", "a new line {t}", "a line that says {t}", "a line saying {t}", "the words {t}", "the text {t}", "the item {t}", "a line with {t}"],
  DEL: ["delete", "remove", "erase", "take out", "throw out", "throw away", "get rid of", "cut", "cut out", "cross out", "cross off", "wipe", "wipe out", "scratch", "clear", "clear out", "strike", "discard", "eliminate", "lose", "trash", "ditch", "leave out", "dump", "chuck", "bin", "toss", "toss out", "rub out", "strike out", "omit", "exclude", "delete out", "do away with", "tear out", "pull out", "scrub", "zap", "blank out", "scratch out", "cancel", "kick out"],
  ADD: ["add", "add", "add", "write", "put", "put", "place", "enter", "include", "stick", "note", "jot down", "set", "insert", "type", "write down", "pop", "append", "attach", "drop in", "add in", "put in", "stick in", "throw in", "log", "record", "list"],
  CHANGE: ["change", "replace", "swap", "switch", "convert", "update", "correct", "alter", "modify", "exchange", "trade", "substitute", "fix", "revise", "adjust", "amend", "transform", "edit"],
  BELOW: ["below", "under", "after", "underneath", "just below", "right after", "right below", "right under", "just after", "just under", "on the line after", "on the line below", "on the line under", "one line below", "immediately after", "beneath", "directly below", "directly under", "straight after"],
  ABOVE: ["above", "over", "before", "just above", "right before", "right above", "just before", "on the line before", "on the line above", "one line above", "immediately before", "directly above", "directly over", "straight before", "on top of", "in front of the line"],
  END: ["at the end", "at the bottom", "as the last line", "as the final line", "at the very end", "to the end", "to the bottom", "to the list", "to my list", "to the document", "to it", "at the end of the list", "at the bottom of the document", "on the last line", "down at the bottom", "as the last one", "as the last item", "at the end of the document", "in there", "as well", "too", "to the end of the list", "onto the end", "below everything else", "after everything else"],
  START: ["at the start", "at the top", "as the first line", "at the very top", "at the beginning", "at the start of the list", "on the first line", "to the top", "to the start", "to the beginning", "as the first one", "as the first item", "at the top of the document", "at the beginning of the list", "in first place", "up at the top", "above everything else", "before everything else", "as the opening line"],
  GO: ["go", "move", "move the cursor", "scroll", "walk", "hop", "skip", "shift", "head", "travel", "slide", "bump", "nudge", "run", "advance", "bring the cursor", "move me", "go on", "get", "push the cursor", "let's go", "jump"],
  GET: ["go to", "move to", "go back to", "head to", "scroll to", "return to", "skip to", "get to", "jump to", "bring me to", "put me at", "put the cursor at", "move the cursor to", "go straight to", "let's go to", "to", "place the cursor at", "come to", "send me to", "scroll all the way to", "go all the way to"],
  TOP: ["the top", "the first line", "the start", "the beginning", "the beginning of the document", "the start of the document", "the top of the document", "line one", "the top line", "the very top", "the very start", "the very beginning", "the top of the list", "the start of the list", "the first one", "the first item"],
  BOTTOM: ["the bottom", "the last line", "the end", "the end of the document", "the bottom of the document", "the final line", "the bottom line", "the very bottom", "the very end", "the bottom of the list", "the end of the list", "the last one", "the last item"],
  READ: ["read", "read me", "read out", "read back", "read aloud", "tell me", "show me", "show", "give me", "say", "quote", "repeat", "recite", "print", "display", "let me see", "let me know", "pull up", "I want to see", "I want to hear", "report"],
};
/** One of the ways a wording can be said: `<NAME>` is any of a list above, `(a|b|)` any of the ones in it. */
function sayOne(r: Random, form: string): string {
  return form.replace(/<([A-Z]+)>/g, (_m, name: string) => one(r, LISTS[name])).replace(/\(([^()]*)\)/g, (_m, some: string) => one(r, some.split("|"))).replace(/ {2,}/g, " ").trim();
}

/**
 * {w} words on a line, {t} a new line, {a} and {b} old and new words, {x} words to put in, {n} lines, {k} words to go.
 * One wording is picked first and then its words, so a short everyday wording comes up as often as one with many variants.
 */
const SAY: Record<string, string[]> = {
  delete: [
    "<DEL> <LINE>.", "<DEL> <LINE>.", "<DEL> <LINE>.", "<DEL> <LINE> from the (list|document|file|page|text).", "<LINE> (can|has to|must|should|needs to) go.", "<LINE> (can|has to|must|should|needs to) be (deleted|removed|taken out|cut|thrown out|cleared).", "I (no longer|don't) (want|need) <LINE>(| any more| anymore).",
    "We don't need <LINE> any more.", "(Take|Throw|Cut|Strike|Cross|Leave|Rub) <LINE> out.", "(Take|Cross|Scratch|Strike|Get|Wipe) <LINE> off (the list|the page|my list|this list|there|here).", "Throw <LINE> away.", "Take <LINE> away.", "We don't need {w} any more, (delete|remove) (that line|it).",
    "Find {w} and (delete|remove|cut) (that line|it).", "(I've done|I finished|I'm done with|I'm finished with|I have finished|I have) {w}, (remove|delete|cross|take) it(| off| out).", "{w} is (finished|over|not needed|not needed any more|wrong), (remove|delete|cut) it.", "(Look for|Search for) {w} and (delete|remove) the line.",
    "(There should be no|There shouldn't be a|I don't want to see a|I don't want a) line (about|with) {w}.", "Without <THAT>, please.", "Is there a line (with|about) {w}? (Delete|Remove) it.", "(Delete|Remove|Cut) (the whole line|the entire line|the line|any line|the one) (about|with|that has|where it says) {w}.",
    "<THAT> is not needed.", "<THAT> doesn't belong (here|there).", "<THAT> is (old|wrong|a mistake), (get rid of|delete|remove) it.", "Make <THAT> (disappear|go away).", "(Stop listing|Don't list) {w}.", "{w}: (delete|remove).", "Not {w} any more.", "Let's (delete|remove|lose|cut|get rid of) <LINE>.",
  ],
  replace: [
    "<CHANGE> {a} (to|with|by|for|into) {b}.", "<CHANGE> {a} (to|with|by|for|into) {b}.", "<CHANGE> the word {a} (to|with|for|into) {b}.", "Make {a} (into|say|be) {b}.", "Rename {a} (to|as) {b}.", "It should say {b} (and not|instead of|rather than|not) {a}.", "(Write|Use|Put|Say|Have) {b} (instead of|in place of|rather than|where it says) {a}.",
    "{a} is (wrong|not right|incorrect), it (must|should|has to|needs to) (be|say) {b}.", "{a} (should|must|has to|needs to|ought to) (be|become|say|read) {b}.", "Not {a} but {b}.", "Edit {a} so it says {b}.", "{b} instead of {a}(|, please).", "Say {b} where it now says {a}.", "(Take|Pull) {a} out and (write|put in|use) {b}.",
    "(Find|Look for) {a} and (make it|change it to|replace it with|turn it to) {b}.", "I (wrote|typed|put|said) {a} but (it should be|I want|I need) {b}.", "(Correct|Fix) {a}, it (is|should be) {b}.", "{a} is now {b}.", "Instead of {a}, (write|say|put|use) {b}.", "(Delete|Remove) {a} and (write|put|type) {b} (in its place|instead).",
    "Let's (say|call it|use|write) {b} (instead of|not) {a}.", "The word {a} (should be|must be|becomes) {b}.", "(Every|Any) {a} (should be|becomes) {b}.", "I want {b} (instead of|in place of|rather than|where it says) {a}.", "It says {a}, (make it|it should be|change it to) {b}.", "{a} was (a typo|a mistake|wrong), (write|use|put) {b}.", "Put {b} where {a} is.", "Have it say {b} (instead of|not) {a}.",
  ],
  below: [
    "<ADD> <NEW> <BELOW> <LINE>.", "<ADD> <NEW> <BELOW> <LINE>.", "<BELOW> <LINE>, <ADD> <NEW>.", "<BELOW> <LINE> <ADD> <NEW>.", "After {w} add a line: {t}", "<BELOW> <LINE>(|,) (comes|goes|I want|we need|there should be|there must be) <NEW>.", "The (next line|line) (after|below|under) <LINE> (should|must|has to) (be|say) {t}.", "(Follow|Continue) <LINE> with <NEW>.",
    "<LINE> (should|must|has to) be followed by <NEW>.", "(Put|Write|Add) {t} on (a new line|its own line|the line|the next line) (below|under|after) <LINE>.", "{t} (should|must|has to|needs to) (go|be|come|stand) <BELOW> <LINE>.", "(Find|Go to|Look for) {w} and (add|write|put) <NEW> (below|under|after) it.", "(Find|Go to|Look for) {w}, then (below|under|after) (it|that) (add|write|put) {t}.",
    "I (want|need|would like) <NEW> <BELOW> <LINE>.", "{t} (comes|belongs) <BELOW> <LINE>.", "<ADD> <NEW>, <BELOW> <LINE>.", "(Add|Make|Start|Open) a new line (below|under|after) <LINE> (and write|with|that says|saying) {t}.", "(Add|Put) this <BELOW> <LINE>: {t}", "<BELOW> <LINE>: {t}", "There should be <NEW> <BELOW> <LINE>.", "Let {t} follow <LINE>.",
  ],
  above: [
    "<ADD> <NEW> <ABOVE> <LINE>.", "<ADD> <NEW> <ABOVE> <LINE>.", "<ABOVE> <LINE>, <ADD> <NEW>.", "<ABOVE> <LINE> <ADD> <NEW>.", "Before {w} add a line: {t}", "<ABOVE> <LINE>(|,) (comes|goes|I want|we need|there should be|there must be) <NEW>.", "The line (before|above|over) <LINE> (should|must|has to) (be|say) {t}.", "(Precede|Lead into) <LINE> with <NEW>.",
    "<LINE> (should|must|has to) be preceded by <NEW>.", "(Put|Write|Add) {t} on (a new line|its own line|the line) (above|over|before) <LINE>.", "{t} (should|must|has to|needs to) (go|be|come|stand) <ABOVE> <LINE>.", "(Find|Go to|Look for) {w} and (add|write|put) <NEW> (above|over|before) it.", "(Find|Go to|Look for) {w}, then (above|over|before) (it|that) (add|write|put) {t}.",
    "I (want|need|would like) <NEW> <ABOVE> <LINE>.", "{t} (comes|belongs) <ABOVE> <LINE>.", "<ADD> <NEW>, <ABOVE> <LINE>.", "(Add|Make|Start|Open) a new line (above|over|before) <LINE> (and write|with|that says|saying) {t}.", "(Add|Put) this <ABOVE> <LINE>: {t}", "<ABOVE> <LINE>: {t}", "There should be <NEW> <ABOVE> <LINE>.",
  ],
  last: [
    "<ADD> <NEW> <END>.", "<ADD> <NEW> <END>.", "<ADD> <NEW> <END>.", "(Add|Include|Jot down|Note|Write down|Note down|List) <NEW>.", "(Finish|End|Conclude|Wrap up|Stop) (|the list |the document |it |the page )with <NEW>.", "At the (end|bottom|very end|very bottom)(|,) (add|write|put|insert|I want|I need|goes|comes) <NEW>.", "At the (bottom|end) add: {t}",
    "The (last|final|bottom) (line|item|one) (should|must|has to) (be|say) {t}.", "{t} (goes|comes|should go|must go|should be|belongs) (last|at the end|at the bottom|at the very end|on the last line).", "I (want|need|would like) {t} (at the end|at the bottom|on the list|on there|as the last line|on my list).", "(Add|Write|Put) (this|one more|another one|a new one|one more line)(| at the end| at the bottom): {t}",
    "(We|I) (need|want|have to get) {t}(| too| as well), (add it|put it on the list|write it down).", "(Also|And) (write|put|include|list|note) {t}.", "(Remember|Make sure) to (write down|put in|include|put) {t}.", "(And|Plus) {t} (too|as well).", "Another (line|item|one): {t}", "New (line|item): {t}", "New (line|item) at the (end|bottom): {t}", "The list also needs {t}.", "Let it end with {t}.", "After (everything|all that|the last line)(|,) (add|write|put) {t}.",
  ],
  first: [
    "<ADD> <NEW> <START>.", "<ADD> <NEW> <START>.", "<ADD> <NEW> <START>.", "(Start|Begin|Open) (|the list |the document |the page |off )with <NEW>.", "At the (start|top|beginning|very top|very beginning)(|,) (add|write|put|insert|I need|goes|comes) <NEW>.", "At the top add: {t}", "The (first|top|opening) (line|item|one) (should|must|has to) (be|say) {t}.",
    "{t} (goes|should go|must go|should come|should be|belongs|must be) (first|at the top|at the start|at the beginning|at the very top|on the first line).", "I (want|need|would like) {t} (at the top|at the start|as the first line|to be first|to come first|in first place).", "(Add|Write|Put) (this|a new line|one line) (at the top|at the start|first): {t}", "Before (everything|anything|the first line)(| else)(|,) (add|write|put) {t}.",
    "First (line|of all|item)(| should be|:) {t}", "New (line|item) at the (top|start|beginning): {t}", "(Have|Let) (the list|it|the document) (start|begin) with {t}.", "The (list|document) (should|must|has to) (start|begin|open) with {t}.", "(Put|Write|Place) {t} (above|before) (everything|all the others|all the rest|the rest).",
  ],
  up: ["<GO> up (|by ){n}.", "<GO> up (|by ){n}.", "<GO> {n} (up|higher|upwards|upward).", "{n} (up|higher|above|upwards)(|, please).", "Up {n}(|, please).", "(Go|Move) (back |)up {n}.", "(Move|Put|Bring) the cursor up (|by ){n}.", "The cursor (should|must|has to) go up {n}.", "(Can we|Let's) (go|move) up {n}.", "(Go|Move) up (again |a bit, ){n}.", "Higher by {n}."],
  down: ["<GO> down (|by ){n}.", "<GO> down (|by ){n}.", "<GO> {n} (down|lower|downwards|downward).", "{n} (down|lower|further down|downwards)(|, please).", "Down {n}(|, please).", "(Go|Move) (further |)down {n}.", "(Move|Put|Bring) the cursor down (|by ){n}.", "The cursor (should|must|has to) go down {n}.", "(Can we|Let's) (go|move) down {n}.", "(Go|Move) down (again |a bit, ){n}.", "Lower by {n}."],
  right: ["<GO> {k} (to the right|right|forward|ahead|forwards|on).", "<GO> (right|forward|ahead|to the right) (|by ){k}.", "{k} (to the right|right|forward|ahead|further)(|, please).", "(Right|To the right|Ahead) {k}.", "(Skip|Pass|Jump over) {k}.", "The cursor (should|must|has to) go {k} (right|forward|to the right).", "(Move|Put|Bring) the cursor (right|forward) {k}.", "(Can we|Let's) (go|move) (right|forward) {k}."],
  left: ["<GO> {k} (to the left|left|back|backwards|backward).", "<GO> (left|back|backwards|to the left) (|by ){k}.", "{k} (to the left|left|back|backwards)(|, please).", "(Left|To the left|Backwards) {k}.", "Go back {k}.", "The cursor (should|must|has to) go {k} (left|back|to the left).", "(Move|Put|Bring) the cursor (left|back) {k}.", "(Can we|Let's) (go|move) (left|back) {k}."],
  top: ["<GET> <TOP>.", "<GET> <TOP>.", "<GET> <TOP>.", "(Go|Move|Scroll|Run|Head|Walk) all the way (up|to the top).", "(Back|Up) to <TOP>.", "<TOP>(|, please).", "I want to (be|go) (at|to) <TOP>.", "(Go|Move) up to <TOP>.", "(Where does it start|Where is the start)? Go there.", "Start (over |again |)from the (top|beginning)."],
  bottom: ["<GET> <BOTTOM>.", "<GET> <BOTTOM>.", "<GET> <BOTTOM>.", "(Go|Move|Scroll|Run|Head|Walk) all the way (down|to the bottom|to the end).", "(On|Down) to <BOTTOM>.", "<BOTTOM>(|, please).", "I want to (be|go) (at|to) <BOTTOM>.", "(Go|Move) down to <BOTTOM>.", "(Where does it end|Where is the end)? Go there."],
  type: [
    "(Put|Type|Insert|Write|Add|Place|Stick|Pop|Set) (|the word ){x} (in front of|just before the word|right before the word|in front of the word|directly in front of|before the word|right in front of the word) {w}.", "(Put|Type|Insert|Write|Add|Place|Stick) the (word|words) {x} (in front of|before|just before|right before|before the word) {w}.",
    "In front of (|the word ){w}(|,) (type|put|write|add|insert|goes|comes) (|the word ){x}.", "{w} needs (|the word ){x} in front(| of it).", "Before the word {w}(|,) (type|put|write|add|insert) (|the word ){x}.", "(I want|There should be|I need) (|the word ){x} in front of (|the word ){w}.", "The word {x} (goes|belongs|should be|must be|should stand) (in front of|before|right before) {w}.",
    "(Find|Go to) {w} and (type|put|write|add|insert) {x} in front of it.", "(On the same line|In the same line)(|,) (put|add|write|type) {x} before {w}.", "(Put|Add|Write|Type) {x} before {w} (on|in) the same line.", "The word before {w} (should|must) be {x}.", "{w} (should|must) have the word {x} before it.",
  ],
  tell: [
    "<READ> <THAT>.", "<READ> <THAT>.", "What does <THAT> say?", "(Tell me|Show me|I want to know|Say) what <THAT> says.", "What is (on|in) <THAT>?", "What does it say (about|on|for|next to) {w}?", "(Find|Look for|Search for) {w} and (tell me|read me|show me|say|read) (that line|the line|it|what it says).", "Find {w} and read it to me.",
    "What (do we have|do I have|is there|is written|is it|did we write|was it|have I got) (about|on|for|with) {w}?", "Read <THAT> (to me|out loud|back to me|out|aloud|for me).", "(Which|What) line (is about|has|says|mentions|contains) {w}?", "(Where is|Where's) {w}? (Read|Show|Tell) me the line.", "What (was|is) <THAT>(| again)?", "How does <THAT> go?", "Tell me about {w}.",
    "Do I have (a line about|anything about|something on|anything with) {w}? (Read|Tell|Show) (it to me|me).", "(Remind|Tell) me (about|of) <THAT>.", "I (forgot|can't remember) what <THAT> says.", "<THAT>: what does it say?", "What's (on|in|with|written on) <THAT>?", "{w}, what does it say?", "(Can I|Let me) (hear|see) <THAT>.",
  ],
};
/**
 * The shortest ways to say it. A third of the goals are said like this: with only the lists above, "delete eggs" came up so
 * seldom that the network forgot it while it learned the rest (scripts/loop-net.mjs measure, the plain jobs).
 */
const PLAIN: Record<string, string[]> = {
  delete: ["(delete|remove|erase|cut|clear|take out|cross out|cross off|get rid of|throw out) {w}.", "(delete|remove|erase|get rid of) {w}.", "take {w} (off|out|off the list|out of the list).", "(delete|remove|cut|cross|take) {w} (from|off) (the list|my list|the document).", "(delete|remove|erase|take out|cross off) (the|my) {w} line.", "no {w}."],
  replace: ["(change|replace|swap|switch) {a} (to|with|for) {b}.", "change {a} to {b}.", "replace {a} with {b}.", "swap {a} for {b}."],
  below: ["(put|add|write|insert) {t} (under|after|below) {w}.", "(put|add|write|insert) {t} (under|after|below) (the|my) {w} line."], above: ["(put|add|write|insert) {t} (above|before|over) {w}.", "(put|add|write|insert) {t} (above|before|over) (the|my) {w} line."],
  last: ["add {t}.", "(add|write|put) {t} (at the end|at the bottom|to the end|on the list|to the list).", "add {t} to (the|my) list.", "i need {t} too."], first: ["(add|write|put) {t} (at the top|at the start|first line|to the top)."],
  up: ["up {n}.", "(go|move) up {n}."], down: ["down {n}.", "(go|move) down {n}."], right: ["right {k}.", "(go|move) right {k}."], left: ["left {k}.", "(go|move) left {k}."],
  top: ["(go to |to |)the (top|start|first line)."], bottom: ["(go to |to |)the (bottom|end|last line)."],
  type: ["(put|add|write|insert|type) the word {x} before {w}.", "(put|add|write|insert|type) {x} (in front of|before the word) {w}."],
  tell: ["(read|show|show me|read me) (the|my) {w} line.", "what does the {w} line say?", "(find|read|show me) {w} and (read it|tell me)."],
};

/** `count` wordings the lessons can use, with {w}, {t} ... still in them. */
export function wordings(r: Random, count: number): string[] {
  const all = [...Object.values(SAY).flat(), ...Object.values(PLAIN).flat()];
  return Array.from({ length: count }, (_, i) => sayOne(r, all[i % all.length]));
}

/** Things people ask that no command here can do. The neuron for "unsure" has to win. */
const CANNOT = [
  "(Sort|Order|Alphabetize|Shuffle|Reverse|Number|Count|Group) (the lines|the list|the document|everything|these).", "Make {w} (bold|bigger|smaller|italic|red|blue|a heading|a title|uppercase|all caps).", "(Underline|Highlight|Color|Center|Indent|Bold|Print|Email|Translate|Spell check|Summarize|Explain) <LINE>.", "(Move|Drag|Shift|Swap) <LINE> to (the top|the bottom|the end|the start).",
  "(Copy|Duplicate|Double) <LINE>.", "(Save|Close|Open|Print|Share|Rename|Send|Lock|Export) (the file|the document|the list|this|it).", "(Undo|Redo|Undo that|Go back to how it was|Put it back).", "How many (lines|words|items) (are there|are in the list|do I have|mention {w})?", "(Who|When|Why|Where|How) (is|did|was|are|does) (|the ){w}(| work| happen| come from)?",
  "(Hi|Hello|Thanks|Thank you|Good morning|Good night|OK|Yes|No|Never mind|Stop|Wait|Cool|Great).", "What (time|day) is it?", "What do you think (about|of) {w}?", "(Write|Tell) me a (story|poem|joke) about {w}.", "(Is|Was) {w} (good|bad|true|right|important|done)?", "(Buy|Cook|Call|Clean|Find me|Order|Build|Play) {w}.", "I (like|love|hate|bought|saw|lost) {w}(| today| yesterday).",
  "(Don't|Do not|Never) (delete|remove|change|touch|read|move) <LINE>.", "(Leave|Keep) <LINE>(| as it is| there| alone).", "(Merge|Join|Split|Combine) <LINE> (and|with) the next one.", "(Delete|Remove|Clear|Wipe) (everything|the whole file|all of it|all lines|the file).", "Make <THAT> (stand out more|glow|blink|pop|prettier|shorter|longer|clearer|louder|neater|a link|a question|different|better|green|first|last|big|small).", "(Make|Turn) (the text|it|everything|all of it) (bigger|neater|shorter|longer|clearer|blue|nice|uppercase|into a list).", "(Put|Add|Draw|Place) a (star|box|check mark|tick|dot|circle|comma|heart|border|line|number|bullet|link) (next to|around|beside|on|under|behind|by) {w}.",
  "(Put|Get|Arrange|Set) (this|these lines|them|it|the list|all of it) in (order|alphabetical order by name|order of size|reverse|a table|two columns).", "(Tick|Mark|Check) (off |){w}(| as done| as important| off).", "(Fix|Correct|Check) (the spelling|the grammar|my mistakes|the typos|{w}).", "<THAT> (is|looks) (good|nice|fine|great|right|funny|too long|important).", "(Is|Are) (there|these|this) (too many lines|enough|all|done|right)?",
  "(What|Which line) (comes|is) (next|after that|before that|the longest|the shortest)?", "Add (up|together) (the numbers|the amounts|it all).", "I (don't know|am not sure|changed my mind|was thinking) (about|on) {w}.", "(Swap|Switch) the (first|last|top) (two |)lines.", "(Hide|Fold|Lock|Pin|Freeze|Repeat|Bookmark) <LINE>.", "(Don't|Do not|Please don't) (get rid of|cut|erase|throw out|take out|drop|replace|lose) {w}.", "(Can|Could) you (help|see this|do it|do better|speak|sing)?", "(Play|Stop|Pause) (music|the music|the video|it).", "(Give|Send) {w} to (Anna|my boss|everyone|him|her).",
  "What is {w}?", "(Remind|Wake|Text) me (tomorrow|at noon|tonight)(| about {w}).", "(Turn|Switch) (on|off) the {w}.", "{w}?", "{w}.",
];

/**
 * A second set of wordings, kept out of the lessons for scoring: how somebody would type or say it without thinking of
 * the list above. Written before the lessons were widened (December 31, 2026); the few that the wider lessons
 * could then make themselves were taken out, so what is left is only what it was never taught. Do not teach on these.
 */
export const KEPT: Record<string, string[]> = {
  delete: ["can you get {w} off of here", "{w} is done, take it off", "scrap the {w} line", "no more {w}", "please remove whatever mentions {w}", "the {w} line shouldn't be there", "I already did {w}, so delete it", "kill the line with {w}", "nix {w}", "we can lose the {w} line", "there's a line about {w}, remove it", "forget about {w}"],
  replace: ["{a} should actually be {b}", "I meant {b}, not {a}", "swap out {a} and put in {b}", "fix {a}, it's supposed to be {b}", "can we call it {b} instead of {a}", "where you see {a} write {b}", "edit {a} to read {b}", "{a} is a mistake, change it to {b}", "make that {b} rather than {a}", "substitute {b} for {a}", "take out {a} and put {b} there"],
  below: ["right after the {w} line I need {t}", "stick a line in after {w}: {t}", "{t} goes below {w}", "once you get to {w}, add {t} on the next line", "new line after {w}, {t}", "add {t} following {w}", "I want {t} to be right under the {w} line", "slip {t} in after {w}"],
  above: ["right before the {w} line I need {t}", "stick a line in before {w}: {t}", "{t} goes above {w}", "new line before {w}, {t}", "add {t} ahead of the {w} line", "I want {t} to be right above the {w} line", "slip {t} in before {w}"],
  last: ["and {t} at the end of it", "one more thing: {t}", "tack {t} on the end", "can you add {t} to the bottom of the list", "put {t} last", "I also need {t}", "throw {t} on there at the end", "make {t} the last thing on the list", "don't forget to add {t}"],
  first: ["{t} comes first", "put {t} first", "at the very start I want {t}", "can you add {t} to the top of the list", "make {t} the first thing on the list", "stick {t} up top", "begin it with {t}", "lead with {t}"],
  up: ["back up {n}", "scoot up {n}", "I want to be {n} higher", "up by {n}"],
  down: ["drop down {n}", "scoot down {n}", "I want to be {n} lower", "down by {n}"],
  right: ["go {k} over to the right", "forward {k}", "scoot right {k}", "right by {k}"],
  left: ["go {k} over to the left", "back {k}", "scoot left {k}", "left by {k}"],
  top: ["take me to the top", "all the way up", "go up to the very first line", "start of the document"],
  bottom: ["take me to the bottom", "all the way down", "go down to the very last line", "end of the document"],
  type: ["{x} should go before the word {w}", "add {x} right in front of {w}", "write {x} before {w}, same line", "the word {x} is missing in front of {w}", "{w} should have {x} in front of it"],
  tell: ["what's the {w} line", "what did I write about {w}", "remind me what it says about {w}", "is there something about {w}? read it to me", "look up {w} and tell me what it says", "what was that line with {w} again"],
};
/** Things no command here can do, kept out of the lessons like KEPT: nothing may change and nothing may be read out. */
export const KEPT_CANNOT = ["put these in alphabetical order", "make the {w} line stand out", "is {w} spelled right", "what should I do about {w}", "how long is this list", "can you email this to Sam", "bring {w} up two spots", "leave {w} where it is", "please don't remove {w}", "say something funny", "how are you", "turn this into a table", "undo the last thing", "I think {w} is fine", "why is {w} on the list", "check off {w}", "put a star next to {w}", "what's the weather like", "start a new document", "set a timer for ten minutes", "highlight {w} in yellow", "make everything lowercase", "that looks good", "empty the document", "where did I put my keys"];

/**
 * A third set, written after the first teaching had been scored on KEPT and before the second one, which was made to mend
 * what went wrong there. So KEPT is no longer untouched by what was learned from it, and this one is. Do not teach on these.
 */
export const KEPT_LATER: Record<string, string[]> = {
  delete: ["{w} doesn't need to be on here", "{w} is history, get it out", "let's not have {w} in there", "yank the {w} line", "I'm not doing {w} after all, take it out", "the line about {w} is useless, remove it", "ax the {w} entry"],
  replace: ["{a} is spelled wrong, it's {b}", "put {b} instead of the word {a}", "I'd rather have {b} than {a}", "let {a} be {b}", "{a} needs changing to {b}", "every place that has {a} needs {b}"],
  below: ["the thing after {w} is {t}", "write {t} once {w} is over, on a new line", "give {w} a line under it saying {t}", "{t} has to come next after {w}", "directly under {w} I'd like {t}"],
  above: ["the thing before {w} is {t}", "give {w} a line over it saying {t}", "{t} has to come just ahead of {w}, on its own line", "directly above {w} I'd like {t}"],
  last: ["finally, {t}", "close it out with {t}", "could {t} go at the bottom", "leave {t} for the end of the list", "{t} is the last one", "we're missing {t}, add it"],
  first: ["{t} has to be on top", "could {t} go at the top", "{t} is number one on the list", "kick it off with {t}", "top of the list: {t}"],
  up: ["{n} further up", "can we get {n} higher", "rise {n}"], down: ["{n} deeper", "can we get {n} lower", "sink {n}"],
  right: ["{k} over to the right", "keep going right {k}"], left: ["{k} over to the left", "keep going left {k}"],
  top: ["bring me back up to the start", "where it begins, go there", "I want the first line"], bottom: ["bring me down to the end", "where it finishes, go there", "I want the last line"],
  type: ["{x} is missing right before the word {w}", "in that line, put {x} ahead of the word {w}", "make it say {x} and then {w}"],
  tell: ["what was it I put for {w}", "{w}, read that one", "which one was {w}, read it", "I need to know what the {w} line says", "check what it says at {w}"],
};
export const KEPT_CANNOT_LATER = ["make the {w} line sparkle", "put the {w} line in a box", "put everything in the right order", "draw a line under {w}", "add up all the numbers", "make {w} look nicer", "what comes after {w}", "is the {w} line too long", "put a question mark on {w}", "tidy this up", "who wrote the {w} line", "make this shorter", "don't take {w} out", "add some space around {w}", "take a picture", "can you hear me", "put {w} and the last line together", "make a copy of the {w} line", "that {w} line is great", "remove the spaces at the ends", "send {w} to my phone", "write it better", "change the font", "mark {w} as finished", "please stop"];

/** The words that carry what is asked. With these swapped for other words nobody can tell what to do. */
const MEANS = new Set([...Object.values(SAY).flat(), ...Object.values(LISTS).flat()].join(" ").replace(/<[A-Z]+>|\{\w\}/g, " ").toLowerCase().match(/[a-z']+/g)!.filter((w) => w.length > 1 && !["to", "is", "it", "in", "of", "at", "as", "on", "by", "me", "so", "do", "we", "not", "the", "line", "that", "and", "document", "list", "word", "words", "please", "one", "for", "about", "with", "says", "text", "can", "you", "want", "need", "there", "should", "must", "has", "have", "be", "is", "are", "my", "this", "here", "where", "his", "say", "see", "know", "let", "and", "we", "us", "its", "but", "all", "any", "was", "did", "does", "don", "what", "which", "them", "then", "same", "page", "file", "item", "entry", "row", "part", "thing", "bit", "cursor"].includes(w)));
const KINDS = Object.keys(SAY);
const NUMBER = [["one", "1", "a"], ["two", "2"], ["three", "3"], ["four", "4"]];
const ASK = ["Please ", "Please ", "Can you ", "Can you please ", "Could you ", "Could you please ", "I want you to ", "I'd like you to ", "I need you to ", "Now ", "Hey, ", "OK, ", "Okay so ", "You should ", "Would you ", "So ", "Um ", "Go ahead and ", "Alright, ", "Will you ", "Just ", "Oh and ", "Hey can you ", "Let's "];
const AFTER = [" please", ", please", " for me", " thanks", ", thanks", " now", " if you can", " okay", " real quick"];
/** How it is said this time: a capital or none, now and then all small letters as people type and dictate, a slip of the finger. */
function typed(r: Random, form: string): string {
  let f = /^[a-z]/.test(form) ? form[0].toUpperCase() + form.slice(1) : form;
  if (r() < 0.35) f = f.toLowerCase();
  if (r() < 0.25) f = f.replace(/'(?=[a-z])/g, "");
  if (r() < 0.15 && !/[}:?]\.?$/.test(f)) f = f.replace(/\.$/, one(r, AFTER));
  if (r() < 0.1) {
    const words = [...f.matchAll(/(?<![{\w])[A-Za-z]{4,}(?![}\w])/g)];
    if (words.length) {
      const w = one(r, words), i = w.index! + 1 + Math.floor(r() * (w[0].length - 2)), k = r();
      f = k < 0.35 ? f.slice(0, i) + f.slice(i + 1) : k < 0.6 ? f.slice(0, i) + f[i] + f.slice(i) : k < 0.85 ? f.slice(0, i) + f[i + 1] + f[i] + f.slice(i + 2) : f.slice(0, i) + String.fromCharCode(97 + Math.floor(r() * 26)) + f.slice(i + 1);
    }
  }
  return f;
}
const JOIN = [" Then: ", " Then ", " and then ", " After that: ", " Next: ", "\n", " "];

/** Short phrases of a text, by its lines: plain words only, no marks of the page. */
export function phrases(text: string): string[] {
  const out: string[] = [];
  for (const l of text.split(/[\n.;:!?()|]+/)) {
    const words = l.replace(/[*_`#>[\]"“”]/g, "").trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i + 1 < words.length; i += 6) { const p = words.slice(i, i + 6).join(" "); if (/[a-z]{3}/i.test(p) && p.length <= 48) out.push(p); }
  }
  return out;
}

/** `count` things no command can do, each with a small document. */
export function cannotJobs(r: Random, count: number, from: string[], things: readonly string[] = KEPT_CANNOT): Array<{ job: string; text: string }> {
  return Array.from({ length: count }, (_, i) => {
    const lines = Array.from({ length: 4 }, () => one(r, from)), words = lines.join(" ").match(/[a-z]{3,}/gi) ?? ["milk"];
    return { job: things[i % things.length].replace("{w}", one(r, words)), text: lines.join("\n") };
  });
}

/**
 * The shortest everyday jobs on everyday lists, each with what the list must be afterwards. Their wordings are taught, the
 * lists are not. No longer list of clever wordings is worth forgetting these.
 */
export function plainJobs(): Array<{ job: string; text: string; want: string }> {
  const lists = [["buy milk", "wash the car", "pay the rent", "call mom"], ["eggs", "bread", "cheese", "apples", "rice"], ["Monday gym", "Tuesday dentist", "Friday party"]];
  const out: Array<{ job: string; text: string; want: string }> = [];
  for (const l of lists) l.forEach((line, i) => {
    const w = line.split(" ").pop()!, t = ["soap", "call the bank", "new tires"][i % 3], at = (k: number): string[] => [...l.slice(0, k), t, ...l.slice(k)];
    const say = (want: string[], ...jobs: string[]): void => { for (const j of jobs) for (const job of [j, `${j[0].toUpperCase()}${j.slice(1)}.`]) out.push({ job, text: l.join("\n"), want: want.join("\n") }); };
    say(l.filter((x) => x !== line), `delete ${w}`, `remove ${w}`, `get rid of ${w}`, `take ${w} off`, `take out ${w}`, `cross off ${w}`, `delete the ${w} line`, `remove ${w} from the list`);
    say([...l, t], `add ${t}`, `add ${t} to the list`, `add ${t} at the end`, `put ${t} at the bottom`, `i need ${t} too`);
    say([t, ...l], `add ${t} at the top`, `put ${t} at the start`);
    say(l.map((x) => (x === line ? x.replace(w, "tea") : x)), `change ${w} to tea`, `replace ${w} with tea`, `swap ${w} for tea`);
    say(at(i + 1), `put ${t} under ${w}`, `add ${t} after ${w}`, `write ${t} below ${w}`);
    say(at(i), `put ${t} above ${w}`, `add ${t} before ${w}`);
  });
  return out;
}

type Do = [command: string, input: Record<string, string>, part: Record<string, string>];
/** `lead`: the document's own words come first, so the first letter stays as it is. */
interface Goal { kind: string; say: string; lead: boolean; then: Do[] }

/** `count` jobs of one to three goals. A lesson's words are found in its own goal, where each stands exactly once. */
export function loopNetLessons(r: Random, count: number, from: string[], use: Record<string, string[]> = SAY): { jobs: LoopJob[]; lessons: LoopLesson[] } {
  const jobs: LoopJob[] = [], lessons: LoopLesson[] = [];
  const phrase = (most: number): string => { const w = one(r, from).split(" "), n = 1 + Math.floor(r() * Math.min(most, w.length)), at = Math.floor(r() * (w.length - n + 1)); return w.slice(at, at + n).join(" "); };
  const plain = (s: string): string => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  for (let tries = 0; jobs.length < count && tries < count * 200; tries++) {
    const seed = `${r() < 0.8 ? "run" : "zip"}${1 + Math.floor(r() * 6)}`, doc = new SharedDocument(Array.from({ length: 3 + Math.floor(r() * 5) }, () => {
      const p = phrase(6), k = r();
      return k < 0.15 ? `${plain(p)}: ${1 + Math.floor(r() * 500)}` : k < 0.3 ? `${plain(p)} = ${plain(phrase(1))}` : k < 0.4 ? `- ${p}` : k < 0.6 ? `${p}.` : p;
    }).join("\n"));
    const first = KINDS[tries % KINDS.length], row = Math.floor(r() * doc.lines.length);
    // To the left needs a place in the line; now and then the others start inside a line too.
    doc.move(seed, row, first === "left" || r() < 0.1 ? doc.lines[row].length : 0);
    const start = { text: doc.text, row, col: doc.at(seed).col }, said: string[] = [], place = { seed, doc: new SharedDocument(doc.text), said: [] as string[] };
    place.doc.move(seed, row, start.col);
    const goals: Goal[] = [], used: string[] = [];
    let steps = 0;
    for (const kind of [first, ...(r() < 0.45 ? [one(r, KINDS)] : []), ...(r() < 0.12 ? [one(r, KINDS)] : [])]) {
      const g = goal(kind);
      if (!g) { if (!goals.length) break; continue; }
      goals.push(g); steps += g.then.length;
    }
    if (!goals.length || steps > 9) continue;
    // The job as one text, and where each goal stands in it.
    let job = r() < 0.2 ? one(r, ASK) : "";
    const spots = goals.map((g, i) => {
      if (i) job += one(r, JOIN);
      const small = /[a-z,] $/i.test(job) || r() < 0.2, at = job.length;
      const say = r() < 0.2 ? g.say.replace(/[.]$/, "") : g.say, lead = g.lead;
      job += small && !lead ? say[0].toLowerCase() + say.slice(1) : say;
      return [at, job.length] as const;
    });
    const real = { seed, doc, said }, did: LoopView["did"] = [], mine: LoopLesson[] = [], names: string[] = [];
    let good = true;
    for (const [i, g] of [...goals, { kind: "done", say: "", lead: false, then: [["done", {}, {}]] as Do[] }].entries()) for (const [command, input, part] of g.then) {
      const view = { seed, job, did: did.slice(), line: doc.lines[doc.at(seed).row] ?? "" }, b = loopBytes(view), text = Buffer.from(b.bytes).toString("latin1");
      const words = LOOP_WORDS.flatMap((s, slot) => {
        if (s.command !== command) return [];
        const want = Buffer.from(s.in === "line" ? view.line : part[s.key]).toString("latin1");
        const lo = s.in === "line" ? b.line[0] : b.job[0] + Buffer.byteLength(job.slice(0, spots[i][0])), hi = s.in === "line" ? b.line[1] : b.job[0] + Buffer.byteLength(job.slice(0, spots[i][1]));
        const at = text.indexOf(want, lo);
        if (!want || at < 0 || at + want.length > hi) { good = false; return []; }
        return [{ slot, from: at, to: at + want.length - 1 }];
      });
      mine.push({ ...b, command, words });
      const cmd = DOCUMENT_COMMANDS.find((c) => c.name === command)!;
      try {
        const result = cmd.run(real, input) as string;
        did.push({ code: cmd.input === "none" ? `${command}()` : `${command}(${JSON.stringify(cmd.input === "text" ? input.text : input)})`, ok: true, result });
      } catch { good = false; }
      names.push(command);
    }
    if (!good) continue;
    lessons.push(...mine);
    // Some things it cannot know: a phrase that asks for nothing, or a job whose own words are swapped for others. Then the
    // neuron for "unsure" is the one that should win, so the loop stops instead of doing something wrong.
    if (r() < 0.12) {
      // It did what it could, and what is left it cannot do.
      const more = `${job}${/[.?!:]$/.test(job) ? "" : "."}${one(r, JOIN)}${cannot(CANNOT, doc.text)}`;
      lessons.push({ ...loopBytes({ seed, job: more, did: did.slice(0, -1), line: doc.lines[doc.at(seed).row] ?? "" }), command: UNSURE, words: [] });
    }
    if (r() < 0.35) {
      const other = (): string => one(r, one(r, from).split(" ")), k = r();
      const odd = k < 0.12 ? phrase(6) : k < 0.65 ? cannot(CANNOT, start.text) : goals.length > 1 ? job : job.replace(/[A-Za-z']+/g, (w) => (MEANS.has(w.toLowerCase()) ? other() : w));
      if (odd !== job) lessons.push({ ...loopBytes({ seed, job: odd, did: [], line: doc.lines[0] ?? "" }), command: UNSURE, words: [] });
    }
    jobs.push({ job, ...start, want: doc.text, end: { ...doc.at(seed) }, said, commands: names });

    /** Something no command can do, about a word of the document. */
    function cannot(list: readonly string[], about: string): string {
      const say = typed(r, sayOne(r, one(r, list))).replace(/\{w\}/g, plain(one(r, about.split(/\s+/).filter((w) => /[a-z]{3}/i.test(w)).concat("milk"))));
      return r() < 0.2 ? `${one(r, ASK)}${say[0].toLowerCase()}${say.slice(1)}` : say;
    }

    /** One goal for the document as the goals before it leave it; null when it does not fit. */
    function goal(kind: string): Goal | null {
      const d = place.doc, n = d.lines.length, line = one(r, d.lines), p = d.at(seed);
      const all = line.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? [], len = r() < 0.7 ? 1 : 2, at = Math.floor(r() * Math.max(1, all.length - len + 1));
      const word = all.slice(at, at + len).join(" "), key = kind === "replace" || r() < 0.7 ? word : word.toLowerCase();
      const t = r() < 0.15 ? `${plain(phrase(5))}.` : phrase(6), x = plain(phrase(r() < 0.8 ? 1 : 2)), quote = r() < 0.5, count = 1 + Math.floor(r() * 4);
      const about = ["delete", "replace", "below", "above", "type", "tell"].includes(kind), adds = ["below", "above", "last", "first"].includes(kind);
      if (about && (key.length < 3 || d.lines.filter((l) => l.toLowerCase().includes(key.toLowerCase())).length !== 1)) return null;
      if ((adds && t.length < 3) || (["type", "replace"].includes(kind) && x.length < 2)) return null;
      const q = (s: string, on = quote): string => (on ? `"${s}"` : s), v: Record<string, string> = {
        w: q(key, quote && r() < 0.5), t: q(t), a: q(key), b: q(x), x: q(x), n: `${one(r, NUMBER[count - 1])} line${count > 1 ? "s" : ""}`, k: `${one(r, NUMBER[count - 1])} word${count > 1 ? "s" : ""}`,
      };
      const form = typed(r, sayOne(r, one(r, use === SAY && r() < 0.35 ? PLAIN[kind] : use[kind]))), say = form.replace(/\{(\w)\}/g, (_m, c: string) => v[c]), many = (c: string): Do[] => Array.from({ length: count }, () => [c, {}, {}] as Do);
      const words = [...(about ? [key] : []), ...(adds ? [t] : []), ...(["type", "replace"].includes(kind) ? [x] : [])];
      // Each of its words stands once in the goal and nowhere in the ones before, so there is one right place to point at.
      if (words.some((s) => say.split(s).length !== 2 || used.some((u) => u.includes(s) || s.includes(u)))) return null;
      if (/[\p{L}\p{N}]$/u.test(t) === false && adds && !quote && !t.endsWith(".")) return null;
      const find: Do = ["find", { text: key }, { text: key }], add = (c: string): Do => [c, { text: t }, { text: t }];
      const then: Do[] | null = kind === "delete" ? (n > 2 ? [find, ["delete", {}, {}]] : null)
        : kind === "replace" ? (line.includes(x) || !line.includes(key) ? null : [["replace", { old: key, new: x }, { old: key, new: x }]])
        : kind === "below" ? [find, add("write")] : kind === "above" ? [find, add("write_above")]
        : kind === "last" ? [["bottom", {}, {}], add("write")] : kind === "first" ? [["top", {}, {}], add("write_above")]
        : kind === "up" ? (p.row - count >= 0 ? many("up") : null) : kind === "down" ? (p.row + count < n ? many("down") : null)
        : kind === "right" ? ((d.lines[p.row].slice(p.col).match(/\S+/g)?.length ?? 0) > count ? many("right") : null)
        : kind === "left" ? ((d.lines[p.row].slice(0, p.col).match(/\S+/g)?.length ?? 0) >= count ? many("left") : null)
        : kind === "top" || kind === "bottom" ? [[kind, {}, {}]]
        : kind === "type" ? [find, ["type", { text: `${x} ` }, { text: x }]]
        : [find, ["say", {}, {}]];
      if (!then) return null;
      used.push(...words);
      for (const [c, input] of then) {
        if (c === "say") input.text = place.doc.lines[place.doc.at(seed).row];
        void DOCUMENT_COMMANDS.find((k) => k.name === c)!.run(place, input);
      }
      return { kind, say, lead: /^\{[wtabx]\}/.test(form), then };
    }
  }
  return { jobs, lessons };
}
