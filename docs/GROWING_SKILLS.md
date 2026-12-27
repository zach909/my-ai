# Growing skills: how the AI works, and how it makes new skills

Zach, December 27: "skill extension builder and how AI actually works like the hyperdimension, non-linear growing etc".

Every claim here carries one of three labels. **Measured** means a number from the real Moonlight 16B on text it had not
learned from. **Built** means the code runs and is tested, and nothing shows yet that it makes the AI better. **Idea**
means nobody has tried it here.

## How the AI actually works

**It is one big shared space.** Moonlight holds each piece of text as 2,048 numbers: one point in a space of 2,048
dimensions. That is what "hyperdimensional" means here. The point goes through 27 layers. Each layer reads it and adds
something to it. Nothing is handed over in words between the parts. (Built; this is how the model file runs.)

**Skills already share that space.** From the second layer on, each layer has 64 islands (experts), and 6 of them wake
for each piece. A net skill is a few more neurons after the last layer that read the same point and add to it, with a
gate that keeps them shut when they have nothing to add. A new skill can therefore be put in without touching a single
one of the old numbers. (Built.)

**A direction is a meaning.** Requests that need the same thing lie in the same direction. One neuron pointed at one
example is enough to recognise others like it: that found 83 of 103 needed features in requests never seen, where
trained gates found 61. (Measured December 26, `feature-skills.ts`.)

DIMS

**Non-linear is what makes neurons worth adding.** Without a bend between two layers, any number of neurons collapses
into one straight-line step. Each neuron here bends (silu), and the gate multiplies, so more neurons can hold more
shapes. That is standard neural network fact, not something found in this repo.

**The mesh is a separate network.** `HyperDimensionalEngine` (`onebrain.ts`) is the repo's own all-connected network and
also gives every neuron many dimensions. It runs beside the model. It does not write the replies. On the small language
test it still trails a plain GRU of the same size by 0.033 nats a byte (Measured, `benchmarks/BRUTAL.md`), so growing was
put on the model that talks, not on the mesh.

## The skill extension builder

There are already several builders. They stay, and this joins the last step to the first:

| Step | What does it | State |
| --- | --- | --- |
| Notice something worth learning | `self-extend.ts` after a hard task, `self-learn.ts` after a good one | Built, off by default |
| Choose what to make | a tool or plugin when code is missing, guidance when it is about how to work, a net skill when there are 12 or more good examples | Built, off by default |
| Try it | plugins in the sandbox, guidance on trial for 5 uses, net skills on held-out text | Built |
| **Extend it when more examples come** | **`grow-skill.ts`: the same skill carries on with the neurons it has and grows** | **New, off by default** |
| Join two skills that learned the same thing | nothing yet | Idea |

The mesh's Extension Builder at `/builder` makes networks by hand for the mesh and is not changed.

## Growing

`NEUROCLAW_GROW_SKILLS=on` changes how every net skill is made:

1. **Starts small.** 4 neurons instead of 64, or the installed skill of the same name.
2. **Doubles when it is stuck.** When a pass over the lessons no longer helps on the check text, that pass is taken back
   and the neurons double: 4, 8, 16, up to 256. That is the non-linear growing: it speeds up while it pays, and a growth
   that does not pay is taken back.
3. **Grows where it is wrong.** Each new neuron is pointed at one place the skill still gets most wrong. It starts
   silent, so being born changes nothing.
4. **Prunes.** Neurons the check text does not miss are dropped at the end.
5. **Remembers its lessons.** Its notes are kept beside it in `notes.txt`, on this computer only, and gone over again
   when it is extended. Shared skills carry numbers only, as before.

It gets no more passes over the lessons than a skill of fixed size (18), and it is installed under the same rule: only if
text it never learned from gets better and ordinary text does not get worse.

```
NEUROCLAW_GROW_SKILLS=on bun scripts/open-model.mjs skill pets "Your dog is called Pickle." "Your cat is called Olive."
NEUROCLAW_GROW_SKILLS=on bun scripts/open-model.mjs skill pets "Your cat is afraid of the vacuum."   # extends it
bun scripts/open-model.mjs skills
```

## A bug this turned up (fixed for everyone, not behind the switch)

When a skill was taught again under the same name, which `self-learn.ts` does after every 8 new examples, the new one
learned **on top of** the old one and then replaced it on disk. After a restart only the new one was there, without the
one it leaned on. Now the old one is taken off while the new one learns, and it stays unless the new one beats it.

## Measured

RESULTS

## Only ideas so far

- **Skills that make skills.** Splitting a skill in two when its neurons fall into two groups, and joining two that point
  the same way.
- **Growing deeper.** All added neurons sit after the last layer. Putting them inside the model needs the model run
  backwards, which is not written.
- **Binding.** Multiplying two directions to hold a pair ("Pickle" with "dog") in one point is a known method called
  hyperdimensional computing. The Python `asi_core/hyperdim_thinking.py` has it. The model that talks does not use it.
- **Unlimited growth.** Nothing here shows the AI getting generally smarter by growing. A net skill learns one subject.
