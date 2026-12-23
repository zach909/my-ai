//! The open model's hot loop in Rust: 8-bit weights times 8-bit activations,
//! in groups of 32, each group with its own float scale. It computes exactly
//! what `kernel.ts` (WebAssembly) and its plain JavaScript fallback compute,
//! bit for bit: each group's dot product is a whole number (exact in every
//! version), then `acc += f32(dot) * s * xs` in the same order.
//!
//! On x86-64 with AVX2 (every Ryzen and every Intel since 2013) one group of
//! 32 is a handful of 256-bit instructions; WebAssembly only has 128-bit ones.
//! Elsewhere the same loop runs in plain Rust.
//!
//!   y[t*ystride + r] = sum_g  f32(dot(w[r][g], xq[t][g])) * s[r][g] * xs[t][g]

pub const GROUP: usize = 32;

/// Raw-pointer form, as called from the addon over one shared memory.
///
/// # Safety
/// `w` holds rows*cols bytes, `s` rows*cols/32 floats, `xq` ntok*cols bytes,
/// `xs` ntok*cols/32 floats, `y` (ntok-1)*ystride+rows floats; cols % 32 == 0.
pub unsafe fn matmul_raw(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, y: *mut f32,
                         rows: usize, cols: usize, ntok: usize, ystride: usize) {
    #[cfg(target_arch = "x86_64")]
    {
        if has_avx2() {
            return avx2::matmul(w, s, xq, xs, y, rows, cols, ntok, ystride);
        }
    }
    #[cfg(target_arch = "aarch64")]
    {
        if has_dotprod() {
            return neon::matmul(w, s, xq, xs, y, rows, cols, ntok, ystride);
        }
    }
    matmul_scalar(w, s, xq, xs, y, rows, cols, ntok, ystride)
}

/// Which loop `matmul_raw` uses on this CPU.
pub fn kind() -> &'static str {
    #[cfg(target_arch = "x86_64")]
    {
        if has_avx2() {
            return "native-avx2";
        }
    }
    #[cfg(target_arch = "aarch64")]
    {
        if has_dotprod() {
            return "native-neon-dot";
        }
    }
    "native"
}

#[cfg(target_arch = "aarch64")]
fn has_dotprod() -> bool {
    std::arch::is_aarch64_feature_detected!("dotprod")
}

#[cfg(target_arch = "x86_64")]
fn has_avx2() -> bool {
    std::is_x86_feature_detected!("avx2")
}

/// # Safety
/// Same as `matmul_raw`.
pub unsafe fn matmul_scalar(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, y: *mut f32,
                            rows: usize, cols: usize, ntok: usize, ystride: usize) {
    let ng = cols / GROUP;
    for r in 0..rows {
        let roww = w.add(r * cols);
        let rows_ = s.add(r * ng);
        for t in 0..ntok {
            let xrow = xq.add(t * cols);
            let xsrow = xs.add(t * ng);
            let mut acc = 0f32;
            for g in 0..ng {
                let mut sum: i32 = 0;
                for k in 0..GROUP {
                    sum += *roww.add(g * GROUP + k) as i32 * *xrow.add(g * GROUP + k) as i32;
                }
                acc += sum as f32 * *rows_.add(g) * *xsrow.add(g);
            }
            *y.add(t * ystride + r) = acc;
        }
    }
}


/// ARM (every 64-bit ARM since Cortex-A55/A76, Apple M1, Graviton 2): the
/// `sdot` instruction multiplies sixteen 8-bit pairs and adds them four at a
/// time into 32-bit lanes, so one group of 32 is two loads and two `sdot`s per
/// row. The group's sum is a whole number (exact), and the floats are added in
/// the same order as the plain loop, so the results are bit for bit the same.
/// Four weight rows share each activation load; with several tokens (a prompt)
/// the four rows (4 x cols bytes, a few KB) stay in L1 while every token reads them.
#[cfg(target_arch = "aarch64")]
mod neon {
    use super::GROUP;
    use std::arch::aarch64::*;

    #[inline(always)]
    unsafe fn gsum(w: *const i8, x0: int8x16_t, x1: int8x16_t) -> i32 {
        let z = vdupq_n_s32(0);
        let a = vdotq_s32(z, vld1q_s8(w), x0);
        let a = vdotq_s32(a, vld1q_s8(w.add(16)), x1);
        vaddvq_s32(a)
    }

