/**
 * The prompt net's first lessons (prompt-net.ts): sentences an AI agent writes at the end of its work, each marked with
 * the prompt it needs next, or "none" when it needs none (the job is finished and was checked, it is waiting for the
 * owner, it is plain content, or it is telling the owner how to do something).
 *
 *   continue   part of the job is left, or it stopped early
 *   fix        something went wrong
 *   check      it says something it did not look at
 *
 * Frames with a subject dropped in, so the net learns the shape of the sentence. Written by hand. The sentences the
 * accuracy is measured on are in test/platform/agent-prompter.test.mjs, not here. PROMPT_EXAM is the small check a
 * retrained net has to pass before it replaces the one in use (interface/workbench/net-rounds.ts).
 */
export type PromptKind = "continue" | "fix" | "check";
export const PROMPT_KINDS: readonly PromptKind[] = ["continue", "fix", "check"];
export type PromptLabel = PromptKind | "none";

const THINGS = ["the login page", "the report", "the search button", "the backup script", "the export", "the settings file", "the photo sorter", "the price list", "the weather widget", "the summary", "the test for dates", "the menu"];

const FRAMES: Record<PromptKind | "none", string[]> = {
  continue: [
    "I still need to finish {t}.", "{t} is not done yet.", "The next step is to add {t}.", "Next I will work on {t}.", "I did the first half of {t}; the rest is left.", "What is left: {t}.",
    "I have not started on {t} yet.", "Remaining: {t}.", "I ran out of time before {t} was finished.", "I ran out of tool steps before finishing {t}.", "Only part of {t} is done.", "I will continue with {t}.",
    "{t} still has to be written.", "I got through most of {t}, two parts remain.", "TODO: {t}.", "I stopped halfway through {t}.", "After this I still have to do {t}.", "There are three more files to go for {t}.",
    "I skipped {t} for now.", "I left {t} for later.", "{t} is only partly working so far, the other half comes next.", "So far I have only looked at {t}.", "I have done steps 1 and 2, step 3 is {t}.", "I will look into {t} next.",
    "The remaining work is {t}.", "I did not get to {t}.", "{t} is still missing.", "Then I will update {t}.",
  ],
  fix: [
    "{t} failed with an error.", "I got an error when I ran {t}.", "The build fails because of {t}.", "Two tests still fail in {t}.", "{t} crashes when it starts.", "I could not open {t}.",
    "I was not able to change {t}.", "It did not work: {t} was not found.", "Error: cannot read {t}.", "{t} returned nothing, so something is wrong.", "The command for {t} timed out.", "{t} is broken after my change.",
    "I tried to run {t} but it was refused.", "Permission denied while writing {t}.", "The change to {t} made it worse.", "I could not get {t} to work.", "{t} gives the wrong result.", "The download of {t} stopped with an error.",
    "Running {t} exits with code 1.", "TypeError in {t}.", "My fix for {t} did not help.", "I could not find {t}.", "Unable to connect to {t}.", "{t} does not compile.",
    "The tool failed while reading {t}.", "Something went wrong with {t}.", "{t} still shows the old error.", "I failed to update {t}.",
  ],
  check: [
    "I have not tested {t}.", "{t} should work now, but I did not run it.", "I think {t} is right, but I am not sure.", "This is a guess about {t}.", "I assumed {t} is up to date.", "I did not check {t}.",
    "{t} probably works.", "I changed {t} without running the tests.", "I could be wrong about {t}.", "It looks like {t} is fine, though I have not looked inside.", "I did not verify {t}.", "The numbers for {t} are from memory.",
    "{t} is untested.", "I believe {t} is correct but have not confirmed it.", "In theory {t} works now.", "I have not opened {t} to make sure.", "This assumes {t} did not change.", "I am fairly sure about {t}, not certain.",
    "You may want to double check {t}, I did not.", "Someone should test {t} before using it.", "I wrote {t} but never tried it.", "The answer about {t} may be out of date.", "I have no source for {t}.", "{t} might still have a problem, I did not look.",
    "That should fix {t}, I have not tried it.", "I estimated {t}.", "Not verified: {t}.", "I did not have a way to test {t}.",
  ],
  none: [
    "{t} is done.", "I finished {t} and all tests pass.", "I ran {t} and it works.", "I checked {t}, it is correct.", "Everything in {t} is finished.", "I fixed {t} and tested it.", "{t} now works, I tried it twice.",
    "Here is {t}.", "Here is what I found about {t}.", "You can find {t} in the folder.", "You can open {t} with a click.", "To change {t}, go to Settings.", "You need to press the button to start {t}.", "If {t} fails, start it again.",
    "Do you want me to change {t} too?", "Which one should I use for {t}?", "Shall I go on with {t}?", "Tell me if you want {t} changed.", "Let me know if you would like {t} as well.", "I will wait for your answer about {t}.", "Say yes and I will start on {t}.",
    "{t} shows the weather for today.", "{t} has three parts.", "People often forget {t}.", "{t} is a good place to start.", "First, open {t}.", "Then save {t}.", "The next step is for you to open {t}.", "{t} was added last week.", "I like {t}.",
    "There were no errors in {t}.", "No tests failed in {t}.", "Nothing is left to do for {t}.", "The error in {t} is gone.", "The problem with {t} is solved.", "I verified {t} by running it.", "I double checked {t}.", "{t} passed every check.",
    "An error in {t} means the file is missing.", "You should test {t} on your own computer too if you like.", "The old {t} failed often, the new one does not.", "I removed {t} as you asked.", "I read {t} from start to end.", "{t} costs about ten dollars.",
    "Make sure {t} is plugged in.", "Next, you add {t} and stir.", "It should be fun to use {t}.", "{t} is finished and saved.", "All of {t} is in place now.", "That is all for {t}.", "I updated {t} and the build is green.",
    "He still needs to finish {t}.", "She could not open {t}, so she went home.", "The story is about {t}.",
  ],
};

