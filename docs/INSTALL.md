# 🧠 Neuroclaw — Easy Installation Guide

## Quick Start (Recommended)

### One-Click Install

Run the installer script to set up everything automatically:

```bash
./scripts/install.sh
```

This will:
1. ✅ Install all dependencies (Node.js + Python)
2. ✅ Build the application
3. ✅ Create a desktop shortcut (Linux/macOS)
4. ✅ Set up a simple start script

### After Installation

**Launch the app in any of these ways:**

1. **Desktop Icon** — Click the Neuroclaw icon in your applications menu
2. **Terminal** — Run `./start.sh` from the Neuroclaw directory
3. **Node** — Run `node --run app` (its own window) or `node --run dev` (the server only)

The app will open automatically at: **http://localhost:3000**

---

## Manual Installation

If you prefer to install manually:

### Prerequisites

- **Node.js 22+** — [Download](https://nodejs.org/). npm, Docker and Bun are not used.
- **Python 3.11+** — [Download](https://python.org/)
- **Git** — For cloning the repository

### Step 1: Install Dependencies

There are no JavaScript packages to install: the app builds itself with Node, and downloads the TypeScript compiler the first time.

```bash
# Install Python packages
cd "model && skills manager"
pip install -r requirements.txt
cd ..
```

### Step 2: Build the App

```bash
node scripts/build-backend.mjs   # optional: every run command below does this first
```

### Step 3: Run the App

```bash
# The app in its own window
node --run app

# The server only, on http://localhost:7861
node --run dev
```

---

## What Gets Installed?

| Component | Description |
|-----------|-------------|
| **Web UI** | React-based dashboard with 3D neural mesh visualization |
| **Backend** | TypeScript/Node.js runtime for plugins and extensions |
| **AI Core** | Python-based neural mesh engine (all-to-all neuron network) |
| **Desktop Shortcut** | Easy launch from your applications menu |

---

## First Launch

When you first start Neuroclaw:

1. The web interface opens in your browser
2. The neural mesh initializes (may take a few seconds)
3. You can start chatting, training, or exploring plugins

### Default Ports

- **Web Interface**: http://localhost:3000
- **Backend API**: http://localhost:8000 (if running)

---

## Troubleshooting

### Port Already in Use

If port 3000 is busy, the app will show an error. Try:

```bash
# Kill processes on port 3000
lsof -ti:3000 | xargs kill -9  # macOS/Linux
```

### Missing Dependencies

```bash
# Only for the tests and the type check; the app needs no packages
node --run setup
```

### Python Issues

```bash
# Create a fresh virtual environment
cd "model && skills manager"
rm -rf venv
python3 -m venv venv
source venv/bin/activate  # Linux/macOS
pip install -r requirements.txt
```

---

## Uninstall

From the repository folder, run:

```bash
node --run uninstall
```

Or run `./scripts/uninstall.sh` directly. The command asks for confirmation; use
`node --run uninstall -- --yes` to skip the prompt, or add `--dry-run` to preview.

It removes the desktop shortcut and this checkout's per-user `osai`, Atlas and
KOS command links. It keeps the source checkout, downloaded model weights,
settings, memory, Atlas data and the separately installed KOS files. To remove
the source code as well, delete the repository folder yourself.

---

## Need Help?

- Check the [README.md](README.md) for detailed documentation
- See [DEPLOYMENT.md](DEPLOYMENT.md) for advanced setup
- Review [ARCHITECTURE.md](ARCHITECTURE.md) to understand the system

**Enjoy your local AI! 🎉**
