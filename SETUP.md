# Pixel World — Setup Guide

## Local Development

```bash
cd GameProject
npm install
npm run dev   # or: npm start
```
Open http://localhost:3001 in your browser.

---

## Free Server Deployment (Render.com)

Render hosts both the WebSocket server AND the static game files from one free service.

### Step 1 — Push to GitHub

```bash
cd GameProject
git init
git add .
git commit -m "initial commit"
# Create a new repo on github.com, then:
git remote add origin https://github.com/YOUR_USERNAME/pixel-world.git
git push -u origin main
```

### Step 2 — Create a Render Web Service

1. Go to https://render.com and sign up (free)
2. Click **New → Web Service**
3. Connect your GitHub repo
4. Render auto-detects the `render.yaml` — just click **Apply**
5. Wait ~2 minutes for deploy

Your game will be live at:
`https://pixel-world-game.onrender.com`

### Important: Free tier note
Render's free tier **spins down after 15 minutes of inactivity**.
The first player to join after idle will wait ~30 seconds for the server to wake up.
This is normal for free hosting. Once awake, it's fast.

---

## Controls Reference

| Key | Action |
|-----|--------|
| A / D (or ← →) | Move left / right |
| Space | Jump |
| W / S | Climb vines and ladders |
| F | Toggle combat mode |
| Shift (in combat) | Sprint (uses stamina) |
| Right Click | Place selected block |
| Hold Left Click | Break block |
| G (hold) | Open block picker radial menu |
| E | Open / close nearby door |

## Upgrades

| Location | Upgrade |
|----------|---------|
| Top of **Tower** | Double Jump |
| Center of underground **Bunker** | Dual Antenna (shoot twice) |
| **Sky Island** (climb the vine) | Speed Boost + Slow Fall |

Upgrades are lost on death.
