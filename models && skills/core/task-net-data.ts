/**
 * The task net's first lessons (task-net.ts): sentences a person says in chat, each marked with the kind of job it
 * leaves open, or "none" when nothing is left to do (a question or an order the AI answers right there, small talk, a
 * plain fact, something already finished, somebody else's job).
 *
 * The lessons are frames with a topic dropped into them, so the net learns the shape of "I still need to ..." and not
 * one subject. Written by hand. The sentences the accuracy is measured on are in test/platform/task-net.test.mjs, not
 * here, so the measurement is not on what it learned from. TASK_EXAM is the small check a retrained net has to pass
 * before it replaces the one in use (interface/workbench/task-maker.ts).
 */
export type JobKind = "research" | "draft" | "check" | "build" | "plan";
export const JOB_KINDS: readonly JobKind[] = ["research", "draft", "check", "build", "plan"];
export type Label = JobKind | "none";

const FRAMES: Record<Label, { say: string[]; about: string[] }> = {
  research: {
    say: [
      "I still need to find out {t}", "I need to figure out {t}", "I should look into {t} at some point", "someday I want to learn {t}",
      "I keep meaning to look up {t}", "I've been wondering {t}", "I haven't figured out {t} yet", "later I want to read about {t}",
      "remind me to look up {t}", "one of these days I have to compare {t}", "I don't know {t} yet, need to research it", "we should find out {t} before we decide",
      "eventually I want to understand {t}", "I never got around to researching {t}", "I'm still trying to decide {t}", "I have to find a good {t} soon",
      "gotta figure out {t}", "need to look up {t} sometime", "been thinking about {t}, no idea yet", "I should probably compare options and see {t}", "I don't really get {t}, should read up on it", "I want to know {t}, not urgent", "I have no clue {t}, have to look into it", "I still have to look up {t}",
    ],
    about: ["which laptop is best for me", "how solar panels work", "what a heat pump costs", "the cheapest phone plan", "how sleep affects memory", "which bike to get", "how taxes work for freelancers", "what the best running shoes are"],
  },
  draft: {
    say: [
      "I still have to write {t}", "I need to write {t} this week", "I haven't written {t} yet", "I should put together {t}", "I keep forgetting to write {t}",
      "later I need to draft {t}", "I have to finish writing {t}", "at some point I should type up {t}", "remind me to write {t}", "I never finished {t}, the text is half done",
      "we still need a draft of {t}", "tomorrow I have to prepare {t}", "I owe them {t}", "I've been putting off writing {t}",
      "{t} isn't written yet", "{t} is still not written", "{t} is still not updated", "gotta write {t}", "I should write {t} before I forget", "I still owe my teacher {t}", "I need to write {t} eventually", "have to get {t} on paper",
    ],
    about: ["my cover letter", "a thank you note for grandma", "the report for school", "the essay about volcanoes", "a speech for the wedding", "the meeting notes", "a summary of the book", "the product description"],
  },
  check: {
    say: [
      "I'm not sure if {t}", "I should double check that {t}", "I still need to check whether {t}", "I need to make sure {t}", "I haven't checked if {t}",
      "I'm worried that {t}", "somebody should verify that {t}", "later I have to look at whether {t}", "remind me to check that {t}", "I keep forgetting to check if {t}",
      "no idea if {t}, should look at that sometime", "we never tested whether {t}", "I have a feeling that {t} but I didn't look", "at some point we should confirm {t}",
      "not sure if {t}", "I don't know if {t}, never tested it", "we have to make sure that {t}", "someone should look if {t}", "I need to double check that {t}", "I can't remember if {t}", "have to look whether {t}", "I hope {t} but I haven't checked",
    ],
    about: ["the backup really works", "the numbers in the budget add up", "the disk is getting full", "the links on the page still work", "the old password file is gone", "the tests still pass", "my car insurance is still valid", "the printer driver is up to date"],
  },
  build: {
    say: [
      "we still need to add {t}", "I still have to fix {t}", "later I want to build {t}", "someday I'd like to make {t}", "I haven't finished {t} yet",
      "todo: {t}", "I need to get around to fixing {t}", "we should add {t} at some point", "{t} is still broken", "{t} still doesn't work, have to fix it later",
      "I keep meaning to set up {t}", "eventually it needs {t}", "the next thing to make is {t}", "remind me to fix {t}", "I never got {t} working",
      "we need to add {t} later", "we still have no {t}, have to add it", "I never finished {t}", "{t} crashes sometimes, need to fix that", "I still want to make {t}", "{t} breaks now and then, I should fix it", "have to repair {t} soon", "there is still no {t}", "I want to build {t} at some point", "{t} is half finished",
    ],
    about: ["the login page", "a dark mode", "the search button", "a script that renames my photos", "the export to pdf", "the sound in the game", "a little weather widget", "the script that sorts downloads"],
  },
  plan: {
    say: [
      "I still need to plan {t}", "I have to get ready for {t}", "I haven't organized {t} yet", "{t} is next week and I have nothing ready", "I need to sort out {t} soon",
      "we should plan {t} soon", "I keep putting off {t}", "{t} is coming up and I'm not prepared", "later I have to make a schedule for {t}", "remind me about {t} on friday",
      "I need a plan for {t}", "I don't want to forget {t} tomorrow", "at some point I have to organize {t}", "I have {t} on monday and I need to prepare",
      "we need to plan {t}", "I have {t} on thursday and haven't started", "{t} is in two weeks and nothing is organized", "{t} is next month and nobody has planned it", "don't let me forget {t} on wednesday", "I need to get {t} sorted", "I haven't prepared for {t}", "{t} is soon and I haven't done anything for it",
    ],
    about: ["the trip to Italy", "my math exam", "mom's birthday", "moving to the new flat", "the garage cleanup", "my workout routine", "the dentist appointment", "the team offsite"],
  },
  none: {
    say: [
      "what is {t}?", "can you explain {t}?", "tell me about {t}", "how does {t} work?", "write me a poem about {t}", "make a list of facts about {t}", "show me {t}", "translate {t} into Spanish",
      "I like {t}", "I finished {t} yesterday", "{t} is done now", "{t} works great, thanks", "I already fixed {t}", "I already checked {t}, it is fine", "she still needs to finish {t}", "he has to write {t} himself",
      "why is {t} like that?", "give me an example of {t}", "{t} was really good", "fix {t} now please", "add {t} to it", "make {t} bigger", "open {t}", "yes, use {t}", "no, not {t}",
      "I don't need {t} anymore", "forget about {t}", "you don't have to check {t}", "what should I know about {t}?", "is {t} a good idea?", "I planned {t} last month and it went well", "they should fix {t}",
      "I wrote {t} last night and sent it", "never mind {t}", "I learned about {t} in school", "do I need {t}?", "I looked up {t}, got it", "compare {t} with the other one",
      "read {t} and tell me if it is good", "write {t} for me and make it short", "we did {t} last weekend", "I need {t} in one word", "make a plan for {t}", "there is still some of {t} left", "I bought {t}", "they liked {t}", "I passed {t}", "I got {t} yesterday", "check {t} for me", "plan {t} for me", "research {t}", "build {t}", "draft {t}", "look up {t}", "find out about {t}", "{t} is still my favorite", "{t} looks good", "{t} was late", "I have to admit {t} is great", "I want {t} shorter", "please continue with {t}", "he still has to do {t}", "my sister needs to check {t}", "you need to do {t} better", "start with {t}", "send {t}", "I was not sure about {t} but now I am", "{t} is fixed", "{t} is ready",
    ],
    about: ["the login page", "my math exam", "the cover letter", "the backup", "the trip to Italy", "a heat pump", "the search button", "the budget", "the essay", "photosynthesis"],
  },
};

