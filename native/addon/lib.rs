//! `neuroclaw.node`: the Rust kernels as a Node-API addon, loaded the same
//! way by Node and by Bun. Standard library only: the Node-API functions are
//! declared by hand below (they live in the running node/bun process and are
//! found when the addon is loaded), so there is no binding crate and no Cargo.
//! Built by `node scripts/build-native.mjs --addon`.
//!
//! Exports:
//!   kind() -> "native-avx2" | "native-neon-dot" | "native"
//!   setMeshThreads(n): the most threads hyperRows and the others may use
//!   matmul(mem: Uint8Array, w, s, xq, xs, y, rows, cols, ntok, ystride)
//!     the q8 matmul over `mem` (a view of the model's WebAssembly memory),
//!     every pointer a byte offset into it, exactly as kernel.ts takes them.
//!   swigluQ8(mem, w, s, xq, xs, ffn, cols, ntok, aq, as, i0, i1)
//!     the fused island half (native/fused.rs): gate and up rows i0..i1 dotted
//!     with the input, silu(gate)*up, quantized to 8 bits into aq/as; offsets
//!     into `mem` like matmul. i0, i1 multiples of 32 (a thread's slice).
//!   addRows(mem, w, s, g: Float32Array, out: Float32Array, count)
//!     the way back through the output layer (native/grad.rs); w and s offsets
//!     into `mem` like matmul; g and out hold `count` sums one after the other.
//!   hyperRows(...), numericUpdate(...), ojaLearn(...)
//!     the two hot loops of HyperDimensionalEngine.settle() (native/hyper.rs);
//!     arguments as in native-kernels.ts, every array checked for type and size.

#[path = "../q8.rs"]
mod q8;
#[path = "../hyper.rs"]
mod hyper;
#[path = "../fused.rs"]
mod fused;
#[path = "../grad.rs"]
mod grad;

use std::ffi::{c_char, c_void};
use std::ptr;

type Env = *mut c_void;
type Value = *mut c_void;
type CallbackInfo = *mut c_void;
type Status = i32;
type Callback = unsafe extern "C" fn(Env, CallbackInfo) -> Value;

const OK: Status = 0;

extern "C" {
    fn napi_create_function(env: Env, name: *const c_char, len: usize, cb: Callback, data: *mut c_void, out: *mut Value) -> Status;
    fn napi_set_named_property(env: Env, obj: Value, name: *const c_char, value: Value) -> Status;
    fn napi_get_cb_info(env: Env, info: CallbackInfo, argc: *mut usize, argv: *mut Value, this: *mut Value, data: *mut *mut c_void) -> Status;
    fn napi_get_value_int64(env: Env, value: Value, out: *mut i64) -> Status;
    fn napi_get_typedarray_info(env: Env, value: Value, kind: *mut i32, len: *mut usize, data: *mut *mut c_void, buffer: *mut Value, offset: *mut usize) -> Status;
    fn napi_create_string_utf8(env: Env, s: *const c_char, len: usize, out: *mut Value) -> Status;
    fn napi_get_value_double(env: Env, value: Value, out: *mut f64) -> Status;
    fn napi_create_double(env: Env, value: f64, out: *mut Value) -> Status;
    fn napi_typeof(env: Env, value: Value, out: *mut i32) -> Status;
    fn napi_throw_range_error(env: Env, code: *const c_char, msg: *const c_char) -> Status;
}

unsafe fn throw(env: Env, msg: &str) -> Value {
    let mut m = msg.as_bytes().to_vec();
    m.push(0);
    napi_throw_range_error(env, ptr::null(), m.as_ptr() as *const c_char);
    ptr::null_mut()
}

unsafe extern "C" fn js_kind(env: Env, _info: CallbackInfo) -> Value {
    let k = q8::kind();
    let mut out = ptr::null_mut();
    napi_create_string_utf8(env, k.as_ptr() as *const c_char, k.len(), &mut out);
    out
}

unsafe extern "C" fn js_set_mesh_threads(env: Env, info: CallbackInfo) -> Value {
    let mut a = Args::new(env, info, 1);
    let n = a.size(0);
    if let Some(e) = a.done() { return e; }
    hyper::set_max_threads(n);
    ptr::null_mut()
}

