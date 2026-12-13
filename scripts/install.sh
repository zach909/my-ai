#!/bin/bash
# NeuroClaw — OneBrain Installer
# Modern one-click installer with desktop integration

set -e

# Modern color palette (tech/AI themed). These must be real ANSI escape
# codes for `echo -e` to render them as color -- a bare hex string like
# "#3B82F6" is not an escape sequence and prints literally, e.g.
# "#3B82F6Detected OS: Linux" instead of colored text. The hex values above
# each name are the intended design colors; ANSI's fixed 16-color palette
# can only approximate them, so these pick the closest standard color.
BLUE='\033[0;34m'    # Bright blue   (#3B82F6)
PURPLE='\033[0;35m'  # Violet/purple (#8B5CF6)
CYAN='\033[0;36m'    # Cyan          (#06B6D4)
GREEN='\033[0;32m'   # Emerald green (#10B981)
YELLOW='\033[0;33m'  # Amber         (#F59E0B)
RED='\033[0;31m'     # Red           (#EF4444)
GRAY='\033[0;90m'    # Gray          (#6B7280)
NC='\033[0m'         # No Color

# Banner with gradient effect simulation
echo ""
echo -e "    ${BLUE}╔═══════════════════════════════════════════╗${NC}"
echo -e "    ${BLUE}║${NC}       ${PURPLE}🧠 Neuroclaw AI${NC} ${BLUE}║${NC}"
echo -e "    ${BLUE}║${NC}  ${CYAN}NeuroClaw Installer${NC}  ${BLUE}║${NC}"
echo -e "    ${BLUE}╚═══════════════════════════════════════════╝${NC}"
echo ""
echo -e "    ${GRAY}Next-generation local AI mesh system${NC}"
echo ""

# Check if running in correct directory
if [ ! -f "package.json" ]; then
    echo -e "${RED}Error: Please run this script from the Neuroclaw directory${NC}"
    exit 1
fi

# Detect OS
OS="$(uname -s)"
echo -e "${BLUE}Detected OS: ${OS}${NC}"

# Check required tools are installed and new enough. Side-effect-free (no
# installs), so it can be exercised directly in tests without triggering a
# real npm/pip install. Exits the whole script on failure, same as before
# this was split out of install_dependencies().
check_prerequisites() {
    # Check if Node.js is installed
    if ! command -v node &> /dev/null; then
        echo -e "    ${RED}✗ Node.js is not installed. Please install Node.js 18+ first.${NC}"
        echo "    Visit: https://nodejs.org/"
        exit 1
    fi

    # Check Node.js is new enough -- an old version passes the check above
    # but fails confusingly later, deep inside npm/pnpm install or vite build
    NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
    if [ "$NODE_MAJOR" -lt 18 ]; then
        echo -e "    ${RED}✗ Node.js 18+ required (found $(node -v)). Please upgrade.${NC}"
        echo "    Visit: https://nodejs.org/"
        exit 1
    fi

    # Check if Python is installed
    if ! command -v python3 &> /dev/null; then
        echo -e "    ${RED}✗ Python 3 is not installed. Please install Python 3.11+ first.${NC}"
        exit 1
    fi
}

# True when running inside WSL (Windows Subsystem for Linux). Side-effect-free
# so it's safe to call from create_linux_shortcut() and from tests alike.
is_wsl() {
    [ -n "${WSL_DISTRO_NAME:-}" ] && return 0
    [ -n "${WSL_INTEROP:-}" ] && return 0
    [ -r /proc/sys/kernel/osrelease ] && grep -qi microsoft /proc/sys/kernel/osrelease 2>/dev/null
}

# Run a command whose real output is normally suppressed (--silent/--quiet
# install steps). `set -e` alone would kill the script here with zero
# explanation -- bash prints nothing when a `set -e`-tracked command fails,
# so a quiet failing install looks identical to a quiet successful one until
# later steps start breaking for reasons that look unrelated (e.g. desktop
# integration never running, or `npm run lint` failing on missing tools).
# Wrapping the command in this `if` also stops `set -e` from firing on it at
# all, which is what lets us print a real diagnostic before exiting ourselves.
run_step() {
    local error_message="$1"
    shift
    if ! "$@"; then
        echo ""
        echo -e "    ${RED}✗ ${error_message}${NC}"
        echo -e "    ${GRAY}→ Re-run manually to see the full error: ${NC}$*"
        exit 1
    fi
}

