# 🧠 Neuroclaw — 1-Minute Quick Start

## Install & Run

### Option 1: One-Click Installer (Recommended)

```bash
./install.sh
```

That's it! The installer will:
1. Install all dependencies
2. Build the app
3. Create a desktop icon
4. Launch the application

### Option 2: Manual Setup

```bash
# Build and run (needs Node.js 22 or newer; there is nothing to install first)
node --run app
```

## Launch Methods

After installation, you can start Neuroclaw in **4 ways**:

| Method | Command | Description |
|--------|---------|-------------|
| **Desktop App** | Click the icon | Double-click from applications menu |
| **Terminal** | `./start.sh` | Simple launcher script |
| **Node** | `node --run app` | Builds it and opens its window |
| **Python** | `python3 app.py` | The same, started from Python |

## Which hardware the AI uses

One flag, on any run command: `node --run app -- --hardware=cpu=6,gpu=off,npu=off,tpu=off,ram=4096,native=off`. The same line in `NEUROCLAW_HARDWARE` works too, and Settings > General > Hardware has the ones that do something. Leave a part out, or write `auto`, and it stays as it was. `node scripts/open-model.mjs hardware` shows this computer's hardware and what is set.

AMD processor and AMD graphics in one: `node --run app -- --hardware=amd`. It means the CPU as usual plus `gpu=amd`; add `cpu=6` after it to limit the threads. It is never on by itself.

The AI runs on the CPU. It has no GPU, NPU or TPU code yet: `gpu` only changes how the Python quantizer sizes a model (with `gpu=amd`, for an AMD card's own memory, or for normal memory when the graphics are built into the processor), and `npu` and `tpu` change nothing today. Details: `models && skills/core/hardware-flags.ts`.

## What to Expect

1. **First Launch** (~10-30 seconds)
   - Dependencies install
   - Application builds
   - Desktop shortcut created

2. **App Opens**
   - Browser opens to `http://localhost:3000`
   - Neural mesh initializes
   - You're ready to chat!

3. **Using the App**
   - Chat with your local AI
   - Visualize the neural mesh in 3D
   - Install plugins and skills
   - Train custom models

## Troubleshooting

**Port 3000 already in use?**
```bash
lsof -ti:3000 | xargs kill -9
```

**Need to reinstall?**
```bash
rm -rf dist
node --run app
```

**Want to uninstall desktop shortcut?**
```bash
# Linux
rm ~/.local/share/applications/neuroclaw.desktop

# macOS  
rm -rf /Applications/Neuroclaw.app
```

---

**📖 Full documentation:** See [INSTALL.md](INSTALL.md) and [README.md](README.md)
