/**
 * A reader for EDF and EDF+ files (European Data Format), the format EEG recordings such as PhysioNet's come in.
 * Written here from the format's published layout, Node built-ins only:
 *   fixed header (256 bytes): version, patient, recording, start date/time, header size, reserved ("EDF+C"/"EDF+D"),
 *     number of data records, record duration (s), number of signals ns
 *   per-signal headers (ns x 256 bytes, field by field): label 16, transducer 80, physical dimension 8, physical min 8,
 *     physical max 8, digital min 8, digital max 8, prefiltering 80, samples per record 8, reserved 32
 *   data records: for each record, each signal's samples as little-endian int16
 * EDF+ adds an "EDF Annotations" signal holding time-stamped annotation lists (TALs): +onset[\x15duration]\x14text\x14..\0
 */

const ascii = (b, from, len) => b.toString('latin1', from, from + len).trim();

/** Parse an EDF/EDF+ file's bytes. Returns { signals: [{ label, rate, physDim, data: Float32Array }], annotations, duration } */
export function readEDF(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 256) throw new Error('not an EDF file: shorter than its header');
  const headerBytes = Number(ascii(buf, 184, 8)), reserved = ascii(buf, 192, 44);
  let nRecords = Number(ascii(buf, 236, 8));
  const recDur = Number(ascii(buf, 244, 8)), ns = Number(ascii(buf, 252, 4));
  if (!Number.isFinite(ns) || ns <= 0 || headerBytes !== 256 + ns * 256) throw new Error('not an EDF file: bad header');
  const field = (offset, width, i) => ascii(buf, 256 + offset * ns + i * width, width);
  // offsets (in units of ns) of each per-signal field
  const off = { label: 0, trans: 16, dim: 96, pmin: 104, pmax: 112, dmin: 120, dmax: 128, pre: 136, spr: 216 };
  const sig = [];
  for (let i = 0; i < ns; i++) {
    const s = {
      label: field(off.label, 16, i), physDim: field(off.dim, 8, i),
      pmin: Number(field(off.pmin, 8, i)), pmax: Number(field(off.pmax, 8, i)),
      dmin: Number(field(off.dmin, 8, i)), dmax: Number(field(off.dmax, 8, i)),
      spr: Number(field(off.spr, 8, i)),
    };
    s.gain = (s.pmax - s.pmin) / ((s.dmax - s.dmin) || 1); s.offset = s.pmin - s.gain * s.dmin;
    sig.push(s);
  }
  const recBytes = sig.reduce((a, s) => a + s.spr * 2, 0);
  if (nRecords < 0) nRecords = Math.floor((buf.length - headerBytes) / recBytes);   // -1 = unknown while recording
  nRecords = Math.min(nRecords, Math.floor((buf.length - headerBytes) / recBytes));
  const isAnn = (s) => s.label === 'EDF Annotations';
  const out = sig.map((s) => (isAnn(s) ? null : new Float32Array(s.spr * nRecords)));
  const annotations = [];
  let p = headerBytes;
  for (let r = 0; r < nRecords; r++) {
    for (let i = 0; i < ns; i++) {
      const s = sig[i];
      if (isAnn(s)) { annotations.push(...parseTALs(buf.subarray(p, p + s.spr * 2))); p += s.spr * 2; continue; }
      const dst = out[i], base = r * s.spr;
      for (let k = 0; k < s.spr; k++, p += 2) dst[base + k] = buf.readInt16LE(p) * s.gain + s.offset;
    }
  }
  const signals = sig.map((s, i) => (isAnn(s) ? null : { label: s.label, rate: s.spr / recDur, physDim: s.physDim, data: out[i] })).filter(Boolean);
  return { edfPlus: reserved.startsWith('EDF+'), duration: nRecords * recDur, signals,
    annotations: annotations.filter((a) => a.text !== '').sort((a, b) => a.onset - b.onset) };
}

/** Time-stamped annotation lists from one record's annotation bytes. */
export function parseTALs(bytes) {
  const out = [], s = Buffer.from(bytes).toString('latin1');
  for (const tal of s.split('\0')) {
    if (!tal || (tal[0] !== '+' && tal[0] !== '-')) continue;
    const parts = tal.split('\x14');
    const [onsetS, durS] = parts[0].split('\x15');
    const onset = Number(onsetS), duration = durS ? Number(durS) : 0;
    for (const text of parts.slice(1)) if (text) out.push({ onset, duration, text });
    if (parts.slice(1).every((t) => !t)) out.push({ onset, duration, text: '' });   // the record's time keeper
  }
  return out;
}

/** Write a small EDF+ file (used by the tests to check the reader against known numbers). */
export function writeEDF({ signals, annotations = [], recordSeconds = 1 }) {
  const rate = signals[0].rate, nRec = Math.floor(signals[0].data.length / (rate * recordSeconds));
  const annSpr = 60, all = [...signals.map((s) => ({ ...s, spr: rate * recordSeconds })), { label: 'EDF Annotations', spr: annSpr }];
  const ns = all.length, hdr = Buffer.alloc(256 + 256 * ns, ' ');
  const put = (str, at, len) => hdr.write(String(str).slice(0, len).padEnd(len, ' '), at, 'latin1');
  put('0', 0, 8); put('X X X X', 8, 80); put('Startdate X X X X', 88, 80); put('01.01.26', 168, 8); put('00.00.00', 176, 8);
  put(256 + 256 * ns, 184, 8); put('EDF+C', 192, 44); put(nRec, 236, 8); put(recordSeconds, 244, 8); put(ns, 252, 4);
  const f = (offset, width, i, v) => put(v, 256 + offset * ns + i * width, width);
  all.forEach((s, i) => {
    const ann = s.label === 'EDF Annotations';
    f(0, 16, i, s.label); f(16, 80, i, ''); f(96, 8, i, ann ? '' : 'uV');
    f(104, 8, i, ann ? -1 : -3276.8); f(112, 8, i, ann ? 1 : 3276.7); f(120, 8, i, -32768); f(128, 8, i, 32767);
    f(136, 80, i, ''); f(216, 8, i, s.spr); f(224, 32, i, '');
  });
  const recs = [];
  for (let r = 0; r < nRec; r++) {
    for (const s of all) {
      const b = Buffer.alloc(s.spr * 2);
      if (s.label === 'EDF Annotations') {
        let tal = `+${r * recordSeconds}\x14\x14\0`;
        for (const a of annotations.filter((x) => x.onset >= r * recordSeconds && x.onset < (r + 1) * recordSeconds)) tal += `+${a.onset}\x15${a.duration}\x14${a.text}\x14\0`;
        b.write(tal.slice(0, s.spr * 2), 0, 'latin1');
      } else {
        for (let k = 0; k < s.spr; k++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(s.data[r * s.spr + k] * 10))), k * 2);
      }
      recs.push(b);
    }
  }
  return Buffer.concat([hdr, ...recs]);
}