# Function to install dependencies
install_dependencies() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 1${NC} ${GRAY}Installing dependencies...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""

    check_prerequisites

    # Install Node.js dependencies
    echo -e "    ${GRAY}→ Installing Node.js dependencies...${NC}"
    if command -v pnpm &> /dev/null; then
        run_step "pnpm install failed" pnpm install --silent
    elif command -v npm &> /dev/null; then
        run_step "npm install failed" npm install --silent
    else
        echo -e "    ${RED}✗ Neither pnpm nor npm found. Please install a package manager.${NC}"
        exit 1
    fi

    # Install Python dependencies
    echo -e "    ${GRAY}→ Installing Python dependencies...${NC}"
    cd "model && skills manager"
    if [ -f "requirements.txt" ]; then
        # Create virtual environment if it doesn't exist
        if [ ! -d "venv" ]; then
            run_step "python3 -m venv venv failed" python3 -m venv venv
        fi
        # Activate virtual environment
        source venv/bin/activate
        # Install requirements (inside the venv only -- installing again
        # after deactivate would silently fall through to the system pip,
        # polluting the global Python environment instead of the isolated
        # venv this step just created)
        run_step "pip3 install -r requirements.txt failed" pip3 install -r requirements.txt --quiet --disable-pip-version-check
        deactivate
    fi
    cd ..
    
    echo -e "    ${GREEN}✓ Dependencies installed successfully${NC}"
    echo ""
}

# Gather this machine's storage, OS, BIOS/firmware, and driver/kernel-module
# details and write them to config/system-profile.md as a personalization
# prompt block. Best-effort throughout: every lookup is allowed to fail
# (missing tool, no permission to read a DMI field, etc.) without aborting
# the install -- a partial profile is still useful, and the AI has nothing
# to personalize to without this step running at all.
generate_system_profile() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 2${NC} ${GRAY}Personalizing to your system...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""

    PROFILE_FILE="config/system-profile.md"
    mkdir -p config

    {
        echo "<!-- Auto-generated by scripts/install.sh at install time. Regenerated on every (re)install -- do not edit by hand. -->"
        echo "## System Profile (personalization context)"
        echo ""
        echo "This machine's storage, OS, BIOS/firmware, and driver details, gathered"
        echo "at install time so responses can be tailored to this specific host"
        echo "(disk-space-aware suggestions, OS-correct commands, driver-aware"
        echo "troubleshooting) instead of staying generic."
        echo ""

        echo "### Operating System"
        echo '```'
        uname -a 2>/dev/null || echo "unavailable"
        if [ -f /etc/os-release ]; then
            ( . /etc/os-release; echo "Distro: ${PRETTY_NAME:-unknown}" )
        fi
        command -v sw_vers &> /dev/null && sw_vers 2>/dev/null
        echo '```'
        echo ""

        echo "### Storage / Hard Drives"
        echo '```'
        if command -v lsblk &> /dev/null; then
            lsblk -o NAME,SIZE,TYPE,MODEL,MOUNTPOINT 2>/dev/null
        elif command -v diskutil &> /dev/null; then
            diskutil list 2>/dev/null
        fi
        df -h 2>/dev/null
        echo '```'
        echo ""

        echo "### BIOS / Firmware"
        echo '```'
        if [ -d /sys/class/dmi/id ]; then
            found=0
            for field in sys_vendor product_name bios_vendor bios_version bios_date board_name; do
                val="$(cat "/sys/class/dmi/id/$field" 2>/dev/null)"
                if [ -n "$val" ]; then
                    echo "$field: $val"
                    found=1
                fi
            done
            [ "$found" -eq 0 ] && echo "unavailable (no readable DMI fields)"
        elif command -v system_profiler &> /dev/null; then
            system_profiler SPHardwareDataType 2>/dev/null
        else
            echo "unavailable"
        fi
        echo '```'
        echo ""

        echo "### Drivers / Kernel Modules"
        echo '```'
        if command -v lsmod &> /dev/null; then
            lsmod 2>/dev/null | head -25
        elif command -v kextstat &> /dev/null; then
            kextstat 2>/dev/null | head -25
        else
            echo "unavailable"
        fi
        echo '```'
        echo ""

        echo "_Generated: $(date -u +"%Y-%m-%dT%H:%M:%SZ")_"
    } > "$PROFILE_FILE"

    echo -e "    ${GREEN}✓ System profile captured${NC}"
    echo -e "    ${GRAY}→ Saved to ${PROFILE_FILE} -- the AI reads this to personalize to your machine${NC}"
    echo ""
}

