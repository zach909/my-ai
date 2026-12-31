/**
 * The password detector: finds passwords, PINs, one-time codes and keys in text, and puts "[password hidden]" (or PIN,
 * code, key) in their place before the AI reads the text or remembers it.
 *
 *   hideTyped(text)   for what a person wrote. Also takes "my password is banana" and "the pin is 4821".
 *   hideFound(text)   for files, tool results, web pages and code. Only takes what can hardly be anything else, so code
 *                     that handles passwords (`password: string`, `password = form.password`) stays readable.
 *
 * It works on this computer, by rules, and keeps nothing: no list of what it found is written anywhere. It is not
 * perfect. A password with nothing around it that says so ("banana") is not seen, and a word that only looks like one
 * can be hidden, which is why the chat page has "Send it anyway".
 *
 * On unless NEUROCLAW_PASSWORD_DETECTOR=off. docs/PASSWORD_DETECTOR.md
 */

export type SecretKind = "password" | "PIN" | "code" | "key";
export interface FoundSecret { start: number; end: number; kind: SecretKind }

export const passwordDetectorOn = (env: NodeJS.ProcessEnv = process.env): boolean =>
  !/^(0|off|false|no)$/i.test((env.NEUROCLAW_PASSWORD_DETECTOR ?? "").trim());

/**
 * Where the secrets are, first to last, none overlapping. `sure`: only what can hardly be anything else.
 *
 * The chat page runs this same function (its source is put into the page), so it uses nothing from outside itself,
 * and no lookbehind: an older WebKit refuses the whole script for one. Every repeat has a limit, so a long text stays fast.
 */