unsafe extern "C" fn js_matmul(env: Env, info: CallbackInfo) -> Value {
    let mut argc: usize = 10;
    let mut argv: [Value; 10] = [ptr::null_mut(); 10];
    if napi_get_cb_info(env, info, &mut argc, argv.as_mut_ptr(), ptr::null_mut(), ptr::null_mut()) != OK || argc < 10 {
        return throw(env, "matmul needs (mem, w, s, xq, xs, y, rows, cols, ntok, ystride)");
    }
    let mut base: *mut c_void = ptr::null_mut();
    let mut len: usize = 0;
    let mut kind: i32 = 0;
    if napi_get_typedarray_info(env, argv[0], &mut kind, &mut len, &mut base, ptr::null_mut(), ptr::null_mut()) != OK || base.is_null() {
        return throw(env, "matmul: first argument must be a Uint8Array over the model memory");
    }
    let mut a = [0i64; 9];
    for i in 0..9 {
        if napi_get_value_int64(env, argv[i + 1], &mut a[i]) != OK || a[i] < 0 {
            return throw(env, "matmul: offsets and sizes must be non-negative numbers");
        }
    }
    let [w, s, xq, xs, y, rows, cols, ntok, ystride] = a.map(|v| v as usize);
    if cols % q8::GROUP != 0 {
        return throw(env, "matmul: cols must be a multiple of 32");
    }
    // Everything the loop touches must lie inside the memory.
    let ng = cols / q8::GROUP;
    let fits = |off: usize, bytes: usize| off.checked_add(bytes).map_or(false, |end| end <= len);
    let ok = rows == 0 || ntok == 0 || (
        fits(w, rows * cols) && fits(s, rows * ng * 4) && fits(xq, ntok * cols) && fits(xs, ntok * ng * 4)
        && fits(y, ((ntok - 1) * ystride + rows) * 4)
        && s % 4 == 0 && xs % 4 == 0 && y % 4 == 0);
    if !ok {
        return throw(env, "matmul: a range falls outside the memory or is misaligned");
    }
    let b = base as *mut u8;
    q8::matmul_raw(b.add(w) as *const i8, b.add(s) as *const f32, b.add(xq) as *const i8, b.add(xs) as *const f32,
                   b.add(y) as *mut f32, rows, cols, ntok, ystride);
    ptr::null_mut()
}

// ---- typed-array arguments ------------------------------------------------

const UINT8: i32 = 1;
const INT32: i32 = 5;
const FLOAT32: i32 = 7;
const FLOAT64: i32 = 8;
const NAPI_NULL: i32 = 1;
const NAPI_UNDEFINED: i32 = 0;

/// Reads a call's arguments, remembering the first thing wrong with them.
struct Args {
    env: Env,
    argv: Vec<Value>,
    err: Option<String>,
}

impl Args {
    unsafe fn new(env: Env, info: CallbackInfo, want: usize) -> Args {
        let mut argc = want;
        let mut argv = vec![ptr::null_mut(); want];
        let mut a = Args { env, argv: Vec::new(), err: None };
        if napi_get_cb_info(env, info, &mut argc, argv.as_mut_ptr(), ptr::null_mut(), ptr::null_mut()) != OK || argc < want {
            a.err = Some(format!("expected {want} arguments"));
        }
        a.argv = argv;
        a
    }
    fn fail(&mut self, msg: String) {
        if self.err.is_none() {
            self.err = Some(msg);
        }
    }
    unsafe fn num(&mut self, i: usize) -> f64 {
        let mut v = 0f64;
        if self.err.is_none() && napi_get_value_double(self.env, self.argv[i], &mut v) != OK {
            self.fail(format!("argument {i} must be a number"));
        }
        v
    }
    unsafe fn size(&mut self, i: usize) -> usize {
        let v = self.num(i);
        if !(v >= 0.0 && v.fract() == 0.0 && v < 1e15) {
            self.fail(format!("argument {i} must be a whole number >= 0"));
            return 0;
        }
        v as usize
    }
    unsafe fn is_nullish(&self, i: usize) -> bool {
        let mut t = -1;
        napi_typeof(self.env, self.argv[i], &mut t);
        t == NAPI_NULL || t == NAPI_UNDEFINED
    }
    /// A typed array of element type `kind` holding at least `min` elements.
    unsafe fn array<T>(&mut self, i: usize, kind: i32, min: usize) -> &'static mut [T] {
        let mut t = -1;
        let mut len = 0usize;
        let mut data: *mut c_void = ptr::null_mut();
        if self.err.is_some() {
            return &mut [];
        }
        if napi_get_typedarray_info(self.env, self.argv[i], &mut t, &mut len, &mut data, ptr::null_mut(), ptr::null_mut()) != OK || t != kind {
            self.fail(format!("argument {i} has the wrong array type"));
            return &mut [];
        }
        if len < min {
            self.fail(format!("argument {i} holds {len} values, needs {min}"));
            return &mut [];
        }
        if len == 0 {
            return &mut [];
        }
        std::slice::from_raw_parts_mut(data as *mut T, len)
    }
    unsafe fn done(&self) -> Option<Value> {
        self.err.as_ref().map(|e| throw(self.env, e))
    }
}

