import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Where the chat server runs while developing. The real server (Person 1)
// and the mock server (dev/mock-server.js) both use port 3000.
const CHAT_SERVER = process.env.CHAT_SERVER || 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // listen on the LAN too, so a phone can open http://<laptop-ip>:5173
    port: 5173,
    // The shared protocol code lives in ../protocol, outside this folder.
    // Allow only that folder: the dev server is reachable from the LAN, so
    // allowing all of '..' would let anyone on the Wi-Fi download any repo
    // file (e.g. the server's SQLite database) through /@fs/ URLs.
    fs: { allow: ['.', '../protocol'] },
    // The app always opens its WebSocket at /ws on the page's own host.
    // In development Vite forwards that to the chat server; in the final
    // build the chat server serves the page itself, so /ws is already there.
    proxy: { '/ws': { target: CHAT_SERVER, ws: true } },
  },
});
