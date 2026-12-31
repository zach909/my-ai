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

    /// The grouped dot products of four dimensions at once, one per lane.
    /// Lane k of every register belongs to dimension d0+k and does exactly
    /// the scalar sequence for it: each run of eight products added left to
    /// right, then added to the total, then the n%8 leftovers one by one.
    /// (A product of two 32-bit floats is exact in 64 bits, so only the
    /// order of the adds matters, and that is kept.) Returns how many leading
    /// dimensions it filled (a multiple of four); the caller does the rest.
    #[target_feature(enable = "avx2")]
    pub unsafe fn dots(xt: &super::Transposed, cd: &[f32], cs: &[f32], n: usize, dd: usize, diag: &mut [f64], shift: &mut [f64]) -> usize {
        let blocks = dd / 4;
        let full = n / 8 * 8;
        let xp = xt.x.as_ptr();
        let xsp = xt.xs.as_ptr();
        for b in 0..blocks {
            let d0 = b * 4;
            let mut sd = _mm256_setzero_pd();
            let mut ss = _mm256_setzero_pd();
            let mut j = 0;
            while j < full {
                // connDiag/connShift rows d0..d0+4, senders j..j+8, turned into
                // eight columns of four (one per sender).
                let cdc = columns(cd.as_ptr(), d0, n, j);
                let csc = columns(cs.as_ptr(), d0, n, j);
                let mut gd = _mm256_mul_pd(_mm256_loadu_pd(xp.add(j * dd + d0)), cdc[0]);
                let mut gs = _mm256_mul_pd(_mm256_loadu_pd(xsp.add(j * dd + d0)), csc[0]);
                for k in 1..8 {
                    gd = _mm256_add_pd(gd, _mm256_mul_pd(_mm256_loadu_pd(xp.add((j + k) * dd + d0)), cdc[k]));
                    gs = _mm256_add_pd(gs, _mm256_mul_pd(_mm256_loadu_pd(xsp.add((j + k) * dd + d0)), csc[k]));
                }
                sd = _mm256_add_pd(sd, gd);
                ss = _mm256_add_pd(ss, gs);
                j += 8;
            }
            _mm256_storeu_pd(diag.as_mut_ptr().add(d0), sd);
            _mm256_storeu_pd(shift.as_mut_ptr().add(d0), ss);
            for k in 0..4 {
                let d = d0 + k;
                for jj in full..n {
                    diag[d] += *xt.x.get_unchecked(jj * dd + d) * *cd.get_unchecked(d * n + jj) as f64;
                    shift[d] += *xt.xs.get_unchecked(jj * dd + d) * *cs.get_unchecked(d * n + jj) as f64;
                }
            }
        }
        blocks * 4
    }

    /// Rows d0..d0+4 of an [dim][sender] block, senders j..j+8, as eight
    /// registers of four 64-bit floats: column k holds sender j+k of each row.
    #[inline(always)]
    unsafe fn columns(base: *const f32, d0: usize, n: usize, j: usize) -> [__m256d; 8] {
        let r0 = _mm256_loadu_ps(base.add(d0 * n + j));
        let r1 = _mm256_loadu_ps(base.add((d0 + 1) * n + j));
        let r2 = _mm256_loadu_ps(base.add((d0 + 2) * n + j));
        let r3 = _mm256_loadu_ps(base.add((d0 + 3) * n + j));
        let t0 = _mm256_unpacklo_ps(r0, r1);
        let t1 = _mm256_unpackhi_ps(r0, r1);
        let t2 = _mm256_unpacklo_ps(r2, r3);
        let t3 = _mm256_unpackhi_ps(r2, r3);
        let u0 = _mm256_shuffle_ps::<0x44>(t0, t2);
        let u1 = _mm256_shuffle_ps::<0xEE>(t0, t2);
        let u2 = _mm256_shuffle_ps::<0x44>(t1, t3);
        let u3 = _mm256_shuffle_ps::<0xEE>(t1, t3);
        let lo = |v: __m256| _mm256_cvtps_pd(_mm256_castps256_ps128(v));
        let hi = |v: __m256| _mm256_cvtps_pd(_mm256_extractf128_ps::<1>(v));
        [lo(u0), lo(u1), lo(u2), lo(u3), hi(u0), hi(u1), hi(u2), hi(u3)]
    }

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
    // The states as 64-bit floats laid out [sender][dim] (and the same for the
    // dimension each one is shifted from), shared by every receiver: four
    // consecutive dimensions of one sender are then one 256-bit load.
    let xt = Transposed::new(states, n, dd);
    let xt = &xt;
    let threads = threads_for(which.len() * dd * n);
    if threads <= 1 {
        for (h, &iv) in which.iter().enumerate() {
            zsq[h] = receiver(sh, states, xt, conn_diag, conn_shift, inp, iv as usize, &mut cs[h * dd..h * dd + dd]);
        }
    } else {
        let per = (which.len() + threads - 1) / threads;
        std::thread::scope(|scope| {
            for ((w, c), z) in which.chunks(per).zip(cs.chunks_mut(per * dd)).zip(zsq.chunks_mut(per)) {
                scope.spawn(move || {
                    for (h, &iv) in w.iter().enumerate() {
                        z[h] = receiver(sh, states, xt, conn_diag, conn_shift, inp, iv as usize, &mut c[h * dd..h * dd + dd]);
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

/// The hardware switch cpu= (hardware-flags.ts), 0 when not set. Passed in by a call because a variable that Bun's
/// JavaScript sets never reaches this code's environment.
static MAX_THREADS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Counts only before the first pass: the thread count is worked out once.
pub fn set_max_threads(n: usize) {
    MAX_THREADS.store(n, std::sync::atomic::Ordering::Relaxed);
}

/// How many threads a pass of `work` multiply-adds is worth: one below about
/// a quarter million (starting threads would cost more than they save).
/// NEUROCLAW_NATIVE_THREADS caps it, else what `set_max_threads` was given.
fn threads_for(work: usize) -> usize {
    if work < 250_000 {
        return 1;
    }
    static CAP: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let cap = *CAP.get_or_init(|| {
        let cpus = std::thread::available_parallelism().map(|v| v.get()).unwrap_or(1);
        let set = MAX_THREADS.load(std::sync::atomic::Ordering::Relaxed);
        let want = std::env::var("NEUROCLAW_NATIVE_THREADS").ok().and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(if set > 0 { set } else { cpus });
        want.clamp(1, 16)
    });
    cap.min(work / 125_000).max(1)
}

/// States as 64-bit floats, [sender][dim]: `x[j*d + k]` = states[k][j] and
/// `xs[j*d + k]` = states[(k-1) mod d][j] (the row each shift dot reads).
pub struct Transposed {
    x: Vec<f64>,
    xs: Vec<f64>,
}

impl Transposed {
    fn new(states: &[f32], n: usize, dd: usize) -> Transposed {
        let mut x = vec![0f64; n * dd];
        let mut xs = vec![0f64; n * dd];
        for k in 0..dd {
            let src = (k + dd - 1) % dd;
            for j in 0..n {
                x[j * dd + k] = states[k * n + j] as f64;
                xs[j * dd + k] = states[src * n + j] as f64;
            }
        }
        Transposed { x, xs }
    }
}

/// One receiver's new states into `out` (64-bit); returns its sum of z^2 over
/// the content dimensions.
#[allow(clippy::too_many_arguments)]
fn receiver(sh: Shape, states: &[f32], xt: &Transposed, conn_diag: &[f32], conn_shift: &[f32], inp: &NumericIn, i: usize, out: &mut [f64]) -> f64 {
    let (n, dd) = (sh.n, sh.d);
    let dn = dd * n;
    // Every dimension's two dot products first...
    let mut diag = vec![0f64; dd];
    let mut shift = vec![0f64; dd];
    let block = &conn_diag[i * dn..i * dn + dn];
    let sblock = &conn_shift[i * dn..i * dn + dn];
    let mut done = 0;
    #[cfg(target_arch = "x86_64")]
    {
        if n >= 8 && std::is_x86_feature_detected!("avx2") {
            done = unsafe { avx::dots(xt, block, sblock, n, dd, &mut diag, &mut shift) };
        }
    }
    let row = |d: usize| &states[d * n..d * n + n];
    let mut d = done;
    while d < dd {
        if d + 1 < dd {
            let (a0, b0, a1, b1) = grouped_dot4(row(d), &block[d * n..d * n + n], row((d + dd - 1) % dd), &sblock[d * n..d * n + n],
                                                row(d + 1), &block[(d + 1) * n..(d + 2) * n], row(d), &sblock[(d + 1) * n..(d + 2) * n]);
            diag[d] = a0;
            shift[d] = b0;
            diag[d + 1] = a1;
            shift[d + 1] = b1;
            d += 2;
        } else {
            diag[d] = grouped_dot(row(d), &block[d * n..d * n + n]);
            shift[d] = grouped_dot(row((d + dd - 1) % dd), &sblock[d * n..d * n + n]);
            d += 1;
        }
    }
    // ...then z and tanh, dimension by dimension as the TS goes.
    let mut z_sq = 0f64;
    for d in 0..dd {
        let at = i * dd + d;
        let conn = match inp.conn_bias_row_sum {
            Some(cb) => (diag[d] + shift[d] * inp.strength) * inp.inv_conn_n + cb[at] as f64,
            None => (diag[d] + shift[d] * inp.strength) * inp.inv_conn_n,
        };
        let z = inp.bias[at] as f64 + conn * inp.scale[at] as f64 + inp.gain[at] as f64 * inp.mean[d] as f64
            + inp.add[at] as f64 + inp.wave_term[i] as f64;
        out[d] = z.tanh();
        if d > 0 {
            z_sq += z * z;
        }
    }
    z_sq
}

/// Four grouped dot products at once (see grouped_dot), each in its own order.
#[allow(clippy::too_many_arguments)]
#[inline(always)]
fn grouped_dot4(x0: &[f32], w0: &[f32], x1: &[f32], w1: &[f32], x2: &[f32], w2: &[f32], x3: &[f32], w3: &[f32]) -> (f64, f64, f64, f64) {
    let n = x0.len();
    assert!(x1.len() >= n && x2.len() >= n && x3.len() >= n && w0.len() >= n && w1.len() >= n && w2.len() >= n && w3.len() >= n);
    // SAFETY: every index below is < n, and every slice holds at least n values (checked above).
    unsafe {
        let p = |x: &[f32], w: &[f32], j: usize| *x.get_unchecked(j) as f64 * *w.get_unchecked(j) as f64;
        let (mut s0, mut s1, mut s2, mut s3) = (0f64, 0f64, 0f64, 0f64);
        let mut j = 0;
        while j + 7 < n {
            let mut g0 = p(x0, w0, j);
            let mut g1 = p(x1, w1, j);
            let mut g2 = p(x2, w2, j);
            let mut g3 = p(x3, w3, j);
            for k in 1..8 {
                g0 += p(x0, w0, j + k);
                g1 += p(x1, w1, j + k);
                g2 += p(x2, w2, j + k);
                g3 += p(x3, w3, j + k);
            }
            s0 += g0;
            s1 += g1;
            s2 += g2;
            s3 += g3;
            j += 8;
        }
        while j < n {
            s0 += p(x0, w0, j);
            s1 += p(x1, w1, j);
            s2 += p(x2, w2, j);
            s3 += p(x3, w3, j);
            j += 1;
        }
        (s0, s1, s2, s3)
    }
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

/// The Hebbian (Oja) weight update and the row normalisation of
/// `applyWeightLearning` (onebrain.ts), for every receiver at once.
///
/// For receiver i with rate r, dimension d, sender j != i:
///   w' = clamp(w + r*s_i[d]*s[d][j] - r*s_i[d]^2*w, -2, 2)   (connDiag; connShift reads s[d-1])
///   delta[i] += |w' - w|   (Diag then Shift for each j, j ascending, as the TS)
/// then every row whose squared length is above 1 is scaled back to length 1.
/// `self_states` is [neuron][dim] (each neuron's own state, as the TS reads it).
/// Receivers are independent, so big meshes split them across threads.
#[allow(clippy::too_many_arguments)]
pub fn oja_learn(sh: Shape, states: &[f32], self_states: &[f32], conn_diag: &mut [f32], conn_shift: &mut [f32],
                 rates: &[f32], delta_sums: &mut [f32], skip_idle: bool) {
    let (n, dd) = (sh.n, sh.d);
    let dn = dd * n;
    let one = |i: usize, cd: &mut [f32], cs: &mut [f32]| -> f32 {
        let rate = rates[i] as f64;
        let mut delta = 0f64;
        if !(skip_idle && rate == 0.0) {
            let si = &self_states[i * dd..i * dd + dd];
            for d in 0..dd {
                let sj = &states[d * n..d * n + n];
                let src = (d + dd - 1) % dd;
                let sjs = &states[src * n..src * n + n];
                let sid = si[d] as f64;
                let rate_sid = rate * sid;
                let oja = rate * sid * sid;
                let wd = &mut cd[d * n..d * n + n];
                let ws = &mut cs[d * n..d * n + n];
                for j in 0..n {
                    if j == i {
                        continue;
                    }
                    let old = wd[j] as f64;
                    let v = old + rate_sid * sj[j] as f64 - oja * old;
                    let new = if v < -2.0 { -2.0 } else if v > 2.0 { 2.0 } else { v };
                    wd[j] = new as f32;
                    delta += (new - old).abs();
                    let old = ws[j] as f64;
                    let v = old + rate_sid * sjs[j] as f64 - oja * old;
                    let new = if v < -2.0 { -2.0 } else if v > 2.0 { 2.0 } else { v };
                    ws[j] = new as f32;
                    delta += (new - old).abs();
                }
            }
        }
        // the row normalisation (its own pass in the TS, after every receiver's update;
        // rows of other receivers are untouched by this one, so doing it here is the same)
        if rate != 0.0 {
            for d in 0..dd {
                for w in [&mut cd[d * n..d * n + n], &mut cs[d * n..d * n + n]] {
                    let mut norm = 0f64;
                    for &v in w.iter() {
                        norm += v as f64 * v as f64;
                    }
                    if norm > 1.0 {
                        let k = 1.0 / norm.sqrt();
                        for v in w.iter_mut() {
                            *v = (*v as f64 * k) as f32;
                        }
                    }
                }
            }
        }
        delta as f32
    };
    let threads = threads_for(n * dn);
    if threads <= 1 {
        for i in 0..n {
            let (cd, cs) = (&mut conn_diag[i * dn..(i + 1) * dn], &mut conn_shift[i * dn..(i + 1) * dn]);
            delta_sums[i] = one(i, cd, cs);
        }
        return;
    }
    let per = (n + threads - 1) / threads;
    let one = &one;
    std::thread::scope(|scope| {
        for (t, ((cd, cs), ds)) in conn_diag[..n * dn].chunks_mut(per * dn).zip(conn_shift[..n * dn].chunks_mut(per * dn))
            .zip(delta_sums[..n].chunks_mut(per)).enumerate() {
            scope.spawn(move || {
                for (h, out) in ds.iter_mut().enumerate() {
                    let i = t * per + h;
                    *out = one(i, &mut cd[h * dn..(h + 1) * dn], &mut cs[h * dn..(h + 1) * dn]);
                }
            });
        }
    });
}

/// The wave inputs one tick of settle() reads for every receiver.
pub struct WaveIn<'a> {
    pub prev_wave_re: &'a [f32],
    pub prev_wave_im: &'a [f32],
    pub conn_gain: &'a [f32],
    pub conn_cos: &'a [f32],
    pub conn_sin: &'a [f32],
    pub sender_gain: &'a [f32],
    pub net_weight_re: &'a [f32],
    pub net_weight_im: &'a [f32],
    pub net_bias_re: &'a [f32],
    pub net_bias_im: &'a [f32],
    pub conn_bias_re: &'a [f32],
    pub conn_bias_im: &'a [f32],
    pub conn_shift: &'a [f32],
    pub wave_bin: &'a [i32],
    pub prev_pool_re: &'a [f32],
    pub prev_pool_im: &'a [f32],
    pub bins: usize,
}

/// What each receiver hears along its connections (settle()'s wave block, the
/// N*N part): every sender's wave edited by the connection and multiplied in,
/// the size kept in logs. `out[4i..4i+4]` = running product re, im, sum of log
/// magnitudes, count. The nth root and everything per neuron stay in the TS.
///
/// Same arithmetic in the same order as the TS. The one call that can differ is
/// the log: this is the C library's, which is what Bun's Math.log is too, so
/// under Bun it is identical; Node's Math.log is V8's own and is off in the last
/// bit for about one value in ten.
pub fn wave_hear(n: usize, w: &WaveIn, out: &mut [f64]) {
    let one = |i: usize, o: &mut [f64]| {
        let row = i * n;
        let (nwr, nwi) = (w.net_weight_re[i] as f64, w.net_weight_im[i] as f64);
        let (nbr, nbi) = (w.net_bias_re[i] as f64, w.net_bias_im[i] as f64);
        let (mut hr, mut hi, mut lm, mut count) = (1f64, 0f64, 0f64, 0f64);
        for k in 0..n {
            if k == i {
                continue;
            }
            let in_re = w.prev_wave_re[k] as f64;
            let in_im = w.prev_wave_im[k] as f64;
            let gain = w.conn_gain[row + k] as f64;
            let own_re = gain * w.conn_cos[row + k] as f64;
            let own_im = gain * w.conn_sin[row + k] as f64;
            let share = w.sender_gain[k] as f64;
            let weight_re = own_re + nwr * share;
            let weight_im = own_im + nwi * share;
            let bias_re = w.conn_bias_re[row + k] as f64 + nbr * share;
            let bias_im = w.conn_bias_im[row + k] as f64 + nbi * share;
            let edit_re = weight_re + bias_re;
            let edit_im = weight_im + bias_im;
            let mut re = edit_re * in_re - edit_im * in_im;
            let mut im = edit_re * in_im + edit_im * in_re;
            let shift = w.conn_shift[row + k] as f64;
            if shift != 0.0 {
                let b = w.wave_bin[k] as usize;
                let nb = if b == 0 { w.bins - 1 } else { b - 1 };
                re += shift * w.prev_pool_re[nb] as f64;
                im += shift * w.prev_pool_im[nb] as f64;
            }
            let mag = (re * re + im * im).sqrt();
            if mag > 0.0 {
                lm += mag.ln();
                let ur = re / mag;
                let ui = im / mag;
                let nr = hr * ur - hi * ui;
                hi = hr * ui + hi * ur;
                hr = nr;
                count += 1.0;
            }
        }
        o[0] = hr;
        o[1] = hi;
        o[2] = lm;
        o[3] = count;
    };
    let threads = threads_for(n * n * 4);
    if threads <= 1 {
        for i in 0..n {
            one(i, &mut out[i * 4..i * 4 + 4]);
        }
        return;
    }
    let per = (n + threads - 1) / threads;
    let one = &one;
    std::thread::scope(|scope| {
        for (t, chunk) in out[..n * 4].chunks_mut(per * 4).enumerate() {
            scope.spawn(move || {
                for (h, o) in chunk.chunks_mut(4).enumerate() {
                    one(t * per + h, o);
                }
            });
        }
    });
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

    /// The TS loop, written plainly, for the shapes below.
    fn reference(sh: Shape, st: &[f32], cd: &[f32], cs: &[f32], inp: &NumericIn, which: &[i32]) -> (Vec<f32>, f64) {
        let (n, dd) = (sh.n, sh.d);
        let mut next = vec![0f32; n * dd];
        let mut energy = 0.25f64;
        for &iv in which {
            let i = iv as usize;
            for d in 0..dd {
                let src = (d + dd - 1) % dd;
                let ro = i * dd * n + d * n;
                let dot = |row: usize, w: &[f32]| {
                    let mut s = 0f64;
                    let mut j = 0i64;
                    while j < n as i64 - 7 {
                        let ju = j as usize;
                        let mut g = st[row * n + ju] as f64 * w[ro + ju] as f64;
                        for k in 1..8 { g += st[row * n + ju + k] as f64 * w[ro + ju + k] as f64; }
                        s += g;
                        j += 8;
                    }
                    while (j as usize) < n { s += st[row * n + j as usize] as f64 * w[ro + j as usize] as f64; j += 1; }
                    s
                };
                let at = i * dd + d;
                let conn = (dot(d, cd) + dot(src, cs) * inp.strength) * inp.inv_conn_n;
                let z = inp.bias[at] as f64 + conn * inp.scale[at] as f64 + inp.gain[at] as f64 * inp.mean[d] as f64
                    + inp.add[at] as f64 + inp.wave_term[i] as f64;
                let c = z.tanh();
                next[at] = c as f32;
                if d > 0 { energy += c * c; }
            }
        }
        (next, energy)
    }

    #[test]
    fn numeric_update_matches_the_plain_loop_bit_for_bit() {
        for &(n, dd) in &[(5usize, 3usize), (8, 4), (16, 65), (19, 9), (33, 13), (130, 33)] {
            let f = |len: usize, a: usize, b: usize, sc: f32| -> Vec<f32> { (0..len).map(|i| ((i * a % b) as f32 / (b as f32 / 2.0) - 1.0) * sc).collect() };
            let st = f(n * dd, 37, 101, 0.9);
            let cd = f(n * dd * n, 53, 97, 0.4);
            let cs = f(n * dd * n, 29, 89, 0.4);
            let (bias, scale, gain, add) = (f(n * dd, 7, 13, 0.1), f(n * dd, 11, 17, 1.0), f(n * dd, 3, 19, 0.2), f(n * dd, 5, 23, 0.1));
            let (mean, wave) = (f(dd, 3, 7, 0.3), f(n, 5, 11, 0.05));
            let inp = NumericIn { bias: &bias, conn_bias_row_sum: None, scale: &scale, gain: &gain, add: &add, mean: &mean, wave_term: &wave, strength: 0.37, inv_conn_n: 1.0 / (n as f64).sqrt() };
            let which: Vec<i32> = (0..n as i32).filter(|i| i % 3 != 1).collect();
            let (want, want_e) = reference(Shape { n, d: dd }, &st, &cd, &cs, &inp, &which);
            let mut next = vec![0f32; n * dd];
            let mut drive = vec![0f64; n];
            let e = numeric_update(Shape { n, d: dd }, &st, &cd, &cs, &inp, &mut next, &mut drive, &which, true, 0.25);
            assert_eq!(e.to_bits(), want_e.to_bits(), "energy n {n} d {dd}");
            for k in 0..next.len() { assert_eq!(next[k].to_bits(), want[k].to_bits(), "n {n} d {dd} at {k}"); }
        }
    }
}

