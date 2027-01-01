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

**The space is far less full than its size suggests.** Of 2,048 dimensions, Moonlight's last state spreads over only
about 21 (participation ratio over 1,306 states from eight wiki pages; random points of the same number would give 797).
Two of its states have a typical overlap of 0.14, random ones 0.015. So there is room for skills, but text about similar
things is crowded into the same corner. That fits what blocked growing below: what a skill adds for its own job also
leaks into ordinary text. (The numbers are measured. That this is the cause is an idea.)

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
| **Extend it when more examples come** | **`grow-skill.ts`: the same skill carries on with the neurons it has and grows** | **Built, on by default since 2027-01-01** |
| Join two skills that learned the same thing | nothing yet | Idea |

The mesh's Extension Builder at `/builder` makes networks by hand for the mesh and is not changed.

## Growing

On by default since 2027-01-01, because Zach chose it, not because it won (see Measured). `NEUROCLAW_GROW_SKILLS=off`
goes back to fixed skills of 64 neurons. It changes how every net skill is made, except the ones that
connect the repo's own AIs to Kimi (`ai-connect.ts`): grown, one of those let an AI that only flips coins through, so
they keep their fixed 16 neurons:

1. **Starts small.** 4 neurons instead of 64, or the installed skill of the same name.
2. **Doubles while it pays.** After every pass over the lessons that helps on the check text the neurons double: 4, 8, 16,
   up to 128. That is the non-linear growing. The first growth that does not pay is taken back.
3. **New neurons start silent**, so being born changes nothing until they learn.
4. **Prunes.** Neurons the check text does not miss are dropped at the end.
5. **Remembers its lessons.** Its notes are kept beside it in `notes.txt`, on this computer only, and gone over again
   when it is extended. Shared skills carry numbers only, as before.

It gets no more passes over the lessons than a skill of fixed size (18), and it is installed under the same rule: only if
text it never learned from gets better and ordinary text does not get worse.

```
node scripts/open-model.mjs skill pets "Your dog is called Pickle." "Your cat is called Olive."
node scripts/open-model.mjs skill pets "Your cat is afraid of the vacuum."   # extends it
node scripts/open-model.mjs skills
```

## A bug this turned up (fixed for everyone, not behind the switch)

When a skill was taught again under the same name, which `self-learn.ts` does after every 8 new examples, the new one
learned **on top of** the old one and then replaced it on disk. After a restart only the new one was there, without the
one it leaned on, and it was useless (14.8% right, against 15.9% for the model with no skill). Self-learning is off by
default, so this only hit people who turned it on or ran `open-model.mjs skill` twice with one name. Now the old one is taken off while the new one learns, and it stays unless the new one beats it.

## Measured

Real Moonlight 16B (q4 islands), December 27. The job: a message, and the name of the part of the app it needs (17 names
or "none", from `feature-skills-data.ts`). Three random deals of the lessons, 90 exam lessons in each that never taught
anything or picked anything. An answer is right when every piece of it scores highest among the pieces the job's answers
use. The learning step (3e-4) and the way of growing were chosen on a fourth deal that is not counted here.

**Teaching a skill a second time** (80 lessons, then all 160):

| | right on the exam | exam loss |
| --- | --- | --- |
| Moonlight alone | 15.9% | 5.669 |
| before the fix, after a restart | 14.8% | 4.896 |
| **fixed: learned again from the start, 64 neurons** | **66.7%** | **0.612** |
| growing (the default now): the first skill extended | 54.1% | 0.983 |

**A new skill** (96 lessons):

| | right on the exam | exam loss |
| --- | --- | --- |
| fixed, 64 neurons (what the app did until 2027-01-01) | 53.7% | 0.881 |
| growing from 4, ended at 128 | 57.4% | 0.854 |

- **The fix is clear:** it was better on every deal, by 47, 42 and 51 answers out of 90.
- **Growing a new skill is a tie.** It is 0.027 better with a standard error of 0.076, better on two deals and worse on
  one, and it ends twice as large. That is not a win.
- **Extending a skill by growing is worse** than learning it again, on all three deals. Every extension was refused, so
  the first skill stayed as it was. The refusals came from the rule that ordinary text may not get
  worse: the first skill had already used up what the rule allows.
- **Pointing new neurons at what the skill gets most wrong did not help:** 0.903 against 0.608 for random directions, on
  the one practice deal. Random is what is used now.
- **Some jobs refuse any skill.** For "does this command end or keep running?" nothing beat Moonlight alone, fixed or
  growing, and nothing was installed. (One deal.)
- **A page of the wiki does not teach a skill.** On two pages of about 400 pieces, at two learning steps, skills passed
  the check and then mostly made unseen paragraphs of the same page worse (-0.14 to +0.01 nats a piece). A small check
  text lets such skills through. The daily improvement has a separate exam for exactly this; other skills do not.

**Teaching is quicker for everyone.** The way back through the output layer runs in Rust and several lessons go through
it at once: 263 ms a lesson before with 4 threads, 32 ms now with one. The loss is the same to the bit and the gradient
to 0.0002%.

Run it yourself (about 30 minutes to read, then 3 to 8 minutes a run):

```
node benchmarks/grow_skill_benchmark.mjs read /tmp/states
node benchmarks/grow_skill_benchmark.mjs again /tmp/states --job features --way fixed --seed 1 --lessons 160 --lr 3e-4
node benchmarks/grow_skill_benchmark.mjs table /tmp/states
```

## Next step

Make room before adding neurons. The limit was the skill leaking into ordinary text, not its size. The gate should learn
that boundary from more ordinary text, and a skill should have an exam of its own before it is installed, as the daily
improvement does. Growing is worth trying again after that.

## Only ideas so far

- **Skills that make skills.** Splitting a skill in two when its neurons fall into two groups, and joining two that point
  the same way.
- **Growing deeper.** All added neurons sit after the last layer. Putting them inside the model needs the model run
  backwards, which is not written.
- **Binding.** Multiplying two directions to hold a pair ("Pickle" with "dog") in one point is a known method called
  hyperdimensional computing. The Python `asi_core/hyperdim_thinking.py` has it. The model that talks does not use it.
- **Unlimited growth.** Nothing here shows the AI getting generally smarter by growing. A net skill learns one subject.
