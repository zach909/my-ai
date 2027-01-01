import { describe, expect, it } from 'vitest';
import { findSecrets, hideFound, hideSecrets, hideTyped } from '../../models && skills/core/password-detector';

// Made-up values, put together here so no key-shaped text stands in the file.
const GH = 'ghp' + '_' + 'a1B2'.repeat(9);
const PEM = (w: string) => `-----${w} PRIVATE KEY-----`;

describe('what a person types', () => {
  it.each([
    ['my password is hunter2', 'my password is [password hidden]'],
    ['My wifi password is banana.', 'My wifi password is [password hidden].'],
    ['Password: Tr0ub4dor&3', 'Password: [password hidden]'],
    ['the password for the router is blue42, write it down', 'the password for the router is [password hidden], write it down'],
    ['password for github: correct1horse', 'password for github: [password hidden]'],
    ['password = "my dog rex 7"', 'password = "[password hidden]"'],
    ['wifi password hunter22 please', 'wifi password [password hidden] please'],
    ['hunter2! is my old password', '[password hidden] is my old password'],
    ['use S3cret! as the password', 'use [password hidden] as the password'],
    ['Password:\nhunter22', 'Password:\n[password hidden]'],
    ['passphrase is correct horse battery staple', 'passphrase is [password hidden]'],
    ['recovery phrase: apple river stone cloud lamp tiger ocean maple ring dust fox pearl', 'recovery phrase: [password hidden]'],
    ['my bank pin is 9137 zebra', 'my bank pin is [PIN hidden] zebra'],
    ['482913 is your verification code', '[code hidden] is your verification code'],
    ['The door code is 4471', 'The door code is [code hidden]'],
    ['Zk7!pQ2x', '[password hidden]'],
    ['try Zk7!pQ2xLm on it', 'try [password hidden] on it'],
    [`here ${GH} ok`, 'here [key hidden] ok'],
  ])('%s', (typed, want) => { expect(hideTyped(typed)).toBe(want); });

  it.each([
    'my password is wrong', 'I forgot my password', 'The password is not working.', 'what is my password?', 'this is my password manager',
    'password is required', 'The password must be 12 characters', 'the password is 12 characters long', 'a password is 8-12 characters',
    'Add password detector for pryvisy', 'is the password case-sensitive?', 'my password is expired', 'The password is stored with bcrypt',
    'Hash the password SHA256 first', 'token = 128 and max_tokens: 4096', 'the pin is broken', 'the status code is 404',
    'email zach@example.com about it', 'see https://example.com/a?b=C3d!e', 'version v2.1.0-beta is out', 'Solve 3x+4=19 for x', 'PR #1239 was merged on Dec31',
    'const password = supplied;', 'function login(password: string) { return hash(password); }', 'password: process.env.PW', 'my password is [password hidden]',
    'password: ********', 'http://localhost:3000/@vite', 'Password: <your password>',
  ])('leaves alone: %s', (typed) => { expect(hideTyped(typed)).toBe(typed); });
});

describe('files, tool results and code', () => {
  it.each([
    ['DB_PASSWORD=pa55-word-x', 'DB_PASSWORD=[password hidden]'],
    ['{"password": "hunter22", "user": "zach"}', '{"password": "[password hidden]", "user": "zach"}'],
    ['postgres://zach:hunter22@db/app', 'postgres://zach:[password hidden]@db/app'],
    ['mysql --password=hunter22 x', 'mysql --password=[password hidden] x'],
    [`${PEM('BEGIN')}\nabc\n${PEM('END')}`, '[key hidden]'],
    [`token: ${GH}`, 'token: [key hidden]'],
  ])('%s', (text, want) => { expect(hideFound(text)).toBe(want); });

  it.each([
    'password: string;', 'const password = form.password;', 'await login(user, password)', "label: 'Password', type: 'password'", 'if (password === other) x();',
    'password = hashPassword(raw2)', 'my password is banana', 'the pin is 4821', '<input id="password" name="password2" type="password">', "passwordLabel: 'Type it'",
    'const token = readToken2(req)', 'password: newPassword2,',
  ])('leaves alone: %s', (text) => { expect(hideFound(text)).toBe(text); });
});

describe('how it runs', () => {
  it('gives the same text back a second time', () => {
    const once = hideTyped('my password is hunter2 and the pin is 4821');
    expect(once).toBe('my password is [password hidden] and the pin is [PIN hidden]');
    expect(hideTyped(once)).toBe(once);
    expect(hideFound(once)).toBe(once);
  });
  it('works from its source alone, as in the page', () => {
    const find = new Function(`return (${findSecrets.toString()})`)() as typeof findSecrets;
    const hide = new Function(`return (${hideSecrets.toString()})`)() as typeof hideSecrets;
    expect(hide('my password is hunter2', find('my password is hunter2'))).toEqual({ text: 'my password is [password hidden]', hidden: 1 });
  });
  it('stays fast on long text', () => {
    const t0 = Date.now();
    for (const s of ['a'.repeat(300_000), 'password '.repeat(30_000), 'password for '.repeat(20_000), 'aB1!'.repeat(60_000), 'curl '.repeat(40_000), 'a:'.repeat(100_000), 'http://'.repeat(30_000), '-----BEGIN PRIVATE KEY-----'.repeat(300)]) { hideTyped(s); hideFound(s); }
    expect(Date.now() - t0).toBeLessThan(4000);
  });
  it('can be switched off', () => {
    process.env.NEUROCLAW_PASSWORD_DETECTOR = 'off';
    try { expect(hideTyped('my password is hunter2')).toBe('my password is hunter2'); } finally { delete process.env.NEUROCLAW_PASSWORD_DETECTOR; }
  });
});