    #[target_feature(enable = "neon,dotprod")]
    pub unsafe fn matmul(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, y: *mut f32,
                         rows: usize, cols: usize, ntok: usize, ystride: usize) {
        let ng = cols / GROUP;
        let mut r = 0;
        while r + 4 <= rows {
            let w0 = w.add(r * cols);
            let w1 = w0.add(cols);
            let w2 = w1.add(cols);
            let w3 = w2.add(cols);
            let s0 = s.add(r * ng);
            for t in 0..ntok {
                let xrow = xq.add(t * cols);
                let xsrow = xs.add(t * ng);
                let (mut a0, mut a1, mut a2, mut a3) = (0f32, 0f32, 0f32, 0f32);
                for g in 0..ng {
                    let o = g * GROUP;
                    let x0 = vld1q_s8(xrow.add(o));
                    let x1 = vld1q_s8(xrow.add(o + 16));
                    let xsg = *xsrow.add(g);
                    let d0 = gsum(w0.add(o), x0, x1);
                    let d1 = gsum(w1.add(o), x0, x1);
                    let d2 = gsum(w2.add(o), x0, x1);
                    let d3 = gsum(w3.add(o), x0, x1);
                    a0 += d0 as f32 * *s0.add(g) * xsg;
                    a1 += d1 as f32 * *s0.add(ng + g) * xsg;
                    a2 += d2 as f32 * *s0.add(2 * ng + g) * xsg;
                    a3 += d3 as f32 * *s0.add(3 * ng + g) * xsg;
                }
                let yo = y.add(t * ystride + r);
                *yo = a0;
                *yo.add(1) = a1;
                *yo.add(2) = a2;
                *yo.add(3) = a3;
            }
            r += 4;
        }
        while r < rows {
            let w0 = w.add(r * cols);
            let s0 = s.add(r * ng);
            for t in 0..ntok {
                let xrow = xq.add(t * cols);
                let xsrow = xs.add(t * ng);
                let mut a0 = 0f32;
                for g in 0..ng {
                    let o = g * GROUP;
                    let d0 = gsum(w0.add(o), vld1q_s8(xrow.add(o)), vld1q_s8(xrow.add(o + 16)));
                    a0 += d0 as f32 * *s0.add(g) * *xsrow.add(g);
                }
                *y.add(t * ystride + r) = a0;
            }
            r += 1;
        }
    }
}

#[cfg(target_arch = "x86_64")]
mod avx2 {
    use super::GROUP;
    use std::arch::x86_64::*;

    /// Eight 32-bit partial sums of one group: |w| (as unsigned) times x with
    /// w's sign moved onto it, pairs added into 16 bits, then into 32. The
    /// activations are within +-127, so a pair is at most 2*128*127 = 32512
    /// and the 16-bit step never saturates: the sum is exact.
    #[inline(always)]
    unsafe fn group_lanes(w: *const i8, x: *const i8) -> __m256i {
        let a = _mm256_loadu_si256(w as *const __m256i);
        let b = _mm256_loadu_si256(x as *const __m256i);
        let ua = _mm256_sign_epi8(a, a);
        let sb = _mm256_sign_epi8(b, a);
        let p16 = _mm256_maddubs_epi16(ua, sb);
        _mm256_madd_epi16(p16, _mm256_set1_epi16(1))
    }

    #[inline(always)]
    unsafe fn hsum(v: __m256i) -> i32 {
        let s = _mm_add_epi32(_mm256_castsi256_si128(v), _mm256_extracti128_si256(v, 1));
        let s = _mm_add_epi32(s, _mm_shuffle_epi32(s, 0b01_00_11_10));
        let s = _mm_add_epi32(s, _mm_shuffle_epi32(s, 0b10_11_00_01));
        _mm_cvtsi128_si32(s)
    }

    /// The four whole-number dot products of groups g..g+4, in order (exact).
    #[inline(always)]
    unsafe fn four_sums(w: *const i8, x: *const i8) -> [i32; 4] {
        let a = group_lanes(w, x);
        let b = group_lanes(w.add(GROUP), x.add(GROUP));
        let c = group_lanes(w.add(2 * GROUP), x.add(2 * GROUP));
        let d = group_lanes(w.add(3 * GROUP), x.add(3 * GROUP));
        let abcd = _mm256_hadd_epi32(_mm256_hadd_epi32(a, b), _mm256_hadd_epi32(c, d));
        let s = _mm_add_epi32(_mm256_castsi256_si128(abcd), _mm256_extracti128_si256(abcd, 1));
        let mut out = [0i32; 4];
        _mm_storeu_si128(out.as_mut_ptr() as *mut __m128i, s);
        out
    }