const PLAIN: Array<[string, Label]> = ([
  "hi", "hello there", "thanks!", "ok", "cool", "lol nice", "good morning", "yes", "no", "that is great", "good job", "I love it", "it is raining today", "I am tired", "push it", "go", "do it",
  "what time is it?", "what's 12 times 7?", "who wrote Hamlet?", "I had pizza for lunch", "my dog is called Max", "I live near the sea", "that was fun", "stop", "try again", "shorter please",
  "make it blue", "I want a list of ten names", "I want you to explain this", "I need you to write a haiku", "can you help me with my homework?", "you should know that already", "it should be red",
  "I should have known", "we had to leave early", "I used to play piano", "I need a hug", "I have two cats", "I have to say, this is great", "that needs no fixing", "I need to go now, bye", "I have to go to bed",
] as const).map((s) => [s, "none"]);

/** Every subject any kind of job uses: "none" is said about all of them, so a subject alone never makes a job. */
const ALL_SUBJECTS = [...FRAMES.none.about, ...JOB_KINDS.flatMap((k) => FRAMES[k].about)];

/** Every lesson: [sentence, what it leaves open]. Each frame is said about several subjects. */
export const TASK_SEED: Array<[string, Label]> = [
  ...(Object.entries(FRAMES) as Array<[Label, { say: string[]; about: string[] }]>).flatMap(([label, f]) => {
    const about = label === "none" ? ALL_SUBJECTS : f.about;
    return f.say.flatMap((say, i) => [0, 1, 2, 3, 4].map((k): [string, Label] => [say.replace("{t}", about[(i * 3 + k * (label === "none" ? 11 : 3)) % about.length]), label]));
  }),
  ...PLAIN,
];

/** The check a retrained net has to pass: it must do at least as well here as the net it replaces. */
export const TASK_EXAM: Array<[string, Label]> = [
  ["I still have to find out how visas work for Japan", "research"], ["one day I want to know how engines work", "research"], ["I need to look into cheaper internet", "research"],
  ["I should write that letter to the landlord", "draft"], ["the blog post is still not written", "draft"], ["I have to write my notes up later", "draft"],
  ["I'm not sure the alarm is set right", "check"], ["I should check if the invoice is right", "check"], ["we need to make sure the door code still works", "check"],
  ["the upload button is still broken", "build"], ["I still want to add a timer to it", "build"], ["we have to fix the menu at some point", "build"],
  ["I need to plan dinner for saturday", "plan"], ["I have a job interview on tuesday and I'm not ready", "plan"], ["we still have to organize the party", "plan"],
  ["how do engines work?", "none"], ["I wrote the letter to the landlord", "none"], ["the alarm works fine", "none"], ["add a timer to it", "none"], ["the party was great", "none"],
  ["what should I cook on saturday?", "none"], ["I fixed the menu", "none"], ["my brother has to write a letter", "none"], ["that's a nice button", "none"], ["check this sentence for mistakes", "none"],
  ["thank you so much", "none"], ["explain visas to me", "none"], ["I got the job", "none"],
];
