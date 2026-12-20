//! NeuroClaw native kernels. Rust standard library only (no crates, no Cargo):
//! the repo takes no third-party code, so this is built with plain `rustc`
//! through `node scripts/build-native.mjs`.
//!
//! Each module mirrors an existing kernel so the two can be checked against
//! each other:
//!   - `hdmath` mirrors the vector operations in `asi_core/hyperdim_thinking.py`
//!   - `ring` mirrors the overwrite-oldest buffer in `InfiniteZipLoop`
//!     (`models && skills/core/zip-io.ts`)
//!   - `hyper` mirrors the two hot loops of HyperDimensionalEngine.settle()
//!     in `models && skills/core/onebrain.ts`
//!   - `q8` mirrors the open model's 8-bit matmul in
//!     `models && skills/core/open-model/kernel.ts` (and is what the addon runs)

pub mod hdmath;
pub mod hyper;
pub mod q8;
pub mod fused;
pub mod ring;
