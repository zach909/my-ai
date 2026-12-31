# Architecture Overview

## System Summary

NeuroClaw is a private, local AI system that runs on your own machine, built for Linux first (Debian and KOS). It is powered by **OneBrain**, the neural mesh engine that does the actual computation — neuron connectivity, quantization, net-skill routing — described throughout this wiki. The network is the architecture; a model such as Kimi is a part that fits into it. NeuroClaw the agent is composed of skills, each trained and packaged by the [[Builder|Extension Builder]] and grafted into OneBrain as a routable net-skill region (see [[MoE|Net-Skill Routing]]).

**Key Principle**: NO EXTERNAL AI SERVICES - all AI processing happens locally. Bun commands are the way in and out of the network.

The owner's design next to what the code does today, the hard rules and the questions still open: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## Core Subsystems

### Background Systems (Learning & Memory)

#### 1. Quantization
- **Purpose**: Run models efficiently after building
- **Method**: 4-bit quantization (symmetric/asymmetric/mixed)
- **Benefits**: Faster execution, power savings
- **Zero-Sum Game**: Total neurons = total value points

#### 2. Elastic Value Budget (ValueRangeAllocator)
- **Purpose**: Manages neuron learning rates based on importance
- **Mechanism**: 
  - Higher value neurons change less (stable knowledge)
  - Lower value neurons learn more (adaptive learning)
  - More input + less value = more change
  - More value + less input = less change
- **Why**: Learn but do not forget

#### 3. Self-Built Extensions
- **Purpose**: AI creates extensions to store memory and logic
- **Builder**: NeuroLang-based with drag-and-connect interface
- **Example**: Coding extension created when model learned to code

#### 4. RLM Training & Reasoning
- **Purpose**: Autonomous guidance using Reinforcement Learning
- **Features**: Loop detection, lookahead steps, experience replay
- **Why**: Keeps the autonomous part on track

#### 5. Empathy Engine
- **Purpose**: Keep model aligned with user feelings
- **Mechanism**: Understands and mirrors user emotions
- **Why**: Make decisions without user intervention

### Foreground Systems (Processing & Reasoning)

#### 1. Net-Skill Routing (replaced the MoE)
- **Purpose**: Only the skill regions an input is about compute on a tick
- **Mechanism**: Each skill/plugin is a named region of the one mesh; the input is scored against each region's meaning and the top-k become the tick's active groups (see [[MoE|Net-Skill Routing]])
- **Benefits**: No second gating network; a region is chosen for what it means

#### 2. Hub System (NeuronMesh)
- **Purpose**: Non-linear, autonomous computation with a larger context
- **Design**: Neurons talk through hubs, and the network settles into one overall state
- **Today**: The live mesh still connects each neuron to every other (see [[Neuron-Mesh]])
- **Benefits**: 
  - Never forgets context as new prompts are added
  - Enables autonomous operation
  - Easy plugin integration

#### 3. Hyper-Dimensional Thinking
- **Purpose**: Multi-state reasoning and novelty detection
- **Mechanism**: 
  - Each neuron has multi-ball states
  - Changes based on its input AND all other neurons' input
  - Complex cross-influence mathematics
- **Benefits**: 
  - Model understands what has already been done
  - Will not repeat actions/thoughts
  - Can read its own thoughts

#### 4. NeuroLang Processing
- **Purpose**: Long context processing through custom language
- **Mechanism**: 
  - All components and words are zipped
  - Zipped version is quantized
  - Connections drawn from thesaurus, defined by dictionary

#### 5. Bun Loop
- **Purpose**: The one way in and out of the AI
- **Mechanism**: What comes in is Bun command code, and so is what goes out ([docs/BUN_LOOP.md](../docs/BUN_LOOP.md))
- **Zip Loop**: The older loop is off by default (`NEUROCLAW_ZIP_LOOP=on` with `NEUROCLAW_ONLY_BUN_LOOP=off`, see [[Zip-IO]])

#### 6. Quantum Neural Net
- **To be replaced** by something simpler; the replacement is not chosen (see [[Quantum-Net]])

## Extension System

### Plugins
- **Definition**: API connections to external services
- **Categories**: Camera, Microphone, File System, Browser, etc.
- **Integration**: Easy drop-in because plugins only bring input and output

### Skills
- **Definition**: Regions grafted into the mesh, chosen by net-skill routing
- **Categories**: Plugin-maker, Skill-maker, Coding, Image, Video, Game

### Extension Builder Features
- Save without quantization / Install with quantization
- Drag and connect neurons visually
- Search neurons across large networks
- Add API output layers
- Net Search: Deep learning-powered search
- Code-to-Net: Import binary code as neural networks

## Platform Support

- **Operating Systems**: Mac, Windows, Linux
- **Privacy**: Private by default, data encrypted end-to-end
- **System Access**: Terminal, File System, Multi-desktop (any Linux desktop)
- **Multi-Input**: Multiple mouse/keyboard support (no tug-of-war)

## Pipeline Flow

1. **Input**: What the person wrote, as Bun command code
2. **NeuroLang Parsing**: Parse input through custom language interpreter
3. **Net-Skill Routing**: Switches on the skill regions the input is about
4. **Mesh Propagation**: Activations propagate through the mesh until it settles
5. **Hyperdimensional Processing**: Multi-state reasoning with novelty detection
6. **RLM Decision**: Reinforcement learning selects action, avoids loops
7. **Reply**: Written as Bun command code
8. **Extension Creation**: If new capability learned, create extension via builder

## Key Benefits

- **Autonomous**: Never stops, maintains infinite context
- **Efficient**: Quantization, net-skill routing, zero-sum value allocation
- **Adaptive**: Elastic value budget protects important knowledge
- **Self-Improving**: Creates extensions to save learned capabilities
- **Private**: All local, encrypted end-to-end, no external APIs
- **Extensible**: Plugins, skills, community contributions

---

See also: [[Home]], [[NeuroLang]], [[Plugins]], [[Skills]]