    /// Two weight rows at a time share each activation load; four tokens at a
    /// time share each weight load during a prompt.
    #[target_feature(enable = "avx2")]
    pub unsafe fn matmul(w: *const i8, s: *const f32, xq: *const i8, xs: *const f32, y: *mut f32,
                         rows: usize, cols: usize, ntok: usize, ystride: usize) {
        let ng = cols / GROUP;
        let mut r = 0;
        while r + 2 <= rows {
            let w0 = w.add(r * cols);
            let w1 = w.add((r + 1) * cols);
            let s0 = s.add(r * ng);
            let s1 = s.add((r + 1) * ng);
            for t in 0..ntok {
                let xrow = xq.add(t * cols);
                let xsrow = xs.add(t * ng);
                let (mut a0, mut a1) = (0f32, 0f32);
                let mut g = 0;
                while g + 4 <= ng {
                    let xp = xrow.add(g * GROUP);
                    let d0 = four_sums(w0.add(g * GROUP), xp);
                    let d1 = four_sums(w1.add(g * GROUP), xp);
                    for k in 0..4 {
                        let xsg = *xsrow.add(g + k);
                        a0 += d0[k] as f32 * *s0.add(g + k) * xsg;
                        a1 += d1[k] as f32 * *s1.add(g + k) * xsg;
                    }
                    g += 4;
                }
                while g < ng {
                    let xp = xrow.add(g * GROUP);
                    let xsg = *xsrow.add(g);
                    let d0 = hsum(group_lanes(w0.add(g * GROUP), xp));
                    let d1 = hsum(group_lanes(w1.add(g * GROUP), xp));
                    a0 += d0 as f32 * *s0.add(g) * xsg;
                    a1 += d1 as f32 * *s1.add(g) * xsg;
                    g += 1;
                }
                *y.add(t * ystride + r) = a0;
                *y.add(t * ystride + r + 1) = a1;
            }
            r += 2;
        }
        if r < rows {
            let w0 = w.add(r * cols);
            let s0 = s.add(r * ng);
            for t in 0..ntok {
                let xrow = xq.add(t * cols);
                let xsrow = xs.add(t * ng);
                let mut a0 = 0f32;
                for g in 0..ng {
                    let d0 = hsum(group_lanes(w0.add(g * GROUP), xrow.add(g * GROUP)));
                    a0 += d0 as f32 * *s0.add(g) * *xsrow.add(g);
                }
                *y.add(t * ystride + r) = a0;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lcg(seed: &mut u32) -> u32 {
        *seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        *seed >> 8
    }

    #[test]
    fn fast_loop_matches_plain_loop_bit_for_bit() {
        let mut seed = 7u32;
        for &(rows, cols, ntok) in &[(1usize, 32usize, 1usize), (5, 64, 3), (64, 256, 4), (33, 1024, 1)] {
            let ng = cols / GROUP;
            // weights may hit -128 (a model file can hold it); activations stay within +-127
            let w: Vec<i8> = (0..rows * cols).map(|_| (lcg(&mut seed) % 256) as i32 as u8 as i8).collect();
            let x: Vec<i8> = (0..ntok * cols).map(|_| ((lcg(&mut seed) % 255) as i32 - 127) as i8).collect();
            let s: Vec<f32> = (0..rows * ng).map(|_| (lcg(&mut seed) % 1000) as f32 / 7919.0).collect();
            let xs: Vec<f32> = (0..ntok * ng).map(|_| (lcg(&mut seed) % 1000) as f32 / 6007.0).collect();
            let mut a = vec![0f32; ntok * rows];
            let mut b = vec![0f32; ntok * rows];
            unsafe {
                matmul_raw(w.as_ptr(), s.as_ptr(), x.as_ptr(), xs.as_ptr(), a.as_mut_ptr(), rows, cols, ntok, rows);
                matmul_scalar(w.as_ptr(), s.as_ptr(), x.as_ptr(), xs.as_ptr(), b.as_mut_ptr(), rows, cols, ntok, rows);
            }
            for i in 0..a.len() {
                assert_eq!(a[i].to_bits(), b[i].to_bits(), "rows {rows} cols {cols} ntok {ntok} at {i}");
            }
        }
    }

    #[test]
    fn extreme_values_do_not_saturate() {
        let w = vec![-128i8; 32];
        let x = vec![-127i8; 32];
        let (s, xs) = (vec![1f32], vec![1f32]);
        let mut y = vec![0f32];
        unsafe { matmul_raw(w.as_ptr(), s.as_ptr(), x.as_ptr(), xs.as_ptr(), y.as_mut_ptr(), 1, 32, 1, 1) };
        assert_eq!(y[0], (128 * 127 * 32) as f32);
    }
}
