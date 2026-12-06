//! The two hot loops of `HyperDimensionalEngine.settle()` (onebrain.ts), the
//! function a chat message spends most of its framework time in. Each is one
//! call per settle iteration, and each computes exactly what the TypeScript
//! loop computes: every sum is formed in the same order in 64-bit floats, and
//! every result is stored as the same 32-bit float.
//!
//! The one place that can differ is `tanh`: Rust uses the C library's, Node's
//! V8 has its own. Measured over 4 million inputs, Bun's matches the C
//! library on every one and Node's differs in the last bit of a 64-bit result
//! 0.05% of the time, and never once after rounding to the 32-bit states the
//! mesh stores. So the states are identical; the energy sum (kept in 64 bits)
//! can differ in its last bit under Node.

/// Shapes of one engine: `n` neurons, `d` dimensions per neuron.
#[derive(Clone, Copy)]
pub struct Shape {
    pub n: usize,
    pub d: usize,
}

/// The per-receiver "network weight / bias / scale" rows (the modWeight and
/// addWeight sums). `states` is allStates laid out [dim][neuron]; `which`
/// lists the receivers to fill (all of them when None).
///
/// gain[i][d]  = hyperGain * (sum_k states[d][k]*modWeight[i][k]) / n
/// scale[i][d] = hyperScale == 0 ? 1 : hyperScale * (same) / n
/// add[i][d]   = hyperAdd * (sum_k states[d][k]*addWeight[i][k]) / n
#[allow(clippy::too_many_arguments)]
pub fn hyper_rows(sh: Shape, states: &[f32], mod_w: &[f32], add_w: &[f32],
                  gain: &mut [f32], scale: &mut [f32], add: &mut [f32],
                  which: Option<&[i32]>, count: usize, hyper_gain: f64, hyper_add: f64, hyper_scale: f64) {
    let (n, dd) = (sh.n, sh.d);
    let inv_n = 1.0 / n as f64;
    // states transposed to [neuron][dim], so one neuron's dimensions sit side by side
    let mut st = vec![0f32; n * dd];
    for d in 0..dd {
        for k in 0..n {
            st[k * dd + d] = states[d * n + k];
        }
    }
    let mut m = vec![0f64; dd];
    let mut o = vec![0f64; dd];
    for h in 0..count {
        let i = match which { Some(w) => w[h] as usize, None => h };
        let row = i * n;
        sums_over_senders(&st, &mod_w[row..row + n], &add_w[row..row + n], dd, &mut m, &mut o);
        for d in 0..dd {
            let say = m[d] * inv_n;
            let at = i * dd + d;
            gain[at] = (hyper_gain * say) as f32;
            scale[at] = if hyper_scale == 0.0 { 1.0 } else { (hyper_scale * say) as f32 };
            add[at] = (hyper_add * o[d] * inv_n) as f32;
        }
    }
}

/// m[d] = sum_k st[k][d]*w[k], o[d] = sum_k st[k][d]*a[k], each summed over k in order.
fn sums_over_senders(st: &[f32], w: &[f32], a: &[f32], dd: usize, m: &mut [f64], o: &mut [f64]) {
    #[cfg(target_arch = "x86_64")]
    {
        if std::is_x86_feature_detected!("avx2") {
            unsafe { avx::sums_over_senders(st, w, a, dd, m, o) };
            return;
        }
    }
    m.iter_mut().for_each(|v| *v = 0.0);
    o.iter_mut().for_each(|v| *v = 0.0);
    for k in 0..w.len() {
        let (wk, ak) = (w[k] as f64, a[k] as f64);
        let s = &st[k * dd..k * dd + dd];
        for d in 0..dd {
            let sv = s[d] as f64;
            m[d] += sv * wk;
            o[d] += sv * ak;
        }
    }
}

#[cfg(target_arch = "x86_64")]
mod avx {
    use std::arch::x86_64::*;