/// Every receiver index in range.
fn indices_ok(which: &[i32], n: usize) -> bool {
    which.iter().all(|&i| i >= 0 && (i as usize) < n)
}

unsafe extern "C" fn js_hyper_rows(env: Env, info: CallbackInfo) -> Value {
    // (states, modW, addW, gain, scale, add, which|null, count, n, d, hyperGain, hyperAdd, hyperScale)
    let mut a = Args::new(env, info, 13);
    let n = a.size(8);
    let dd = a.size(9);
    let count = a.size(7);
    let (hg, ha, hs) = (a.num(10), a.num(11), a.num(12));
    let states = a.array::<f32>(0, FLOAT32, n * dd);
    let mod_w = a.array::<f32>(1, FLOAT32, n * n);
    let add_w = a.array::<f32>(2, FLOAT32, n * n);
    let gain = a.array::<f32>(3, FLOAT32, n * dd);
    let scale = a.array::<f32>(4, FLOAT32, n * dd);
    let add = a.array::<f32>(5, FLOAT32, n * dd);
    let which: Option<&[i32]> = if a.err.is_none() && a.is_nullish(6) {
        if count > n { a.fail("count is larger than the neuron count".into()); }
        None
    } else {
        let w = a.array::<i32>(6, INT32, count);
        if a.err.is_none() && !indices_ok(&w[..count], n) { a.fail("a receiver index is out of range".into()); }
        Some(w)
    };
    if let Some(e) = a.done() { return e; }
    hyper::hyper_rows(hyper::Shape { n, d: dd }, states, mod_w, add_w, gain, scale, add, which, count, hg, ha, hs);
    ptr::null_mut()
}

unsafe extern "C" fn js_numeric_update(env: Env, info: CallbackInfo) -> Value {
    // (states, connDiag, connShift, bias, connBiasRowSum|null, scale, gain, add, mean, waveTerm,
    //  next, drive, which, count, n, d, strength, invConnN, recordDrive, energy0) -> energy
    let mut a = Args::new(env, info, 20);
    let count = a.size(13);
    let n = a.size(14);
    let dd = a.size(15);
    let (strength, inv_conn_n, record, energy0) = (a.num(16), a.num(17), a.num(18), a.num(19));
    let nd = n * dd;
    let states = a.array::<f32>(0, FLOAT32, nd);
    let conn_diag = a.array::<f32>(1, FLOAT32, nd * n);
    let conn_shift = a.array::<f32>(2, FLOAT32, nd * n);
    let bias = a.array::<f32>(3, FLOAT32, nd);
    let cb: Option<&[f32]> = if a.err.is_none() && a.is_nullish(4) { None } else { Some(a.array::<f32>(4, FLOAT32, nd)) };
    let scale = a.array::<f32>(5, FLOAT32, nd);
    let gain = a.array::<f32>(6, FLOAT32, nd);
    let add = a.array::<f32>(7, FLOAT32, nd);
    let mean = a.array::<f32>(8, FLOAT32, dd);
    let wave = a.array::<f32>(9, FLOAT32, n);
    let next = a.array::<f32>(10, FLOAT32, nd);
    let drive = a.array::<f64>(11, FLOAT64, n);
    let which = a.array::<i32>(12, INT32, count);
    if a.err.is_none() && !indices_ok(&which[..count], n) { a.fail("a receiver index is out of range".into()); }
    if let Some(e) = a.done() { return e; }
    let inp = hyper::NumericIn { bias, conn_bias_row_sum: cb, scale, gain, add, mean, wave_term: wave, strength, inv_conn_n };
    let energy = hyper::numeric_update(hyper::Shape { n, d: dd }, states, conn_diag, conn_shift, &inp, next, drive,
                                       &which[..count], record != 0.0, energy0);
    let mut out = ptr::null_mut();
    napi_create_double(env, energy, &mut out);
    out
}