export function findSecrets(text: string, sure = false): FoundSecret[] {
  const found: Array<{ start: number; end: number; kind: SecretKind }> = [];
  const add = (start: number, value: string, kind: SecretKind): void => { if (value) found.push({ start, end: start + value.length, kind }); };
  /** Every match of `re`, whose first group is what comes before the value and whose second is the value. */
  const each = (re: RegExp, use: (start: number, value: string, m: RegExpExecArray) => void): void => {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) { use(m.index + m[1].length, m[2], m); if (m[0] === "") re.lastIndex++; }
  };
  const strong = /[!@#$%^&*?+=~|]/;
  const said = new Set(("wrong correct incorrect required optional needed not too very the a an my your our his her its their this that these those it in on at to for from with of or and as by so if when " +
    "weak strong invalid valid missing empty blank hidden safe unsafe secure insecure secret private public unknown known long short same different right okay fine good great bad easy hard simple awesome " +
    "what where who why how here there gone lost old new now just still also only never always already really pretty kind sort about being null undefined true false none string text number boolean any " +
    "important sensitive case enough stored saved visible plain unique random common default broken stolen ready done available incomplete identical longer shorter stronger weaker better worse " +
    "something anything nothing everything someone mine yours ours both all some password passwords passcode passphrase username email login account word words forgot reset").split(" "));
  const standIn = /^(?:\*+|•+|\.{3,}|x{3,}|_+|-+|<[^>]*>|\$\{?\w+\}?|%\w+%|\{\{?[^}]*\}?\}|(?:your|my|new|old|some|the|example|change|enter|test)[-_ ]?\w{0,12}(?:pass|key|token|secret)\w{0,8}|change_?me)$/i;
  const algorithm = /^(?:sha-?\d+|md5|bcrypt\w*|scrypt|argon2\w*|pbkdf2|base64|utf-?8|aes-?\d+)$/i;
  const counted = /^\s*[-–]?\s*(?:or more |to \d+ )?(?:char|digit|letter|symbol|word|minute|day|hour|time|year|month|second|try|tries|attempt|step|%)/i;

  /** Whether what follows "password is" or "password:" is a password. `worded`: it came after "is", not a sign. */
  const isPassword = (value: string, quoted: boolean, worded: boolean, at: number): boolean => {
    if (value.length < 4 || standIn.test(value) || algorithm.test(value)) return false;
    if (/hidden\]?$/.test(value) || /^\[(?:password|PIN|code|key)$/.test(value)) return false;
    const digit = /\d/.test(value), letter = /[^\W\d_]/.test(value) || /[^\x00-\x7f]/.test(value), sign = strong.test(value);
    const after = text.slice(at + value.length, at + value.length + 40);
    if (!quoted && (sure || !worded)) {
      // Code: a call, a type, a place in an object, a variable.
      if (/[(){}<>[\]]|^\$|=>|[=!]==?/.test(value) || /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(value)) return false;
    }
    if (sure) return value.length >= 6 && !/\s/.test(value) && ((digit && letter) || (sign && letter)) && !/^[a-z]+(?:[A-Z][a-z]+)+\d?$/.test(value);
    if (digit) return !counted.test(after) && !/^\d+[-–]?(?:\d+)?[-–]?(?:char|digit|letter|day|min|hour)/i.test(value);
    if (sign && letter) return !/^[a-z']+[?!]+$/i.test(value) || !said.has(value.replace(/[?!]+$/, "").toLowerCase());
    if (quoted) return letter && !/pass|enter|type|choose/i.test(value) && !said.has(value.toLowerCase());
    // Letters alone: a word. It is the password when it ends the sentence and is not something one says about a password.
    if (!/^[^\W\d_]+$/u.test(value) && !/^[\p{L}]+$/u.test(value)) return false;
    if (said.has(value.toLowerCase()) || /(?:ed|ing|ly|able|ible)$/i.test(value)) return false;
    const from = text.lastIndexOf("\n", at) + 1, to = text.indexOf("\n", at);
    if (/;\s*$|=>|\b(?:const|let|var|function|return|def|elif|import)\b|[{}()]/.test(text.slice(Math.max(from, at - 200), to < 0 ? at + 200 : Math.min(to, at + 200)))) return false;
    return /^\s*(?:$|\n|[.,;!?)]|(?:and|but|thanks|please)\b)/i.test(after);
  };
  /** A bare value without the punctuation of the sentence around it. */
  const trimmed = (v: string): string => v.replace(/[.,;:)\]}'"`]+$/, "");
  /** What a rule caught: "quoted", or up to the next space. Null when it is a stand-in that is already there. */
  const valueAt = (start: number, raw: string): { at: number; value: string; quoted: boolean } => {
    const q = /^(["'`“])([^"'`”\n]{1,200})["'`”]/.exec(text.slice(start, start + 203));
    return q ? { at: start + 1, value: q[2], quoted: true } : { at: start, value: trimmed(raw.replace(/^["'`“]/, (c) => { start += c.length; return ""; })), quoted: false };
  };
  const forWhat = "(?:[ \\t]+(?:for|to|on|of)[ \\t][^\\n:=]{1,40}?)?";
  const sep = "(?:[ \\t]*(?::=|=>|[:=])\\s{0,3}|[ \\t]+(?:is|was)(?:[ \\t]+(?:now|still))?:?[ \\t]+)";

  // Keys that say what they are by how they begin.
  each(/()(-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[^]{0,20000}?-----END [A-Z ]{0,30}PRIVATE KEY-----)/g, (s, v) => add(s, v, "key"));
  each(/(^|[^A-Za-z0-9])((?:sk|pk|rk)[-_][-_A-Za-z0-9]{20,300}|gh[opsur]_[A-Za-z0-9]{20,300}|github_pat_\w{20,300}|glpat-[-\w]{16,100}|xox[abeprs]-[-A-Za-z0-9]{16,300}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[-\w]{30,60}|hf_[A-Za-z0-9]{24,100}|npm_[A-Za-z0-9]{30,60}|eyJ[-\w]{10,2000}\.eyJ[-\w]{10,4000}\.[-\w]{10,2000})/g,
    (s, v) => { if (/\d/.test(v)) add(s, v, "key"); });
  each(/(\bBearer\s{1,3}|\bAuthorization:\s{0,3}Basic\s{1,3})([A-Za-z0-9._~+/-]{16,4000}=*)/gi, (s, v) => { if (/\d/.test(v)) add(s, v, "key"); });
  // https://name:password@host
  each(/(\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s:@/]{0,64}:)([^\s@/]{3,128})(?=@)/gi, (s, v) => { if (!standIn.test(v) && !/^(?:pass(?:word)?|pwd|secret)$/i.test(v) && !/[<>{}]|hidden\]/.test(v)) add(s, v, "password"); });
  // On a command line.
  each(/(--(?:password|passwd|pass|token|api-key)(?:=|[ \t]{1,3})|\bsshpass[ \t]{1,3}-p[ \t]{0,3}|\bcurl\b[^\n]{0,200}?[ \t](?:-u|--user)[ \t]{1,3}["']?[^\s:"']{1,64}:)(\S{4,200})/gi, (s, raw) => {
    const v = valueAt(s, raw);
    if (/\d/.test(v.value) && !/^\d+$/.test(v.value) && !standIn.test(v.value) && !/[<>{}$()[\]]/.test(v.value)) add(v.at, v.value, "password");
  });
  // "password: ...", "DB_PASSWORD=...", "the password for the wifi is ..."
  each(new RegExp(`((?:pass[ _-]?(?:word|code|phrase)|passwd|pwd|\\bpass)s?\\d{0,2}["'\`]?${forWhat}${sep})(\\S{1,200})`, "gi"), (s, raw, m) => {
    const v = valueAt(s, raw), worded = /\s(?:is|was)(?:\s+(?:now|still))?:?\s+$/i.test(m[1]);
    // On the next line only when it cannot be the next label.
    if (/\n/.test(m[1]) && !/\d/.test(v.value)) return;
    if (isPassword(v.value, v.quoted, worded, v.at)) add(v.at, v.value, "password");
  });
  // API keys and tokens by their label.
  each(new RegExp(`((?:api[ _-]?key|(?:access|auth|bearer|refresh|client|secret|private|session|app|bot)[ _-]?(?:key|token|secret)|\\bsecret|\\btoken)["'\`]?${forWhat}${sep})(\\S{12,400})`, "gi"), (s, raw) => {
    const v = valueAt(s, raw);
    if (v.value.length >= (sure ? 16 : 12) && /\d/.test(v.value) && /[A-Za-z]/.test(v.value) && /^[\w+/=.~:!@#$%^&*-]+$/.test(v.value) && !standIn.test(v.value) && !/^(?:https?:|[./~])/.test(v.value)) add(v.at, v.value, "key");
  });

  if (!sure) {
    // PINs and one-time codes: numbers.
    each(new RegExp(`(\\b(?:pin(?:[ -]?(?:code|number))?|passcode|(?:security|verification|auth(?:entication|enticator)?|log-?in|sign-in|one[- ]time|access|door|alarm|gate|garage|unlock|2fa|confirmation|lock)[ -]code|otp|cvv2?|cvc)${forWhat}${sep}["'\`]?)(\\d{3}[ -]\\d{3}|\\d{3,8})(?![\\d.]\\d|\\d)`, "gi"),
      (s, v, m) => { if (!counted.test(text.slice(s + v.length, s + v.length + 20))) add(s, v, /^\s*(?:pin|passcode)/i.test(m[1]) ? "PIN" : "code"); });
    each(/()\b(\d{3}[ -]\d{3}|\d{4,8})(?= is (?:your|my) (?:[\w-]{1,20} ){0,4}(?:code|pin|passcode|otp)\b)/gi, (s, v) => add(s, v, "code"));
    // "hunter2 is my password", "use hunter2 as the password"
    each(/(^|\s)(\S{4,64})(?=\s+(?:is|was|as)\s+(?:my|our|the|his|her|their|a)\s+(?:[\w-]{1,20}\s+){0,3}(?:password|passcode|passphrase|login)\b)/gi, (s, raw) => {
      const v = valueAt(s, raw);
      if ((/\d/.test(v.value) || strong.test(v.value.slice(0, -1))) && !standIn.test(v.value) && !/hidden$/.test(v.value)) add(v.at, v.value, "password");
    });
    // "wifi password hunter22"
    each(/(\b(?:pass[ _-]?(?:word|code|phrase)|passwd|pwd)[ \t]{1,3})(\S{5,64})/gi, (s, raw) => {
      const v = valueAt(s, raw);
      if (/\d/.test(v.value) && /[A-Za-z]/.test(v.value) && !/[(){}<>[\]]|^#|^v?\d+(?:\.\d+)+/.test(v.value) && isPassword(v.value, true, true, v.at)) add(v.at, v.value, "password");
    });
    // A phrase of words: "recovery phrase: apple river ...", "passphrase is correct horse battery staple"
    each(new RegExp(`((?:(?:seed|recovery|backup|secret)[ -]?phrase|mnemonic|pass[ -]?(?:phrase|word))${forWhat}${sep}["'\`]?)([a-z]{2,12}(?:[ \\t]{1,2}[a-z]{2,12}){3,23})(?=["'\`.!]?[ \\t]*(?:\\n|$))`, "gi"), (s, v, m) => {
      const phrase = !/^pass[ -]?word/i.test(m[1]);
      if (!v.split(/\s+/).some((w) => (phrase ? /^(?:the|a|an|and|or|not|to|of|for|your|my|in|on|it|this|that|at|least|with|only)$/i.test(w) : said.has(w.toLowerCase())) || /^(?:be|is|are|was|must|should|can|will|has|have|do|does|you|we|they|no|i)$/i.test(w))) add(s, v, "password");
    });
    // Nothing says it is one, but it looks like nothing else: every kind of character in one piece, a sign in the middle of it.
    each(/(^|[\s"'`“])([^\s"'`“”]{8,64})(?=$|[\s"'`”])/g, (s, raw) => {
      const v = trimmed(raw), alone = text.trim() === raw;
      if (!/\d/.test(v) || !/[a-z]/.test(v) || /[(){}<>[\]=;\\|]|:\/\/|^[@#$/.~&+-]|@[\w-]+\.\w|\w\/\w/.test(v)) return;
      if (alone ? /[!@#$%&]/.test(v) : /[A-Z]/.test(v) && /[^!@#$][!@#$]+[^!@#$]/.test(v)) add(s, v, "password");
    });
  }

  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Array<{ start: number; end: number; kind: SecretKind }> = [];
  for (const f of found) {
    const last = out[out.length - 1];
    if (last && f.start < last.end) last.end = Math.max(last.end, f.end); else out.push(f);
  }
  return out;
}

/** The text with each secret replaced by what it was, and how many there were. Runs in the page too. */
export function hideSecrets(text: string, found: FoundSecret[]): { text: string; hidden: number } {
  let out = "", at = 0;
  for (const f of found) { out += text.slice(at, f.start) + "[" + f.kind + " hidden]"; at = f.end; }
  return { text: out + text.slice(at), hidden: found.length };
}

/** What a stand-in looks like: a tool that writes one into a file would write over the real password. */
export const HIDDEN_MARK = /\[(?:password|PIN|code|key) hidden\]/;

/** What a person wrote, without its passwords. */
export const hideTyped = (text: string): string => (text && passwordDetectorOn() ? hideSecrets(text, findSecrets(text)).text : text);
/** A file, a tool result, a page or code, without what is surely a password or key. */
export const hideFound = (text: string): string => (text && passwordDetectorOn() ? hideSecrets(text, findSecrets(text, true)).text : text);
/** One line of a chat: what the person wrote, or the AI's answer (often code). */
export const hideLine = (role: string, text: string): string => (role === "user" ? hideTyped(text) : hideFound(text));
