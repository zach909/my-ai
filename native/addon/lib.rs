//! `neuroclaw.node`: the Rust kernels as a Node-API addon, loaded the same
//! way by Node and by Bun. Standard library only: the Node-API functions are
//! declared by hand below (they live in the running node/bun process and are
//! found when the addon is loaded), so there is no binding crate and no Cargo.
//! Built by `node scripts/build-native.mjs --addon`.
//!
//! Exports:
//!   kind() -> "native-avx2" | "native"
//!   matmul(mem: Uint8Array, w, s, xq, xs, y, rows, cols, ntok, ystride)
//!     the q8 matmul over `mem` (a view of the model's WebAssembly memory),
//!     every pointer a byte offset into it, exactly as kernel.ts takes them.

#[path = "../q8.rs"]
mod q8;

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
    export(env, exports, "matmul", js_matmul);
    exports
}
