# Haveli Restaurant — Arabian Cuisine Digital Menu

Free, permanent, mobile- and web-friendly QR digital menu card hosted on **GitHub Pages**.

- **Live Menu URL:** https://abinsuresh618-ai.github.io/haveli-digital-menu/
- **Google Maps Location:** https://maps.app.goo.gl/eCWRurxh1HLYGcT99
- **Default Owner Admin Password:** `haveli@2026` *(changeable inside the Owner Admin Panel)*

## How Owner Menu Edits Auto-Update Live

1. Create a GitHub **Fine-Grained Personal Access Token** at `https://github.com/settings/personal-access-tokens/new`:
   - **Repository access:** Only select repositories → `abinsuresh618-ai/haveli-digital-menu`
   - **Permissions → Repository permissions → Contents:** `Read and write`
2. Open the live menu, tap **Owner** (top right), and sign in with `haveli@2026`.
3. Open the **Live Auto-Sync & Password** tab, paste your token once, and click **Save Token & Enable Live Auto-Sync**.
4. From then on, every price edit, new item, or Sold Out toggle commits directly to `menu.json` and updates the live customer webpage automatically within ~30–60 seconds!