# Get Kimi, the app's AI: the best Kimi this machine holds (Kimi Linear 48B when
# the disk has room, else Moonlight 16B), from this repo's GitHub releases,
# shrunk on download to fit (scripts/open-model.mjs get). Resumable: run the
# installer again, or start the app, and it carries on. Best-effort: a failure
# never aborts the install; the app gets Kimi on its first start instead.
# NEUROCLAW_SKIP_KIMI=1 skips it.
install_model() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Kimi${NC} ${GRAY}Getting the AI (Kimi) for this machine...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    if [ "${NEUROCLAW_SKIP_KIMI:-0}" = "1" ] || [ "${NEUROCLAW_OPEN_MODEL:-}" = "off" ]; then
        echo -e "    ${GRAY}→ skipped (NEUROCLAW_SKIP_KIMI=1 or NEUROCLAW_OPEN_MODEL=off)${NC}"
        echo ""
        return 0
    fi
    local runner="node"
    if command -v bun &> /dev/null; then runner="bun"; fi
    if "$runner" scripts/open-model.mjs get; then
        echo -e "    ${GREEN}✓ Kimi is installed and is the AI you talk to${NC}"
    else
        echo -e "    ${YELLOW}Kimi could not be got now; the app gets it on its first start.${NC}"
    fi
    echo ""
}

# Function to build the application
build_app() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 3${NC} ${GRAY}Building the application...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    
    run_step "backend build failed" node scripts/build-backend.mjs
    echo -e "    ${GREEN}✓ Application built successfully${NC}"
    echo ""
}

# Function to create desktop shortcut (Linux)
create_linux_shortcut() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 4${NC} ${GRAY}Creating desktop integration...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    
    INSTALL_DIR="$(pwd)"
    APP_NAME="Neuroclaw"
    DESKTOP_FILE="$HOME/.local/share/applications/neuroclaw.desktop"
    # public/icon.png is a Git LFS pointer in a plain checkout (a 130-byte text
    # file, not an image), so copying it gave the launcher a broken icon. Draw
    # the real app icon from the code the app serves (dist/, built above) instead.
    # The generic SVG below is only a last resort if that render fails.
    mkdir -p "$HOME/.local/share/applications"
    mkdir -p "$HOME/.local/share/icons"

    if NEURO_ICON_OUT="$HOME/.local/share/icons/neuroclaw.png" NEURO_ROOT="$INSTALL_DIR" \
        node --input-type=module -e "import { writeFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'; const { renderIconPng } = await import(pathToFileURL(process.env.NEURO_ROOT + '/dist/interface/platform/icon.js').href); writeFileSync(process.env.NEURO_ICON_OUT, renderIconPng(512));" &> /dev/null; then
        ICON_PATH="$HOME/.local/share/icons/neuroclaw.png"
    else
        ICON_PATH="$HOME/.local/share/icons/neuroclaw.svg"
        echo -e "    ${GRAY}→ Creating modern app icon...${NC}"
        # Create a modern gradient-style SVG icon
        cat > "$HOME/.local/share/icons/neuroclaw.svg" << 'SVG_ICON'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="grad1" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#3B82F6;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#8B5CF6;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="20" fill="url(#grad1)"/>
  <circle cx="50" cy="45" r="18" fill="white" opacity="0.9"/>
  <circle cx="35" cy="65" r="12" fill="white" opacity="0.7"/>
  <circle cx="65" cy="65" r="12" fill="white" opacity="0.7"/>
  <line x1="50" y1="63" x2="35" y2="53" stroke="white" stroke-width="3" stroke-linecap="round"/>
  <line x1="50" y1="63" x2="65" y2="53" stroke="white" stroke-width="3" stroke-linecap="round"/>
  <line x1="35" y1="65" x2="65" y2="65" stroke="white" stroke-width="3" stroke-linecap="round"/>