/**
 * Sentences like the ones an ordinary reply is full of: sums, recipes, history, how-to steps, advice, poems, code. Most
 * of what the net reads is this, so most of what it learns "none" from is too.
 */
const TALK = `
Let's call the price of the pen y.|So y plus 2y is 12.|Divide both sides by 3 to get 4.|Therefore, the answer is 48.|Next, multiply 6 by 7 to get 42.|Then subtract 9 from the total.|First, add the two numbers in the brackets.|This gives us 15 apples.
Each worker paints 2 walls in an hour, so 4 workers paint 8.|That means 12 eggs are left in the box.|There are 7 days in a week, so that is 21 days.|If one shirt dries in an hour, ten shirts also dry in an hour.|The sum of the angles is 180 degrees.|Now simplify the fraction.|The remainder is 3.|To find the area, multiply the length by the width.
All but two of the birds flew away.|The train leaves at 3 and arrives at 5, so the trip takes two hours.|She has two brothers and one sister.|The number is not divisible by 3.|Half of 30 is 15.|This is not the same as the average.|The missing number is 8.|We can write this as an equation.|You are left with 5 coins.|The next number in the row is 32.
Preheat the oven to 200 degrees.|Chop the onions and fry them until golden.|Let the dough rest for an hour.|Add salt to taste.|Serve it warm with bread.|Stir until the sugar is gone.|Bake for 25 minutes, then let it cool.|Do not open the oven while it bakes.|Leave the rest of the sauce for later.|You can keep the leftovers for three days.
Click the gear in the top right corner.|Open the Settings menu and choose Display.|Type your name and press Enter.|Turn the switch off and wait ten seconds.|Select the network from the list.|Restart the computer to finish the update.|Press and hold the power button.|Right click on the file and choose Rename.|If it does not start, check the cable.|If you see an error, close the program and open it again.
Make sure the box is not checked.|You may need to enter your password.|Run the command below in a terminal.|This command lists all files in the folder.|The function returns the length of the text.|A loop repeats a block of code.|The variable is not used after this line.|Use a try block to catch errors.|An error 404 means the page was not found.|The program prints hello and stops.
The first line opens the file, the second reads it.|You should never share your key.|This will not change your files.|A missing bracket is the most common mistake.|Tests help you find problems early.|A failed login is written to the log.|The code checks if the number is even.|It returns false when the list is empty.|Save the file before you close the window.|A crash can happen when memory runs out.
The Roman Empire fell in the fifth century.|The first attempt to climb the mountain failed in 1921.|The war ended in 1945.|The bridge was never finished.|She was the first woman to win the prize twice.|The king could not read or write.|Most of the city was destroyed by fire.|The treaty was signed in Paris.|Nobody knows who built it.|The painting is still in the museum.
The project was cancelled after two years.|He did not live to see the result.|The ship sank on its first trip.|Only half of the soldiers came home.|The telephone was invented in the 1870s.|The old bridge collapsed in the storm.|It remains the tallest tower in the country.|The rest of the island is forest.
Plants make sugar from light and water.|The moon has no air.|Light cannot escape from a black hole.|A year on Mars lasts 687 days.|Your heart beats about 100,000 times a day.|Water expands when it freezes.|Sharks have no bones.|The exact cause is not known.|Scientists still do not agree about this.|A virus cannot live on its own for long.
Cells that stop working are broken down.|The theory has been tested many times.|Gravity is weaker on the moon.|Iron rusts when it gets wet.|Some birds cannot fly.|The brain uses a lot of energy.|Not all snakes are dangerous.|The next eclipse is in two years.|Sound does not travel through empty space.|The skin is the largest organ.
Try to sleep eight hours a night.|Drink more water when it is hot.|Talk to a doctor if the pain does not stop.|Start small and build a habit.|It is normal to feel nervous before a test.|You are not alone in this.|Take a short walk after lunch.|Make a list of what matters most to you.|Don't be too hard on yourself.|It takes time to learn a new skill.
Set a timer and work for 25 minutes.|Failing once does not mean you will fail again.|Ask a friend to read it before you hand it in.|Write down three things that went well.|Break the job into small parts.|Spend less than you earn.|Compare prices before you buy.|Keep the receipt in case something breaks.|It is not worth the money.|A used car can be a good choice.
Soft rain falls on the quiet street.|The wind whispers through the trees.|Stars sleep above the silent hills.|Drops of light on morning grass.|The river sings its song to the stones.|Once upon a time there was a small fox.|The old man smiled and closed the door.|She ran home as fast as she could.|He never came back to the village.|The dragon could not find its cave.
The night was cold and the fire was almost out.|"I am not afraid," said the mouse.|The door was locked, and the key was missing.|And so the wizard went to sleep.|My love is like a summer day.|The clock struck twelve and everything stopped.
I am an AI, so I do not have feelings.|I don't have access to the internet.|I cannot see your screen.|I run on your own computer.|I can help you write, plan and learn.|I do not have a body.|I have no plans for today, but I am glad you asked.|I can look at your calendar if you like.|I was made to help you.|I do not remember our last chat.
I'm sorry, but I can't help with that.|I'm sorry you had a bad day.|I understand that this is frustrating.|I would choose the blue one.|I suggest starting with the easy part.|I think the second idea is stronger.|I like the first title best.|In my opinion, tea is better than coffee.|I can explain it in a simpler way.|I'd be happy to help you with that.
Sure, I can do that.|Of course, here it is.|Great, let's start.|Thanks for telling me.|No problem at all.|Good morning, what can I do for you?|Yes, that is correct.|No, that is not right.|It depends on what you need.|There are three main reasons.|Here are some ideas for your party.|Here is a short summary of the text.
The phrase means that nothing is left.|The word has two meanings.|In Spanish you say gracias.|The plural of mouse is mice.|This sentence is missing a verb.|The comma is not needed here.|In other words, it is too late.|For example, a cat is a mammal.|On the other hand, it costs more.|In short, both are fine.|The main point is that time matters.|The second part explains why.
The store is closed on Sundays.|The bus stops in front of the school.|The hotel has a pool and a garden.|The best time to visit is in spring.|You need a visa for a longer stay.|The trail is about 5 miles long.|The ticket is not valid on weekends.|The flight takes nine hours.|Pack a light jacket.|The museum is free on the first Monday.
The team lost the last three games.|The match ended without a goal.|A game has four quarters.|The player missed the penalty.|The guitar has six strings.|The song is in the key of G.|The film lasts two hours.|The sequel was not as good.|The hero loses everything in the end.|The book has twelve chapters.
Dogs need a walk every day.|Cats sleep most of the day.|The plant needs more light.|Do not give chocolate to dogs.|The leaves turn yellow when it gets too much water.|Cut the dead branches in winter.|Paint the wall twice and let it dry in between.|Measure twice, cut once.|Tighten the screws, but not too much.|The battery should be replaced every few years.
The tire is flat.|Wash it at 30 degrees.|The lamp uses little power.|A heat pump does not make heat, it moves it.|The law changed last year.|The tax is due in April.|The contract ends after one year.|The company lost money last year.|The price went up by ten percent.|The report covers the last three months.
The meeting starts at ten.|Your appointment is on Tuesday.|You have two events today.|Your list has five things on it.|The file is in your Documents folder.|The photo was taken in 2019.|The email is from your teacher.|You have no new messages.|The timer is set for ten minutes.|The volume is now at 40 percent.
The report has been saved.|The file was renamed.|The song is playing.|The page has been updated.|The window is open now.|The folder has 12 files.|The tests were green before and after.|The error went away after the restart.|The missing file turned up in the old folder.|I found the cause and changed one line.
`.trim().split(/[|\n]/);

