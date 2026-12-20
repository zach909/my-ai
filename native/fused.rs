//! Fused passes for the open model, so a value goes from memory into the CPU
//! once and comes back finished, instead of making a round trip through a
//! JavaScript array between every step.
//!
//!   - `swiglu_q8`: the islands' feed-forward first half in one pass:
//!     gate row and up row dotted with the input (8-bit, groups of 32, exactly
//!     as `q8::matmul_raw` does it), silu(gate) * up, and the result quantized
//!     to 8 bits in groups of 32 for the down matrix. Nothing in between is
//!     written out: the 2*ffn floats the separate steps passed through memory
//!     never leave registers and L1.
//!
//! Every float is worked out in the same order and precision as the steps it
//! replaces (kimi-model.ts swiglu + quantizeRow, in f64 as JavaScript does),
//! so the bytes that come out are the same, except where the system's `exp`
//! and JavaScript's `Math.exp` differ in their last bit, which changes the
//! f32 result about once in a few hundred million values (the tests count it).

use crate::q8::GROUP;

// ---- fused gate + up + silu + quantize --------------------------------------------

/// JavaScript's Math.round: halves go up (toward +infinity).
#[inline(always)]
fn js_round(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// For each token t (ntok of them): act[i] = silu(gate_i . x_t) * (up_i . x_t) for i < ffn, then act quantized in
/// groups of 32 into `aq[t*ffn..]` / `as_[t*ffn/32..]`. `w`/`s` hold the gate rows then the up rows (2*ffn rows of
/// `cols`), as the model keeps them.
///
/// # Safety
/// All pointers valid for the sizes above; cols % 32 == 0, ffn % 32 == 0.
pub unsafe fn swiglu_q8(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, ffn: usize, cols: usize, ntok: usize,
                        aq: *mut i8, as_: *mut f32) {
    swiglu_q8_slice(w, s, xq, xs, ffn, cols, ntok, aq, as_, 0, ffn)
}

/// Rows i0..i1 of `swiglu_q8` only (one thread's slice; i0, i1 multiples of 32). Works 32 rows at a time: the
/// 32 gate rows and 32 up rows go through `q8::matmul_raw` (AVX2 / sdot, several rows sharing each load of the
/// input) into 64 floats per token that stay in L1, and those 32 become exactly one quantized group, so nothing
/// but the finished 8-bit activations is ever written out. Scratch is per thread and reused.
///
/// # Safety
/// As `swiglu_q8`.
pub unsafe fn swiglu_q8_slice(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, ffn: usize, cols: usize, ntok: usize,
                              aq: *mut i8, as_: *mut f32, i0: usize, i1: usize) {
    thread_local! { static TMP: std::cell::RefCell<Vec<f32>> = std::cell::RefCell::new(Vec::new()); }
    TMP.with(|cell| {
        let mut tmp = cell.borrow_mut();
        let need = 2 * GROUP * ntok;
        if tmp.len() < need {
            tmp.resize(need, 0.0);
        }
        let ng = cols / GROUP;
        let mut act = [0f32; GROUP];
        let mut i = i0;
        while i < i1 {
            // gate rows i..i+32 -> tmp[t*64 + 0..32], up rows -> tmp[t*64 + 32..64]
            let y = tmp.as_mut_ptr();
            crate::q8::matmul_raw(w.add(i * cols), s.add(i * ng), xq, xs, y, GROUP, cols, ntok, 2 * GROUP);
            crate::q8::matmul_raw(w.add((ffn + i) * cols), s.add((ffn + i) * ng), xq, xs, y.add(GROUP), GROUP, cols, ntok, 2 * GROUP);
            for t in 0..ntok {
                let r = &tmp[t * 2 * GROUP..(t + 1) * 2 * GROUP];
                for k in 0..GROUP {
                    let g = r[k] as f64;
                    act[k] = ((g / (1.0 + (-g).exp())) * r[GROUP + k] as f64) as f32;
                }
                quantize(&act, aq.add(t * ffn + i), as_.add(t * (ffn / GROUP) + i / GROUP));
            }
            i += GROUP;
        }
    });
}

/// kimi-model.ts quantizeRow, the same float steps (f64, Math.round).
///
/// # Safety
/// `q` holds v.len() bytes, `sc` v.len()/32 floats.
pub unsafe fn quantize(v: &[f32], q: *mut i8, sc: *mut f32) {
    for g in (0..v.len()).step_by(GROUP) {
        let mut max = 0f64;
        for k in 0..GROUP {
            let a = (v[g + k] as f64).abs();
            if a > max {
                max = a;
            }
        }
        let s = max / 127.0;
        *sc.add(g / GROUP) = s as f32;
        let inv = if s > 0.0 { 1.0 / s } else { 0.0 };
        for k in 0..GROUP {
            *q.add(g + k) = js_round(v[g + k] as f64 * inv) as i8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_round_matches_math_round() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(-2.6), -3.0);
        assert_eq!(js_round(0.49999), 0.0);
    }
}
