/**
 * Alternatives that are flagged but not written yet. Each flag falls back to
 * the original and says so once (altStub in ../alt-components.ts). The plans
 * are in docs/ALT_COMPONENTS.md; the short form is here.
 */
export const STUB_PLANS = {
  DYT_NORM:
    "Dynamic Tanh, DyT(x) = gamma * tanh(alpha * x) + beta (Zhu, Chen, He, LeCun, Liu, CVPR 2025, https://arxiv.org/abs/2503.10622). " +
    "It replaces RMSNorm only in a model trained (or fine-tuned) with it; the Qwen/Kimi weights were trained with RMSNorm, so " +
    "swapping it at inference breaks them. TODO: add DyT to the mesh's own trainable blocks (elastic core) and to net-skills, " +
    "then fit alpha per layer by distillation from the RMSNorm model.",
  LINEAR_ATTENTION:
    "Linear-time recurrent attention, RWKV (Peng et al., 2023, https://arxiv.org/abs/2305.13048); the Kimi path " +
    "already runs one such layer type (KDA, a gated delta rule) on most of its layers. TODO: for the Qwen path, distil each " +
    "softmax-attention layer into a gated linear recurrence (state of headDim x headDim per head) and check held-out loss.",
  ALIBI_POSITIONS:
    "ALiBi, a fixed linear distance penalty on attention scores (Press, Smith, Lewis, ICLR 2022, https://arxiv.org/abs/2108.12409). " +
    "Needs training with it; pretrained rotary weights do not work without rotary. TODO: use ALiBi in any attention the mesh trains itself.",
  MATMUL_FREE:
    "Ternary add/subtract-only dense layers (Zhu et al., 'Scalable MatMul-free Language Modeling', https://arxiv.org/abs/2406.02528). " +
    "TODO: pack TERNARY_WEIGHTS output 4 weights per byte and write an add-only kernel in kernel.ts (WebAssembly) and native/q8.rs; " +
    "until then ternary weights run on the int8 kernel.",
  VSA_EMBEDDING:
    "Holographic / VSA binding of raw bytes instead of a learned embedding table (Plate, 'Holographic Reduced Representations', " +
    "IEEE TNN 1995, https://doi.org/10.1109/72.377968). The mesh already reads raw bytes with no tokenizer; the open model's " +
    "piece table and embedding are part of its weights and cannot be swapped without retraining. TODO: none for the open model; " +
    "the mesh already has this.",
} as const;