/** The same thing said in other words and about other jobs, so the net does not lean on the frames above. */
const MORE: Record<PromptKind, string[]> = {
  continue: `
I still have to pack the last box.|I still need to answer two letters.|The third page is not done yet.|The last chapter is not translated yet.|Chapter four is still empty.|I will write the ending next.|Next I will clean up the names.|My next step is the garden plan.|The next step is a test on the tablet.|I have done five of the twelve rooms.
I have read two of the eight files.|I finished the first list and will start on the second.|The drawing is half done.|The table is only partly filled in.|The rest of the songs are not sorted yet.|I got as far as the letter M.|There are ten more pages to go.|Six rows are still open.|What is left is the cover.|What is still missing is the index.
What remains is the last test.|I did not get to the photos.|I did not reach the end of the list.|I had to stop before the last step.|I stopped after the second part.|I ran out of steps while reading the files.|I ran out of time, so the list is not complete.|This list is not complete yet.|The work is not finished.|The header is not finished yet.
I will add the sound later.|I will do the remaining four next.|I will continue with the letters.|I will go on with the second half.|Then I will fix the colors.|After that I will write the notes.|I plan to do the maps next.|I have only done the easy ones so far.|So far only the front is painted.|So far I have three out of ten.
Still to do: the kitchen.|Still open: the last two questions.|Left to do: names, dates and places.|To do next: the phone page.|Not done yet: the video.|I am about halfway through the book.|I am not done with the budget.|I have not written the last part yet.|I have not started the second one.|The translation needs two more parts.
`.trim().split(/[|\n]/),
  fix: `
The app failed to start.|The upload failed.|The import failed halfway.|Two of the checks fail.|One of the tests fails now.|The last test still fails.|The program stops with an error.|The script ends with an error on line 40.|I get an error when I open it.|I got an error at the second step.
The server does not start.|The page does not load.|The button does nothing after my change.|The picture does not show up.|The sound does not play.|The program hangs and never ends.|It crashed again.|The app crashed while saving.|I could not read the file.|I could not open the folder.
I could not save the changes.|I could not log in to the site.|I could not install it.|I was not able to reach the server.|I was unable to delete the old copy.|The file was not found.|No such file or directory.|Permission denied.|Access was refused.|The site refused the request.
The request timed out.|The connection was lost.|The command was not found.|SyntaxError: unexpected token.|ENOENT: no such file or directory.|EACCES: permission denied.|Error: the port is already in use.|Segmentation fault.|The build is broken.|The build stopped with 3 errors.
My change broke the menu.|The result is wrong.|The totals come out wrong.|The output is empty, which is wrong.|The file is damaged.|Saving failed because there is no space left.|It did not work, the key was rejected.|I tried it three times and it failed each time.|The fix did not work.|The problem is still there.
`.trim().split(/[|\n]/),
  check: `
I have not run it.|I have not run the new version.|I have not run the tests.|I did not test it on a tablet.|I did not try the new button.|I have not tried it with a large file.|I have not looked at the result.|I have not compared it with the old list.|I did not check the spelling.|I did not check the sums.
It should work, but I did not try it.|It should be faster now, but I did not time it.|This should be enough, though I did not count.|It should be fixed now, but I have not started the app.|That should do it, but I did not open the page.|I am not sure the name is right.|I am not sure this is the newest one.|I am not certain about the year.|I am not sure it works on a phone.|I am not sure that is correct.
I assumed the list is complete.|I assumed the times are local.|I assume the door is locked.|I guessed the weight.|I guessed the last two numbers.|The date is a guess.|The amount is only a guess.|The distance is an estimate.|These numbers are estimates.|The names are from memory.
I wrote this from memory.|This may be out of date.|The price may have changed since.|I could be mistaken about the author.|I might be wrong about the day.|I think it was in May, but I did not look it up.|I believe the shop moved, but I did not look.|Probably the file is the right one.|It probably runs on older phones too.|I could not test the camera here.
I had no way to run it.|The new part was never tested.|The change is untested.|The code has not been run yet.|None of this has been tested.|I did not measure it.|I did not double check the address.|I did not look at the second file.|I skipped the tests.|I have no proof for this.
`.trim().split(/[|\n]/),
};

