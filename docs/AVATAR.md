# The avatar

`/avatar` shows no face until you pick one: **No face** (the default, just the ring), **Man** or **Woman**. The choice
stays on the device. Drag turns the body, the wheel or two fingers come closer, and the buttons make it move. On a wide
window the body you picked also stands in the corner of the chat page.

## The AI moves it

While a body is on your screen, and only then, the AI can move it. Three ways in, one line to the page
(`models && skills/core/body-control.ts`):

| Who | How |
|---|---|
| The open model (Kimi), in a chat reply | the command `body({"move":"wave"})` beside `say(...)` |
| The open model in the agent harness | the `body` tool, same words |
| NeuroClaw's own network | a neuron for every move (`plugins/body.ts`); it has to learn when to fire them |

You can ask by name too: `body wave`, `body bow, wave`, `body moves`.

- **Moves:** wave, walk, dance, jump, nod, shake, bow, clap, point, shrug, spin, kick, squat, stretch, look.
- **Joints,** in degrees: `body({"right_arm_out":90,"right_elbow":45,"seconds":2})`. Every joint is held to what a person
  can do. The list is `BODY_JOINTS`.
- **Several in a row:** `body({"steps":[{"move":"bow"},{"head_tilt":15,"seconds":1}]})`, 12 at most.

It also listens, thinks, talks with its hands and looks sorry by itself, as those things happen on the page.

## How it is made

`interface/avatar-body.ts`: code only. Each person is sculpted from rounded shapes, turned into triangles in the page,
hung on 17 bones and drawn with WebGL. There is no model file, picture or library. With reduced motion on it takes the
pose and stands still in it. Without WebGL the page says so and shows no face.