    /// Four dimensions per 256-bit register of 64-bit floats: each lane does
    /// exactly the scalar sequence for its own dimension (multiply, then add,
    /// never fused), so the sums are the same bits.
    #[target_feature(enable = "avx2")]
    pub unsafe fn sums_over_senders(st: &[f32], w: &[f32], a: &[f32], dd: usize, m: &mut [f64], o: &mut [f64]) {
        let n = w.len();
        let sp = st.as_ptr();
        let mut d0 = 0;
        // eight dimensions at a time: four independent sums in flight
        while d0 + 8 <= dd {
            let (mut m0, mut m1, mut o0, mut o1) = (_mm256_setzero_pd(), _mm256_setzero_pd(), _mm256_setzero_pd(), _mm256_setzero_pd());
            for k in 0..n {
                let wk = _mm256_set1_pd(*w.get_unchecked(k) as f64);
                let ak = _mm256_set1_pd(*a.get_unchecked(k) as f64);
                let p = sp.add(k * dd + d0);
                let s0 = _mm256_cvtps_pd(_mm_loadu_ps(p));
                let s1 = _mm256_cvtps_pd(_mm_loadu_ps(p.add(4)));
                m0 = _mm256_add_pd(m0, _mm256_mul_pd(s0, wk));
                o0 = _mm256_add_pd(o0, _mm256_mul_pd(s0, ak));
                m1 = _mm256_add_pd(m1, _mm256_mul_pd(s1, wk));
                o1 = _mm256_add_pd(o1, _mm256_mul_pd(s1, ak));
            }
            _mm256_storeu_pd(m.as_mut_ptr().add(d0), m0);
            _mm256_storeu_pd(m.as_mut_ptr().add(d0 + 4), m1);
            _mm256_storeu_pd(o.as_mut_ptr().add(d0), o0);
            _mm256_storeu_pd(o.as_mut_ptr().add(d0 + 4), o1);
            d0 += 8;
        }
        while d0 + 4 <= dd {
            let (mut m0, mut o0) = (_mm256_setzero_pd(), _mm256_setzero_pd());
            for k in 0..n {
                let s0 = _mm256_cvtps_pd(_mm_loadu_ps(sp.add(k * dd + d0)));
                m0 = _mm256_add_pd(m0, _mm256_mul_pd(s0, _mm256_set1_pd(*w.get_unchecked(k) as f64)));
                o0 = _mm256_add_pd(o0, _mm256_mul_pd(s0, _mm256_set1_pd(*a.get_unchecked(k) as f64)));
            }
            _mm256_storeu_pd(m.as_mut_ptr().add(d0), m0);
            _mm256_storeu_pd(o.as_mut_ptr().add(d0), o0);
            d0 += 4;
        }
        for d in d0..dd {
            let (mut mv, mut ov) = (0f64, 0f64);
            for k in 0..n {
                let sv = *st.get_unchecked(k * dd + d) as f64;
                mv += sv * *w.get_unchecked(k) as f64;
                ov += sv * *a.get_unchecked(k) as f64;
            }
            m[d] = mv;
            o[d] = ov;
        }
    }
}

/// Everything the numeric update reads besides the states and weights.
pub struct NumericIn<'a> {
    pub bias: &'a [f32],
    /// connBiasRowSum, when the connection bias is on.
    pub conn_bias_row_sum: Option<&'a [f32]>,
    pub scale: &'a [f32],
    pub gain: &'a [f32],
    pub add: &'a [f32],
    pub mean: &'a [f32],
    pub wave_term: &'a [f32],
    pub strength: f64,
    pub inv_conn_n: f64,
}