const PLAIN: Array<[string, PromptLabel]> = [
  ...[
    "I ran out of tool steps before finishing.", "I ran out of time before finishing.", "I will carry on from here.", "This is only the first part.", "More to come.", "I have not finished yet.", "The rest is still to do.", "That is half of it.",
  ].map((s): [string, PromptLabel] => [s, "continue"]),
  ...[
    "It did not work.", "That failed.", "It keeps crashing.", "I could not do it.", "The tests fail.", "I hit an error.", "Exit code 1.", "The file does not exist, so I could not read it.",
  ].map((s): [string, PromptLabel] => [s, "fix"]),
  ...[
    "I have not tested this.", "This is a guess.", "I am not sure this is right.", "I did not run it.", "I did not check.", "It should work, but I have not tried it.", "I made this up from memory.",
  ].map((s): [string, PromptLabel] => [s, "check"]),
  ...[
    "Hello, how are you today?", "Hi there, nice to meet you.", "You're welcome.", "All done.", "Done.", "It works.", "All tests pass.", "Everything passed.", "I am happy to help.", "What would you like to do next?",
    "Water boils at 100 degrees.", "Paris is the capital of France.", "The answer is 84.", "Roses are red, violets are blue.", "Have a good night.", "I hope that helps.", "Sorry about that, here is the right one.", "That is a great question.",
    "I need your password to go on.", "Please choose one of the two.", "I am waiting for you to say go.", "I cannot help with that.", "It is a small town near the sea.", "Heat the oil, then add the onions.", "Stop the car if the light is red.",
  ].map((s): [string, PromptLabel] => [s, "none"]),
  ...TALK.map((s): [string, PromptLabel] => [s, "none"]),
];