</svg>
SVG_ICON
    fi
    
    # Create modern desktop entry
    cat > "$DESKTOP_FILE" << DESKTOP_ENTRY
[Desktop Entry]
Version=1.0
Type=Application
Name=Neuroclaw AI
Comment=NeuroClaw - Next-Gen Local AI Mesh
Exec=bash -c "cd $INSTALL_DIR && ./start.sh"
Icon=$ICON_PATH
Terminal=false
Categories=Utility;ArtificialIntelligence;Development;
Keywords=AI;neural;mesh;local;machine learning;assistant;
StartupWMClass=neuroclaw
StartupNotify=true
DESKTOP_ENTRY

    chmod +x "$DESKTOP_FILE"

    # Best-effort: refresh the desktop-entry cache so the new app shows up in
    # the applications menu immediately instead of only after the next login.
    command -v update-desktop-database &> /dev/null && \
        update-desktop-database "$HOME/.local/share/applications" &> /dev/null || true

    # Also create a desktop icon on the actual desktop if the folder exists --
    # but on WSL, $HOME is the Linux-side home directory, which has no
    # Desktop folder even though the user does have a real Windows desktop
    # (it lives under /mnt/c/Users/<name>/Desktop instead). Silently doing
    # nothing here used to leave the user thinking installation had failed;
    # now every case prints exactly what happened and why.
    if [ -d "$HOME/Desktop" ]; then
        cat > "$HOME/Desktop/neuroclaw.desktop" << DESKTOP_LINK
[Desktop Entry]
Version=1.0
Type=Link
Name=Neuroclaw AI
URL=$DESKTOP_FILE
Icon=$ICON_PATH
DESKTOP_LINK
        chmod +x "$HOME/Desktop/neuroclaw.desktop"
        # GNOME/Nautilus refuses to treat a new .desktop file dropped onto the
        # Desktop as a real launcher until it's marked "trusted" -- without
        # this it shows up as an inert file with a warning badge, not a
        # working icon, which looks identical to "nothing was installed".
        command -v gio &> /dev/null && \
            gio set "$HOME/Desktop/neuroclaw.desktop" metadata::trusted true &> /dev/null || true
        echo -e "    ${GREEN}✓ Desktop integration complete${NC}"
        echo -e "    ${GRAY}→ Icon added to your Desktop and applications menu${NC}"
    elif is_wsl; then
        echo -e "    ${GREEN}✓ Desktop integration complete${NC}"
        echo -e "    ${GRAY}→ Find Neuroclaw in your applications menu${NC}"
        echo -e "    ${YELLOW}Note:${NC} running under WSL, which has no Linux-side"
        echo -e "    ${GRAY}  ~/Desktop folder -- your real Windows desktop can't be${NC}"
        echo -e "    ${GRAY}  written to automatically. Launch with ./start.sh instead,${NC}"
        echo -e "    ${GRAY}  or pin a shortcut to it yourself.${NC}"
    else
        echo -e "    ${GREEN}✓ Desktop integration complete${NC}"
        echo -e "    ${GRAY}→ Find Neuroclaw in your applications menu${NC}"
        echo -e "    ${GRAY}  (no ~/Desktop folder found, so no icon was placed there)${NC}"
    fi
    echo ""
}

