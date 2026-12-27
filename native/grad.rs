//! The way back through the open model's output layer, for teaching net skills
//! (kimi-model.ts headLoss): a weighted sum of the rows of an 8-bit matrix.
//!
//!   out[c] += sum_r  g[r] * s[r][c / 32] * w[r][c]
//!
//! The same sum as the TypeScript loop it stands in for, in 32-bit floats.
//! Every lesson a skill is shown runs it once over every word the model knows.

use crate::q8::GROUP;

/// Rows whose weight is smaller than this add nothing worth having (as in the TypeScript loop).
const LEAST: f32 = 1e-6;

/// # Safety
/// `w` holds g.len()*out.len() bytes, `s` g.len()*out.len()/32 floats; out.len() % 32 == 0.
pub unsafe fn add_rows(w: *const i8, s: *const f32, g: &[f32], out: &mut [f32]) {
    #[cfg(target_arch = "x86_64")]
    {
        if std::is_x86_feature_detected!("avx2") {
            return add_rows_avx2(w, s, g, out);
        }
    }
    add_rows_plain(w, s, g, out)
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn add_rows_avx2(w: *const i8, s: *const f32, g: &[f32], out: &mut [f32]) {
    add_rows_plain(w, s, g, out)
}

#[inline(always)]
unsafe fn add_rows_plain(w: *const i8, s: *const f32, g: &[f32], out: &mut [f32]) {
    let cols = out.len();
    let ng = cols / GROUP;
    for (r, &gr) in g.iter().enumerate() {
        if gr.abs() < LEAST {
            continue;
        }
        let row = std::slice::from_raw_parts(w.add(r * cols), cols);
        let scales = std::slice::from_raw_parts(s.add(r * ng), ng);
        for ((o, x), &sc) in out.chunks_exact_mut(GROUP).zip(row.chunks_exact(GROUP)).zip(scales) {
            let gs = gr * sc;
            for k in 0..GROUP {
                o[k] += gs * x[k] as f32;
            }
        }
    }
}