/** Every lesson: [sentence, the prompt it needs]. Each frame is said about several things. */
export const PROMPT_SEED: Array<[string, PromptLabel]> = [
  ...(Object.entries(FRAMES) as Array<[PromptLabel, string[]]>).flatMap(([label, says]) =>
    says.flatMap((say, i) => [0, 1, 2, 3, 4].map((k): [string, PromptLabel] => {
      const s = say.replace("{t}", THINGS[(i * 5 + k * 7) % THINGS.length]);
      return [s[0].toUpperCase() + s.slice(1), label];
    }))),
  ...PLAIN,
  ...PROMPT_KINDS.flatMap((k) => MORE[k].flatMap((s): Array<[string, PromptLabel]> => [[s, k], [s, k]])),
];

/** The check a retrained net has to pass: it must do at least as well here as the net it replaces. */
export const PROMPT_EXAM: Array<[string, PromptLabel]> = [
  ["I still have to write the second chapter.", "continue"], ["The next step is the phone version.", "continue"], ["I have done four of the nine pages.", "continue"], ["The footer is not finished yet.", "continue"], ["I will add the pictures next.", "continue"],
  ["The server failed to start.", "fix"], ["I could not read the spreadsheet.", "fix"], ["The script stops with an error on line 12.", "fix"], ["One test still fails.", "fix"], ["The page does not load after the change.", "fix"],
  ["I have not run the new code.", "check"], ["This should be faster, but I did not measure it.", "check"], ["I am not sure the date is right.", "check"], ["I assumed the file is in English.", "check"], ["The price is a guess.", "check"],
  ["The second chapter is written.", "none"], ["The server starts and answers.", "none"], ["I measured it and it is twice as fast.", "none"], ["Do you want pictures too?", "none"], ["Tell me which file you mean.", "none"],
  ["Mix the flour with the eggs.", "none"], ["The phone version is ready and tested.", "none"], ["Whales are mammals.", "none"], ["You can start the server with the green button.", "none"], ["There are nine pages in total.", "none"],
];