# Function to create macOS app bundle
create_macos_app() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 4${NC} ${GRAY}Creating macOS application...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    
    INSTALL_DIR="$(pwd)"
    APP_NAME="Neuroclaw.app"
    APP_DIR="/Applications/$APP_NAME"
    
    # Create app bundle structure
    mkdir -p "$APP_DIR/Contents/MacOS"
    mkdir -p "$APP_DIR/Contents/Resources"
    
    # Create modern Info.plist
    cat > "$APP_DIR/Contents/Info.plist" << PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>neuroclaw</string>
    <key>CFBundleIdentifier</key>
    <string>com.neuroclaw.ai</string>
    <key>CFBundleName</key>
    <string>Neuroclaw AI</string>
    <key>CFBundleDisplayName</key>
    <string>Neuroclaw</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>12.0</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSAppleScriptEnabled</key>
    <true/>
</dict>
</plist>
PLIST

    # Create launcher script
    cat > "$APP_DIR/Contents/MacOS/neuroclaw" << LAUNCHER
#!/bin/bash
cd "$INSTALL_DIR"
./start.sh
LAUNCHER
    chmod +x "$APP_DIR/Contents/MacOS/neuroclaw"
    
    # Create modern icon if not exists
    if [ ! -f "$INSTALL_DIR/public/icon.png" ]; then
        echo -e "    ${GRAY}→ Creating app icon...${NC}"
        # SVG icon for macOS (will need conversion to icns in production)
        cat > "$APP_DIR/Contents/Resources/icon.svg" << 'MAC_ICON'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="grad1" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#3B82F6;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#8B5CF6;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="20" fill="url(#grad1)"/>
  <circle cx="50" cy="45" r="18" fill="white" opacity="0.9"/>
  <circle cx="35" cy="65" r="12" fill="white" opacity="0.7"/>
  <circle cx="65" cy="65" r="12" fill="white" opacity="0.7"/>
  <line x1="50" y1="63" x2="35" y2="53" stroke="white" stroke-width="3" stroke-linecap="round"/>
  <line x1="50" y1="63" x2="65" y2="53" stroke="white" stroke-width="3" stroke-linecap="round"/>
  <line x1="35" y1="65" x2="65" y2="65" stroke="white" stroke-width="3" stroke-linecap="round"/>
</svg>
MAC_ICON
    fi
    
    echo -e "    ${GREEN}✓ Application installed to /Applications${NC}"
    echo -e "    ${GRAY}→ Launch from Launchpad or Spotlight${NC}"
    echo ""
}

# Function to create start script
create_start_script() {
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "    ${PURPLE}Step 5${NC} ${GRAY}Creating launcher script...${NC}"
    echo -e "    ${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    
    cat > start.sh << 'START_SCRIPT'
#!/bin/bash
# NeuroClaw launcher: opens the app in its own native window (scripts/app.mjs).
# This is what the application-menu / desktop icon runs, so nothing is typed.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR" || exit 1
LOG_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/neuroclaw"
mkdir -p "$LOG_DIR"
# Started from an icon there is no terminal, so keep the output in a log.
if [ -t 1 ]; then exec node scripts/app.mjs "$@"; fi
exec node scripts/app.mjs "$@" >> "$LOG_DIR/start.log" 2>&1
START_SCRIPT

    chmod +x start.sh
    echo -e "    ${GREEN}✓ Launcher script created${NC}"
    echo ""
}

# Function to show completion message
show_completion() {
    echo ""
    echo -e "    ${GREEN}╔═══════════════════════════════════════════╗${NC}"
    echo -e "    ${GREEN}║   ${PURPLE}Installation Complete!${NC} ${GREEN}          ║${NC}"
    echo -e "    ${GREEN}╚═══════════════════════════════════════════╝${NC}"
    echo ""
    echo -e "    ${CYAN}You can now start Neuroclaw AI:${NC}"
    echo ""
    echo -e "      ${BLUE}•${NC} Double-click the ${PURPLE}Neuroclaw${NC} icon in your applications"
    echo -e "      ${BLUE}•${NC} Run ${CYAN}./start.sh${NC} from the terminal (the icon runs the same thing)"
    echo ""
    echo -e "    ${GRAY}→ Opens as its own app window, not a browser tab${NC}"
    echo ""
    echo -e "    ${YELLOW}Note:${NC} First startup may take a moment while components initialize."
    echo ""
}

