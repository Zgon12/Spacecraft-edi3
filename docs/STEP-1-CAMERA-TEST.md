# Step 1 — Camera and upload testing

Step 1 saves a room walkthrough video on the server. It does **not** run 3D reconstruction yet.

## Desktop (fastest)

1. Start API and web (see [README.md](../README.md)).
2. Open http://localhost:5173
3. Click **Scan your room** → allow camera → **Start recording** → **Stop** after a few seconds.
4. Enter a wall length (e.g. `4.2`) → **Upload video**.
5. Confirm the status page shows `uploaded` and the video plays back.
6. On disk: `data/jobs/{jobId}/input.webm` (or `.mp4`) and `job.json`.

## Phone on the same Wi‑Fi

The phone cannot use `localhost` for the API. Use your PC’s LAN IP.

1. Find PC IP (e.g. `ipconfig` → IPv4 like `192.168.1.10`).
2. Create `apps/web/.env.local`:

   ```text
   VITE_API_URL=http://192.168.1.10:8000
   ```

3. Restart `npm run dev` with host binding:

   ```text
   npm run dev -- --host
   ```

4. On the phone, open `http://192.168.1.10:5173` (replace with your IP).
5. Run API with host `0.0.0.0`:

   ```text
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```

6. Allow Windows Firewall for ports 8000 and 5173 if prompted.

## HTTPS and camera on phones

Mobile browsers usually **block** camera on plain `http://` except for `localhost`. If the camera fails on the phone over LAN:

- Use **Upload from gallery** on the scan page (film with the native camera app), or
- Put the site behind HTTPS (e.g. ngrok, Cloudflare tunnel, or deploy with TLS).

## iOS / codec notes

Safari may record `video/mp4` instead of WebM. Upload still works if the file type is `video/mp4` or `video/quicktime`.

## API smoke test (no camera)

```text
curl -X POST http://localhost:8000/jobs ^
  -F "file=@path\to\short.mp4" ^
  -F "known_length_m=4.2" ^
  -F "known_length_note=test"
```

Then: `curl http://localhost:8000/jobs/{id}`