unsafe extern "C" fn js_oja_learn(env: Env, info: CallbackInfo) -> Value {
    // (states, selfStates, connDiag, connShift, rates, deltaSums, n, d, skipIdle)
    let mut a = Args::new(env, info, 9);
    let n = a.size(6);
    let dd = a.size(7);
    let skip = a.num(8);
    let nd = n * dd;
    let states = a.array::<f32>(0, FLOAT32, nd);
    let self_states = a.array::<f32>(1, FLOAT32, nd);
    let conn_diag = a.array::<f32>(2, FLOAT32, nd * n);
    let conn_shift = a.array::<f32>(3, FLOAT32, nd * n);
    let rates = a.array::<f32>(4, FLOAT32, n);
    let deltas = a.array::<f32>(5, FLOAT32, n);
    if let Some(e) = a.done() { return e; }
    hyper::oja_learn(hyper::Shape { n, d: dd }, states, self_states, conn_diag, conn_shift, rates, deltas, skip != 0.0);
    ptr::null_mut()
}

unsafe extern "C" fn js_wave_hear(env: Env, info: CallbackInfo) -> Value {
    // (prevWaveRe, prevWaveIm, connWaveGain, connWaveCos, connWaveSin, senderGain,
    //  netWaveWeightRe, netWaveWeightIm, netWaveBiasRe, netWaveBiasIm, connWaveBias, connWaveBiasIm,
    //  connWaveShift, waveBin, prevPoolRe, prevPoolIm, out, n, bins)
    let mut a = Args::new(env, info, 19);
    let n = a.size(17);
    let bins = a.size(18);
    let nn = n * n;
    let prev_wave_re = a.array::<f32>(0, FLOAT32, n);
    let prev_wave_im = a.array::<f32>(1, FLOAT32, n);
    let conn_gain = a.array::<f32>(2, FLOAT32, nn);
    let conn_cos = a.array::<f32>(3, FLOAT32, nn);
    let conn_sin = a.array::<f32>(4, FLOAT32, nn);
    let sender_gain = a.array::<f32>(5, FLOAT32, n);
    let net_weight_re = a.array::<f32>(6, FLOAT32, n);
    let net_weight_im = a.array::<f32>(7, FLOAT32, n);
    let net_bias_re = a.array::<f32>(8, FLOAT32, n);
    let net_bias_im = a.array::<f32>(9, FLOAT32, n);
    let conn_bias_re = a.array::<f32>(10, FLOAT32, nn);
    let conn_bias_im = a.array::<f32>(11, FLOAT32, nn);
    let conn_shift = a.array::<f32>(12, FLOAT32, nn);
    let wave_bin = a.array::<i32>(13, INT32, n);
    let prev_pool_re = a.array::<f32>(14, FLOAT32, bins);
    let prev_pool_im = a.array::<f32>(15, FLOAT32, bins);
    let out = a.array::<f64>(16, FLOAT64, n * 4);
    if a.err.is_none() && (bins == 0 || wave_bin[..n].iter().any(|&b| b < 0 || b as usize >= bins)) {
        a.fail("a wave bin is out of range".into());
    }
    if let Some(e) = a.done() { return e; }
    let w = hyper::WaveIn { prev_wave_re, prev_wave_im, conn_gain, conn_cos, conn_sin, sender_gain,
        net_weight_re, net_weight_im, net_bias_re, net_bias_im, conn_bias_re, conn_bias_im, conn_shift,
        wave_bin, prev_pool_re, prev_pool_im, bins };
    hyper::wave_hear(n, &w, out);
    ptr::null_mut()
}