# Main installation flow
# Get the source, when it is not already here.
#
# This used to be a bare `git clone` on line 5 of this file: outside any
# function, above `set -e`, and unconditional. That meant it ran merely
# because the file was SOURCED -- so `npm test`, which sources this script to
# test its functions, printed a clone failure on every run -- it cloned into
# whatever the current directory happened to be, it re-cloned for anyone
# running the installer from inside the repository, and because it sat above
# `set -e` its failure was ignored and the install carried on regardless.
fetch_source() {
    # Already in a checkout: nothing to fetch. Checked by looking for the
    # repository's own marker files rather than the directory name, since the
    # folder can be called anything.
    if [ -f "package.json" ] && [ -d ".git" ]; then
        echo -e "    ${GRAY}→ Using the checkout already in $(pwd)${NC}"
        return 0
    fi

    if [ -d "$REPO_DIR" ]; then
        echo -e "    ${GRAY}→ $REPO_DIR already exists — updating instead of cloning${NC}"
        git -C "$REPO_DIR" pull --ff-only || {
            echo -e "    ${YELLOW}Could not update $REPO_DIR. Continuing with what is there.${NC}"
        }
    else
        echo -e "    ${CYAN}→ Downloading the source into $REPO_DIR${NC}"
        # Not silenced, and not ignored: a failed clone means there is nothing
        # to install, and continuing past it only produces a confusing error
        # further down.
        git clone "$REPO_URL" "$REPO_DIR" || {
            echo -e "    ${RED}Could not download the source from $REPO_URL${NC}"
            echo -e "    ${GRAY}Check the network connection, then run this again.${NC}"
            exit 1
        }
    fi
    cd "$REPO_DIR"
}

# AI OS engine: KOS (zach909/kernal-os), the owner's own security-first layer. It is the gate in front of the
# four AI OS layers (button clicker, app commands, kernel commands, auto skill maker): `kos aios ...`.
# Linux only (KOS needs the Linux kernel's Landlock and namespaces). Never fatal: NeuroClaw works without it.
# Installs for this user only (no sudo): the source goes in ~/.local/share/kernal-os and `kos` is linked
# into ~/.local/bin. It starts nothing, and AI OS asks for no password.
# NEUROCLAW_SKIP_KOS=1 skips it; KOS_REPO_URL overrides where it comes from (the owner's repo by default).
KOS_REPO_URL="${KOS_REPO_URL:-https://github.com/zach909/kernal-os.git}"
KOS_DIR="${KOS_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/kernal-os}"
KOS_BIN_DIR="${KOS_BIN_DIR:-$HOME/.local/bin}"

install_kos() {
    [ "${NEUROCLAW_SKIP_KOS:-0}" = "1" ] && return 0
    if [ "$(uname -s)" != "Linux" ]; then
        echo -e "    ${GRAY}→ KOS (the AI OS gate) needs Linux; skipping it on this system.${NC}"
        return 0
    fi
    if ! command -v python3 >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1; then
        echo -e "    ${YELLOW}KOS needs python3 and git; skipping it. Install them and run this again.${NC}"
        return 0
    fi
    if [ -d "$KOS_DIR/.git" ]; then
        echo -e "    ${GRAY}→ Updating KOS in $KOS_DIR${NC}"
        git -C "$KOS_DIR" pull --ff-only || echo -e "    ${YELLOW}Could not update KOS; using what is there.${NC}"
    else
        echo -e "    ${CYAN}→ Installing KOS into $KOS_DIR${NC}"
        mkdir -p "$(dirname "$KOS_DIR")"
        git clone "$KOS_REPO_URL" "$KOS_DIR" || {
            echo -e "    ${YELLOW}Could not download KOS from $KOS_REPO_URL; skipping it.${NC}"
            return 0
        }
    fi
    if [ ! -f "$KOS_DIR/bin/kos" ]; then
        echo -e "    ${YELLOW}$KOS_DIR has no bin/kos; skipping it.${NC}"
        return 0
    fi
    mkdir -p "$KOS_BIN_DIR"
    ln -sfn "$KOS_DIR/bin/kos" "$KOS_BIN_DIR/kos"
    chmod +x "$KOS_DIR/bin/kos" 2>/dev/null || true
    echo -e "    ${GREEN}✓ KOS linked as $KOS_BIN_DIR/kos${NC}"
    case ":$PATH:" in
        *":$KOS_BIN_DIR:"*) ;;
        *) echo -e "    ${YELLOW}Add $KOS_BIN_DIR to your PATH to use \`kos\`.${NC}" ;;
    esac
    echo -e "    ${GRAY}Next: kos aios status${NC}"
}