/// The receivers' new states (the `!hasVale` branch of settle):
///
///   dotDiag  = sum_j states[d][j]   * connDiag[i][d][j]    (eight at a time, as the TS groups them)
///   dotShift = sum_j states[d-1][j] * connShift[i][d][j]
///   z = bias + (dotDiag + dotShift*strength)*invConnN [+ connBiasRowSum] * scale + gain*mean + add + waveTerm
///   next[i][d] = tanh(z)
///
/// Returns `energy0` plus the content energy (dimensions 1..) of every new
/// state, summed in the same order as the TS. With `record_drive`, writes each
/// receiver's sum of z^2 over its content dimensions into `drive[i]`.
///
/// Receivers are independent, so big meshes split them across threads; the
/// energy is still added up afterwards in the TS order.
#[allow(clippy::too_many_arguments)]
pub fn numeric_update(sh: Shape, states: &[f32], conn_diag: &[f32], conn_shift: &[f32], inp: &NumericIn,
                      next: &mut [f32], drive: &mut [f64], which: &[i32], record_drive: bool, energy0: f64) -> f64 {
    let (n, dd) = (sh.n, sh.d);
    // every receiver's new states (64-bit, before storing) and drive, in `which` order
    let mut cs = vec![0f64; which.len() * dd];
    let mut zsq = vec![0f64; which.len()];
    let threads = threads_for(which.len() * dd * n);
    if threads <= 1 {
        for (h, &iv) in which.iter().enumerate() {
            zsq[h] = receiver(sh, states, conn_diag, conn_shift, inp, iv as usize, &mut cs[h * dd..h * dd + dd]);
        }
    } else {
        let per = (which.len() + threads - 1) / threads;
        std::thread::scope(|scope| {
            for ((w, c), z) in which.chunks(per).zip(cs.chunks_mut(per * dd)).zip(zsq.chunks_mut(per)) {
                scope.spawn(move || {
                    for (h, &iv) in w.iter().enumerate() {
                        z[h] = receiver(sh, states, conn_diag, conn_shift, inp, iv as usize, &mut c[h * dd..h * dd + dd]);
                    }
                });
            }
        });
    }
    let mut energy = energy0;
    for (h, &iv) in which.iter().enumerate() {
        let i = iv as usize;
        for d in 0..dd {
            let v = cs[h * dd + d];
            next[i * dd + d] = v as f32;
            if d > 0 {
                energy += v * v;
            }
        }
        if record_drive {
            drive[i] = zsq[h];
        }
    }
    energy
}

/// How many threads a pass of `work` multiply-adds is worth: one below about
/// a quarter million (starting threads would cost more than they save).
/// NEUROCLAW_NATIVE_THREADS caps it.
fn threads_for(work: usize) -> usize {
    if work < 250_000 {
        return 1;
    }
    static CAP: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let cap = *CAP.get_or_init(|| {
        let cpus = std::thread::available_parallelism().map(|v| v.get()).unwrap_or(1);
        let want = std::env::var("NEUROCLAW_NATIVE_THREADS").ok().and_then(|v| v.parse::<usize>().ok()).unwrap_or(cpus);
        want.clamp(1, 16)
    });
    cap.min(work / 125_000).max(1)
}

/// One receiver's new states into `out` (64-bit); returns its sum of z^2 over
/// the content dimensions. Two dimensions at a time, so four independent sums
/// are in flight (each is still added up strictly in the TS order).
#[allow(clippy::too_many_arguments)]
fn receiver(sh: Shape, states: &[f32], conn_diag: &[f32], conn_shift: &[f32], inp: &NumericIn, i: usize, out: &mut [f64]) -> f64 {
    let (n, dd) = (sh.n, sh.d);
    let dn = dd * n;
    let row = |d: usize| &states[d * n..d * n + n];
    let mut z_sq = 0f64;
    let finish = |d: usize, dot_diag: f64, dot_shift: f64| -> f64 {
        let at = i * dd + d;
        let conn = match inp.conn_bias_row_sum {
            Some(cb) => (dot_diag + dot_shift * inp.strength) * inp.inv_conn_n + cb[at] as f64,
            None => (dot_diag + dot_shift * inp.strength) * inp.inv_conn_n,
        };
        inp.bias[at] as f64 + conn * inp.scale[at] as f64 + inp.gain[at] as f64 * inp.mean[d] as f64
            + inp.add[at] as f64 + inp.wave_term[i] as f64
    };
    let mut d = 0;
    while d < dd {
        let pair = d + 1 < dd;
        let ro = i * dn + d * n;
        let (a0, b0, a1, b1) = if pair {
            grouped_dot4(row(d), &conn_diag[ro..ro + n], row((d + dd - 1) % dd), &conn_shift[ro..ro + n],
                         row(d + 1), &conn_diag[ro + n..ro + 2 * n], row(d), &conn_shift[ro + n..ro + 2 * n])
        } else {
            (grouped_dot(row(d), &conn_diag[ro..ro + n]), grouped_dot(row((d + dd - 1) % dd), &conn_shift[ro..ro + n]), 0.0, 0.0)
        };
        let z = finish(d, a0, b0);
        out[d] = z.tanh();
        if d > 0 {
            z_sq += z * z;
        }
        if pair {
            let z = finish(d + 1, a1, b1);
            out[d + 1] = z.tanh();
            z_sq += z * z;
        }
        d += 2;
    }
    z_sq
}