unsafe extern "C" fn js_swiglu_q8(env: Env, info: CallbackInfo) -> Value {
    // (mem, w, s, xq, xs, ffn, cols, ntok, aq, as, i0, i1)
    let mut a = Args::new(env, info, 12);
    let mem: &mut [u8] = a.array(0, UINT8, 0);
    let v: Vec<usize> = (1..12).map(|i| a.size(i)).collect();
    if let Some(e) = a.done() {
        return e;
    }
    let (w, s, xq, xs, ffn, cols, ntok, aq, as_, i0, i1) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10]);
    let g = q8::GROUP;
    let len = mem.len();
    let fits = |off: usize, bytes: usize| off.checked_add(bytes).map_or(false, |end| end <= len);
    let ok = cols % g == 0 && ffn % g == 0 && i0 % g == 0 && i1 % g == 0 && i0 <= i1 && i1 <= ffn
        && s % 4 == 0 && xs % 4 == 0 && as_ % 4 == 0
        && (ntok == 0 || i1 == i0 || (fits(w, 2 * ffn * cols) && fits(s, 2 * ffn * cols / g * 4) && fits(xq, ntok * cols)
            && fits(xs, ntok * cols / g * 4) && fits(aq, ntok * ffn) && fits(as_, ntok * ffn / g * 4)));
    if !ok {
        return throw(env, "swigluQ8: a range falls outside the memory, is misaligned, or is not in groups of 32");
    }
    let b = mem.as_mut_ptr();
    fused::swiglu_q8_slice(b.add(w) as *const i8, b.add(s) as *const f32, b.add(xq) as *const i8, b.add(xs) as *const f32,
                           ffn, cols, ntok, b.add(aq) as *mut i8, b.add(as_) as *mut f32, i0, i1);
    ptr::null_mut()
}

unsafe extern "C" fn js_add_rows(env: Env, info: CallbackInfo) -> Value {
    // (mem, w, s, g, out, count)
    let mut a = Args::new(env, info, 6);
    let mem: &mut [u8] = a.array(0, UINT8, 0);
    let (w, s) = (a.size(1), a.size(2));
    let g: &mut [f32] = a.array(3, FLOAT32, 0);
    let out: &mut [f32] = a.array(4, FLOAT32, 0);
    let count = a.size(5);
    if let Some(e) = a.done() {
        return e;
    }
    if count == 0 || g.len() % count != 0 || out.len() % count != 0 {
        return throw(env, "addRows: g and out must each hold `count` rows of one length");
    }
    let (rows, cols) = (g.len() / count, out.len() / count);
    let len = mem.len();
    let fits = |off: usize, bytes: Option<usize>| bytes.and_then(|b| off.checked_add(b)).map_or(false, |end| end <= len);
    let cells = rows.checked_mul(cols);
    if cols % q8::GROUP != 0 || s % 4 != 0 || !fits(w, cells) || !fits(s, cells.map(|c| c / q8::GROUP * 4)) {
        return throw(env, "addRows: a range falls outside the memory, is misaligned, or is not in groups of 32");
    }
    let b = mem.as_ptr();
    grad::add_rows(b.add(w) as *const i8, b.add(s) as *const f32, g, out, count);
    ptr::null_mut()
}

unsafe fn export(env: Env, exports: Value, name: &str, cb: Callback) {
    let mut f = ptr::null_mut();
    let mut n = name.as_bytes().to_vec();
    n.push(0);
    napi_create_function(env, n.as_ptr() as *const c_char, name.len(), cb, ptr::null_mut(), &mut f);
    napi_set_named_property(env, exports, n.as_ptr() as *const c_char, f);
}

/// Node and Bun call this when the addon loads (once per thread that loads it).
#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: Env, exports: Value) -> Value {
    export(env, exports, "kind", js_kind);
    export(env, exports, "setMeshThreads", js_set_mesh_threads);
    export(env, exports, "matmul", js_matmul);
    export(env, exports, "swigluQ8", js_swiglu_q8);
    export(env, exports, "addRows", js_add_rows);
    export(env, exports, "hyperRows", js_hyper_rows);
    export(env, exports, "numericUpdate", js_numeric_update);
    export(env, exports, "ojaLearn", js_oja_learn);
    export(env, exports, "waveHear", js_wave_hear);
    exports
}