# osai: the AI OS layers (OS commands, app commands, button clicker, skill maker) from a terminal, native on
# Linux and macOS. A small launcher in ~/.local/bin (no sudo) that runs scripts/osai.mjs with this Node. It
# starts nothing and holds no secrets; it only carries a request to the engine on this computer.
# NEUROCLAW_SKIP_OSAI=1 skips it. (The Windows installer does the same with osai.cmd and the user PATH.)
OSAI_BIN_DIR="${OSAI_BIN_DIR:-$HOME/.local/bin}"

install_osai() {
    [ "${NEUROCLAW_SKIP_OSAI:-0}" = "1" ] && return 0
    if [ ! -f "scripts/osai.mjs" ]; then
        echo -e "    ${YELLOW}scripts/osai.mjs is missing; skipping the osai command.${NC}"
        return 0
    fi
    local node_bin
    node_bin="$(command -v node 2>/dev/null || true)"
    if [ -z "$node_bin" ]; then
        echo -e "    ${YELLOW}Node was not found; skipping the osai command.${NC}"
        return 0
    fi
    mkdir -p "$OSAI_BIN_DIR" || return 0
    {
        printf '#!/bin/sh\n'
        printf 'exec %q %q "$@"\n' "$node_bin" "$(pwd)/scripts/osai.mjs"
    } > "$OSAI_BIN_DIR/osai" || return 0
    chmod +x "$OSAI_BIN_DIR/osai" 2>/dev/null || true
    echo -e "    ${GREEN}✓ osai installed as $OSAI_BIN_DIR/osai${NC}"
    case ":$PATH:" in
        *":$OSAI_BIN_DIR:"*) ;;
        *) echo -e "    ${YELLOW}Add $OSAI_BIN_DIR to your PATH to use \`osai\`.${NC}" ;;
    esac
    echo -e "    ${GRAY}Next: osai status${NC}"
}

# Atlas: a map of anything (atlas/). Put data in space so redundant data collapses and good data is kept; ask it what it
# holds, where and when. This installs a launcher (`neuroclaw-atlas`), a private data folder and the agent tool
# description, then turns on `neuroclaw-atlas autostart` (owner's decision: the map must keep running when the AI is
# not, or the AI cannot know what happened meanwhile). That is the user's own systemd service or XDG autostart entry:
# no sudo, no crontab, no shell-profile edit. Live cameras stay OFF until the user runs `neuroclaw-atlas capture on`.
# NEUROCLAW_SKIP_ATLAS=1 skips all of it; NEUROCLAW_ATLAS_AUTOSTART=0 installs but does not start it at boot.
ATLAS_BIN_DIR="${ATLAS_BIN_DIR:-$HOME/.local/bin}"