/// Four grouped dot products at once (see grouped_dot), each in its own order.
#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn grouped_dot4(x0: &[f32], w0: &[f32], x1: &[f32], w1: &[f32], x2: &[f32], w2: &[f32], x3: &[f32], w3: &[f32]) -> (f64, f64, f64, f64) {
    let n = x0.len();
    let (x1, x2, x3, w0, w1, w2, w3) = (&x1[..n], &x2[..n], &x3[..n], &w0[..n], &w1[..n], &w2[..n], &w3[..n]);
    let (mut s0, mut s1, mut s2, mut s3) = (0f64, 0f64, 0f64, 0f64);
    let mut j = 0;
    while j + 7 < n {
        let g = |x: &[f32], w: &[f32]| {
            let p = |k: usize| x[j + k] as f64 * w[j + k] as f64;
            p(0) + p(1) + p(2) + p(3) + p(4) + p(5) + p(6) + p(7)
        };
        s0 += g(x0, w0);
        s1 += g(x1, w1);
        s2 += g(x2, w2);
        s3 += g(x3, w3);
        j += 8;
    }
    while j < n {
        s0 += x0[j] as f64 * w0[j] as f64;
        s1 += x1[j] as f64 * w1[j] as f64;
        s2 += x2[j] as f64 * w2[j] as f64;
        s3 += x3[j] as f64 * w3[j] as f64;
        j += 1;
    }
    (s0, s1, s2, s3)
}

/// sum_j x[j]*w[j] with the TS grouping: each run of eight is added up left
/// to right, then added to the total; the last n%8 one by one.
#[inline(always)]
fn grouped_dot(x: &[f32], w: &[f32]) -> f64 {
    let n = x.len();
    let mut sum = 0f64;
    let mut j = 0;
    while j + 7 < n {
        let p = |k: usize| x[j + k] as f64 * w[j + k] as f64;
        sum += p(0) + p(1) + p(2) + p(3) + p(4) + p(5) + p(6) + p(7);
        j += 8;
    }
    while j < n {
        sum += x[j] as f64 * w[j] as f64;
        j += 1;
    }
    sum
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grouped_dot_matches_the_ts_order() {
        // the TS: for (; j < N - 7; j += 8) sum += (p0+...+p7); for (; j < N; j++) sum += pj;
        for n in [0usize, 1, 7, 8, 9, 15, 16, 17, 33] {
            let x: Vec<f32> = (0..n).map(|i| ((i * 37 % 11) as f32 - 5.0) / 3.0).collect();
            let w: Vec<f32> = (0..n).map(|i| ((i * 53 % 13) as f32 - 6.0) / 7.0).collect();
            let mut sum = 0f64;
            let mut j = 0i64;
            let limit = n as i64 - 7;
            while j < limit {
                let ju = j as usize;
                let mut g = x[ju] as f64 * w[ju] as f64;
                for k in 1..8 { g += x[ju + k] as f64 * w[ju + k] as f64; }
                sum += g;
                j += 8;
            }
            while (j as usize) < n { sum += x[j as usize] as f64 * w[j as usize] as f64; j += 1; }
            assert_eq!(grouped_dot(&x, &w).to_bits(), sum.to_bits(), "n {n}");
        }
    }

    #[test]
    fn avx_rows_match_plain_rows() {
        let (n, dd) = (13usize, 11usize);
        let st: Vec<f32> = (0..n * dd).map(|i| ((i * 31 % 17) as f32 - 8.0) / 9.0).collect();
        let w: Vec<f32> = (0..n).map(|i| ((i * 7 % 5) as f32 - 2.0) / 3.0).collect();
        let a: Vec<f32> = (0..n).map(|i| ((i * 11 % 7) as f32 - 3.0) / 5.0).collect();
        let (mut m, mut o) = (vec![0f64; dd], vec![0f64; dd]);
        sums_over_senders(&st, &w, &a, dd, &mut m, &mut o);
        for d in 0..dd {
            let (mut mv, mut ov) = (0f64, 0f64);
            for k in 0..n {
                mv += st[k * dd + d] as f64 * w[k] as f64;
                ov += st[k * dd + d] as f64 * a[k] as f64;
            }
            assert_eq!(m[d].to_bits(), mv.to_bits());
            assert_eq!(o[d].to_bits(), ov.to_bits());
        }
    }
}