install_atlas() {
    [ "${NEUROCLAW_SKIP_ATLAS:-0}" = "1" ] && return 0
    if [ ! -f "atlas/atlas_core.py" ]; then
        echo -e "    ${YELLOW}atlas/ is missing; skipping the map.${NC}"
        return 0
    fi
    local py home
    py="$(command -v python3 2>/dev/null || true)"
    if [ -z "$py" ]; then
        echo -e "    ${YELLOW}Python 3 was not found; skipping the map.${NC}"
        return 0
    fi
    home="${NEUROCLAW_ATLAS_HOME:-$HOME/.neuroclaw/atlas}"
    mkdir -p "$home" || return 0
    chmod 700 "$home" 2>/dev/null || true
    # Cameras are off until the owner turns them on. A reinstall never turns them off or on again.
    if [ ! -f "$home/config.json" ]; then
        printf '{"capture": false}\n' > "$home/config.json" || return 0
        chmod 600 "$home/config.json" 2>/dev/null || true
    fi
    mkdir -p config/tools 2>/dev/null && cp atlas/tool.json config/tools/atlas.json 2>/dev/null || true
    mkdir -p "$ATLAS_BIN_DIR" || return 0
    {
        printf '#!/bin/sh\n'
        if [ -n "${NEUROCLAW_ATLAS_HOME:-}" ]; then
            printf 'NEUROCLAW_ATLAS_HOME="${NEUROCLAW_ATLAS_HOME:-%s}"; export NEUROCLAW_ATLAS_HOME\n' "$NEUROCLAW_ATLAS_HOME"
        fi
        printf 'PYTHONPATH="%s${PYTHONPATH:+:$PYTHONPATH}"; export PYTHONPATH\n' "$(pwd)"
        printf 'exec "%s" -m atlas "$@"\n' "$py"
    } > "$ATLAS_BIN_DIR/neuroclaw-atlas" || return 0
    chmod +x "$ATLAS_BIN_DIR/neuroclaw-atlas" 2>/dev/null || true
    echo -e "    ${GREEN}✓ Atlas (a map of anything) installed as $ATLAS_BIN_DIR/neuroclaw-atlas${NC}"
    echo -e "    ${GRAY}Your map lives in $home (private to you). Live cameras are off.${NC}"
    if [ "${NEUROCLAW_ATLAS_AUTOSTART:-1}" != "0" ]; then
        "$ATLAS_BIN_DIR/neuroclaw-atlas" autostart on 2>&1 | sed 's/^/    /' || true
    else
        echo -e "    ${GRAY}Not started at boot (NEUROCLAW_ATLAS_AUTOSTART=0). Start it with: neuroclaw-atlas autostart on${NC}"
    fi
    case ":$PATH:" in
        *":$ATLAS_BIN_DIR:"*) ;;
        *) echo -e "    ${YELLOW}Add $ATLAS_BIN_DIR to your PATH to use \`neuroclaw-atlas\`.${NC}" ;;
    esac
    echo -e "    ${GRAY}Next: neuroclaw-atlas put hello some words   then   neuroclaw-atlas find hello${NC}"
}

# AI OS: the four layers (button clicker, app commands, kernel commands, auto skill maker) that KOS
# (kernal-os, `kos aios`) drives. Report only; this changes nothing on the computer.
show_ai_os_layers() {
    [[ -f "scripts/ai-os.mjs" ]] || return 0
    echo ""
    echo -e "    ${GRAY}AI OS layers on this computer:${NC}"
    node scripts/ai-os.mjs layers 2>/dev/null | sed 's/^/      /' || true
}

main() {
    fetch_source
    install_dependencies
    generate_system_profile
    build_app
    install_model
    create_start_script
    
    # Create platform-specific shortcuts
    case "$OS" in
        Linux*)
            create_linux_shortcut
            ;;
        Darwin*)
            create_macos_app
            ;;
        *)
            echo ""
            echo -e "    ${YELLOW}Note:${NC} Automatic desktop integration not available for $OS"
            echo -e "    ${GRAY}→ Use ./start.sh to launch the application${NC}"
            echo ""
            ;;
    esac
    
    install_osai
    install_atlas
    install_kos
    show_ai_os_layers
    show_completion
}

# Run installer (skipped when sourced rather than executed directly, e.g.
# by test/install-sh.test.sh, so its functions/variables can be exercised
# without triggering a real npm install/build/desktop-shortcut run)
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main
fi


sudo chown +x /user/my-ai
